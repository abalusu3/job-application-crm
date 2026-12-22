import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";

const dbPath = process.env.DB_PATH ?? fileURLToPath(new URL("../data/jobtrack.db", import.meta.url));

createApp(openDb(dbPath)).listen(8787, "127.0.0.1", (error) => {
  if (error) throw error;
  console.log("API on http://127.0.0.1:8787");
});
