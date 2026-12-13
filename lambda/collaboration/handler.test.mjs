import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandler } from "./handler.mjs";

const id = "430f764b-c8af-45e1-a3f5-a433af02164a";
const set = {
  id,
  name: "Sunday draft",
  lastEdited: "2026-12-12T12:00:00Z",
  verses: Array.from({ length: 27 }, (_, index) => ({
    verseSetId: id,
    orderId: index + 1,
    verseReference: "John 11:35",
    translation: "ASV",
    text: "Jesus wept.",
  })),
};

function fixture() {
  let metadata;
  const verses = new Map();
  let failDuringStaging = true;
  let failBeforeVisibility = true;
  let failOnCleanup = true;
  let writes = 0;
  const conditionError = () =>
    Object.assign(new Error(), { name: "ConditionalCheckFailedException" });
  const handler = createHandler(
    async (operation, input) => {
      const values = input.ExpressionAttributeValues;
      switch (operation) {
        case "PutCommand":
          if (metadata) throw conditionError();
          metadata = { ...input.Item };
          break;
        case "GetCommand":
          return { Item: metadata };
        case "QueryCommand":
          if (input.IndexName)
            return {
              Items: metadata?.userId === values[":owner"] ? [{ id }] : [],
            };
          assert.equal(input.ConsistentRead, true);
          return {
            Items: [...verses.values()].sort((a, b) => a.orderId - b.orderId),
          };
        case "TransactWriteCommand":
          if (
            failDuringStaging &&
            input.TransactItems[1]?.Put?.Item.orderId === 26
          ) {
            failDuringStaging = false;
            throw new Error();
          }
          for (const item of input.TransactItems) {
            if (item.ConditionCheck) {
              assert.equal(metadata.publicationState, "pending");
              assert.equal(
                item.ConditionCheck.ExpressionAttributeValues[":hash"],
                metadata.publicationHash,
              );
            } else if (item.Put) {
              writes++;
              verses.set(item.Put.Item.orderId, item.Put.Item);
            } else {
              assert.equal(metadata.userId, undefined);
              if (failOnCleanup) {
                failOnCleanup = false;
                throw new Error();
              }
              verses.delete(item.Delete.Key.orderId);
            }
          }
          break;
        case "UpdateCommand":
          if (values[":published"]) {
            assert.equal(verses.size, set.verses.length);
            if (failBeforeVisibility) {
              failBeforeVisibility = false;
              throw new Error();
            }
            metadata = {
              ...metadata,
              userId: values[":owner"],
              publicationState: "published",
              name: values[":name"],
              lastEdited: values[":lastEdited"],
            };
          } else {
            if (metadata?.userId !== values[":owner"]) throw conditionError();
            metadata = {
              ...metadata,
              userId: undefined,
              deletedBy: values[":owner"],
              publicationState: "deleted",
            };
          }
          break;
        default:
          assert.fail(operation);
      }
      return {};
    },
    { sets: "staging-sets", verses: "staging-verses" },
  );

  const request = (httpMethod, resource, owner, pathParameters, body) =>
    handler({
      httpMethod,
      resource,
      pathParameters,
      requestContext: { authorizer: { claims: { sub: owner } } },
      body: body && JSON.stringify(body),
    });
  return {
    publish: (snapshot = set) =>
      request(
        "PUT",
        "/collaboration/publications/{setId}",
        "owner",
        { setId: id },
        { set: snapshot },
      ),
    list: (owner = "owner") =>
      request("GET", "/users/{id}/sets", owner, { id: owner }),
    remove: (owner = "owner") =>
      request("DELETE", "/collaboration/sets/{setId}", owner, { setId: id }),
    writes: () => writes,
    verseCount: () => verses.size,
  };
}

test("publication stays hidden until commit, then removal stays hidden during cleanup", async () => {
  const gateway = fixture();
  assert.equal((await gateway.publish()).statusCode, 503);
  assert.deepEqual(JSON.parse((await gateway.list()).body), []);
  assert.equal(gateway.verseCount(), 25);
  assert.equal((await gateway.publish()).statusCode, 503);
  assert.deepEqual(JSON.parse((await gateway.list()).body), []);
  assert.equal(gateway.verseCount(), 27);
  assert.equal(
    (await gateway.publish({ ...set, name: "Different draft" })).statusCode,
    409,
  );

  assert.deepEqual(JSON.parse((await gateway.publish()).body), { set });
  assert.deepEqual(JSON.parse((await gateway.publish()).body), { set });
  assert.equal(gateway.writes(), 79);
  assert.deepEqual(JSON.parse((await gateway.list()).body), [
    { ...set, userId: "owner" },
  ]);
  assert.deepEqual(JSON.parse((await gateway.list("other")).body), []);
  assert.equal((await gateway.remove("other")).statusCode, 404);
  assert.equal(gateway.verseCount(), 27);

  assert.equal((await gateway.remove()).statusCode, 503);
  assert.deepEqual(JSON.parse((await gateway.list()).body), []);
  assert.equal((await gateway.publish()).statusCode, 410);
  assert.equal((await gateway.remove()).statusCode, 200);
  assert.equal(gateway.verseCount(), 0);
  assert.equal((await gateway.remove()).statusCode, 200);
});
