import { mkdirSync } from "node:fs";
import { createApp } from "./server.ts";
import { SqliteStore } from "./sqlite-store.ts";
const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DB_PATH ?? "data/personality.db";
if (dbPath !== ":memory:") mkdirSync("data", { recursive: true });
createApp(new SqliteStore(dbPath)).listen(port, () => console.log(`listening on ${port}`));
