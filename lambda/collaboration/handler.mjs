import { createHash } from "node:crypto";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (value, max) =>
  typeof value === "string" && value.trim() && value.length <= max;
const reply = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});
const error = (status, message) => reply(status, { message });
const conditional = (cause) =>
  cause?.name === "ConditionalCheckFailedException";

function orderedSnapshot(id, input) {
  if (
    !uuid.test(id) ||
    input?.id !== id ||
    !text(input.name, 128) ||
    !text(input.lastEdited, 64) ||
    !Number.isFinite(Date.parse(input.lastEdited)) ||
    !Array.isArray(input.verses) ||
    input.verses.length < 1 ||
    input.verses.length > 500
  )
    return;
  const verses = input.verses.map((verse, index) => {
    if (verse?.orderId !== index + 1) return;
    return verseData(id, verse);
  });
  if (verses.some((verse) => !verse)) return;
  return { id, name: input.name, lastEdited: input.lastEdited, verses };
}

function verseKey(id, input) {
  if (input?.verseSetId === id && Number.isFinite(input.orderId))
    return { verseSetId: id, orderId: input.orderId };
}

function verseData(id, input) {
  const key = verseKey(id, input);
  if (
    key &&
    text(input.verseReference, 128) &&
    text(input.translation, 32) &&
    text(input.text, 16_000)
  )
    return {
      ...key,
      verseReference: input.verseReference,
      translation: input.translation,
      text: input.text,
    };
}

