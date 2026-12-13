import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import * as commands from "@aws-sdk/lib-dynamodb";
import { createHandler } from "./handler.mjs";

const { VERSE_SETS_TABLE, VERSES_TABLE } = process.env;
if (!VERSE_SETS_TABLE || !VERSES_TABLE)
  throw new Error("Set both staging table names.");

const client = commands.DynamoDBDocumentClient.from(new DynamoDBClient({}));
export const handler = createHandler(
  (operation, input) => client.send(new commands[operation](input)),
  { sets: VERSE_SETS_TABLE, verses: VERSES_TABLE },
);