export function createHandler(send, tables) {
  const metadata = async (id) =>
    (
      await send("GetCommand", {
        TableName: tables.sets,
        Key: { id },
        ConsistentRead: true,
      })
    ).Item;

  async function queryAll(input) {
    const items = [];
    let key;
    do {
      const page = await send("QueryCommand", {
        ...input,
        ExclusiveStartKey: key,
      });
      items.push(...(page.Items ?? []));
      key = page.LastEvaluatedKey;
    } while (key);
    return items;
  }

  const versesFor = (id) =>
    queryAll({
      TableName: tables.verses,
      ConsistentRead: true,
      KeyConditionExpression: "verseSetId = :id",
      ExpressionAttributeValues: { ":id": id },
    });

  async function list(owner) {
    const candidates = await queryAll({
      TableName: tables.sets,
      IndexName: "userId-index",
      KeyConditionExpression: "userId = :owner",
      ExpressionAttributeValues: { ":owner": owner },
    });
    const sets = await Promise.all(
      candidates.map(async ({ id }) => {
        const set = await metadata(id);
        if (set?.userId !== owner) return;
        const verses = await versesFor(id);
        // The index can still point at a set after its deletion has committed.
        if ((await metadata(id))?.userId !== owner) return;
        return {
          id,
          name: set.name,
          lastEdited: set.lastEdited,
          userId: owner,
          verses,
        };
      }),
    );
    return reply(200, sets.filter(Boolean));
  }

  async function publish(owner, id, input) {
    const set = orderedSnapshot(id, input);
    if (!set) return error(400, "Invalid publication snapshot.");
    const digest = createHash("sha256")
      .update(JSON.stringify(set))
      .digest("base64url");
    try {
      // A reservation has no userId, so it cannot appear in the regular set index.
      await send("PutCommand", {
        TableName: tables.sets,
        Item: {
          id,
          publisher: owner,
          publicationHash: digest,
          publicationState: "pending",
        },
        ConditionExpression: "attribute_not_exists(id)",
      });
    } catch (cause) {
      if (!conditional(cause)) throw cause;
    }
    const check = async () => {
      const record = await metadata(id);
      if (record?.deletedBy === owner)
        return error(410, "The published set was deleted.");
      if (record?.publisher !== owner || record.publicationHash !== digest)
        return error(409, "The publication ID is occupied.");
      if (record.publicationState === "published") return reply(200, { set });
    };
    const existing = await check();
    if (existing) return existing;

    const pending = {
      TableName: tables.sets,
      Key: { id },
      ConditionExpression:
        "publicationState = :pending AND publisher = :owner AND publicationHash = :hash",
      ExpressionAttributeValues: {
        ":pending": "pending",
        ":owner": owner,
        ":hash": digest,
      },
    };
    try {
      for (let offset = 0; offset < set.verses.length; offset += 25) {
        await send("TransactWriteCommand", {
          TransactItems: [
            { ConditionCheck: pending },
            ...set.verses.slice(offset, offset + 25).map((Item) => ({
              Put: { TableName: tables.verses, Item },
            })),
          ],
        });
      }
      // Adding userId is the visibility commit. Every verse write has already completed.
      await send("UpdateCommand", {
        ...pending,
        UpdateExpression:
          "SET userId = :owner, publicationState = :published, #name = :name, lastEdited = :lastEdited",
        ExpressionAttributeNames: { "#name": "name" },
        ExpressionAttributeValues: {
          ...pending.ExpressionAttributeValues,
          ":published": "published",
          ":name": set.name,
          ":lastEdited": set.lastEdited,
        },
      });
    } catch (cause) {
      const settled = await check();
      if (settled) return settled;
      throw cause;
    }
    return reply(200, { set });
  }

  async function deleteSet(owner, id) {
    try {
      await send("UpdateCommand", {
        TableName: tables.sets,
        Key: { id },
        ConditionExpression: "userId = :owner",
        UpdateExpression:
          "SET deletedBy = :owner, publicationState = :deleted REMOVE userId, #name, lastEdited",
        ExpressionAttributeNames: { "#name": "name" },
        ExpressionAttributeValues: { ":owner": owner, ":deleted": "deleted" },
      });
    } catch (cause) {
      if (!conditional(cause)) throw cause;
      const record = await metadata(id);
      if (record?.deletedBy !== owner) return error(404, "Set unavailable.");
    }
    const verses = await versesFor(id);
    for (let offset = 0; offset < verses.length; offset += 25) {
      await send("TransactWriteCommand", {
        TransactItems: verses.slice(offset, offset + 25).map(({ orderId }) => ({
          Delete: {
            TableName: tables.verses,
            Key: { verseSetId: id, orderId },
          },
        })),
      });
    }
    return reply(200, { message: "Set deleted." });
  }

  async function saveSet(owner, id, input) {
    if (
      input?.id !== id ||
      !text(id, 256) ||
      typeof input.name !== "string" ||
      typeof input.lastEdited !== "string"
    )
      return error(400, "Invalid set.");
    try {
      await send("UpdateCommand", {
        TableName: tables.sets,
        Key: { id },
        ConditionExpression: "attribute_not_exists(id) OR userId = :owner",
        UpdateExpression:
          "SET userId = :owner, #name = :name, lastEdited = :lastEdited",
        ExpressionAttributeNames: { "#name": "name" },
        ExpressionAttributeValues: {
          ":owner": owner,
          ":name": input.name,
          ":lastEdited": input.lastEdited,
        },
      });
    } catch (cause) {
      if (conditional(cause)) return error(403, "Set unavailable.");
      throw cause;
    }
    return reply(200, { message: "Set saved." });
  }

  async function updateVerse(owner, id, method, input) {
    const key = verseKey(id, input);
    if (!key) return error(400, "Invalid verse.");
    let item;
    if (method === "POST") {
      const { verseReference, text, translation } = input;
      if (
        typeof verseReference !== "string" ||
        typeof text !== "string" ||
        typeof translation !== "string"
      )
        return error(400, "Invalid verse.");
      item = { ...key, verseReference, text, translation };
    }
    try {
      await send("TransactWriteCommand", {
        TransactItems: [
          {
            ConditionCheck: {
              TableName: tables.sets,
              Key: { id },
              ConditionExpression: "userId = :owner",
              ExpressionAttributeValues: { ":owner": owner },
            },
          },
          method === "POST"
            ? { Put: { TableName: tables.verses, Item: item } }
            : { Delete: { TableName: tables.verses, Key: key } },
        ],
      });
    } catch (cause) {
      if (cause?.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed")
        return error(403, "Set unavailable.");
      throw cause;
    }
    return reply(200, { message: "Verse saved." });
  }

  return async (event) => {
    const owner = event.requestContext?.authorizer?.claims?.sub;
    if (!owner) return error(401, "Sign in required.");
    const { httpMethod: method, resource, pathParameters } = event;
    const id = pathParameters?.setId ?? pathParameters?.id;
    let body;
    try {
      if (event.body) body = JSON.parse(event.body);
    } catch {
      return error(400, "Invalid request body.");
    }
    try {
      if (method === "GET" && resource === "/collaboration/capabilities")
        return reply(200, {
          version: 1,
          atomicPublication: true,
          ownerConditionalDeletion: true,
        });
      if (
        method === "PUT" &&
        resource === "/collaboration/publications/{setId}"
      )
        return await publish(owner, id, body?.set);
      if (method === "GET" && resource === "/users/{id}/sets")
        return id === owner
          ? await list(owner)
          : error(403, "Set listing unavailable.");
      if (
        method === "DELETE" &&
        ["/collaboration/sets/{setId}", "/sets/{id}"].includes(resource)
      )
        return await deleteSet(owner, id);
      if (method === "POST" && resource === "/sets")
        return await saveSet(owner, body?.item?.id, body?.item);
      if (method === "PUT" && resource === "/sets/{id}")
        return await saveSet(owner, id, body?.item);
      if (
        ["POST", "DELETE"].includes(method) &&
        resource === "/sets/{id}/verses"
      )
        return await updateVerse(owner, id, method, body?.item);
      return error(404, "Route unavailable.");
    } catch (cause) {
      console.error(
        JSON.stringify({
          event: "logos.storage_failed",
          operation: resource,
          category: cause?.name ?? "Error",
        }),
      );
      return error(503, "Set storage is temporarily unavailable. Try again.");
    }
  };
}
