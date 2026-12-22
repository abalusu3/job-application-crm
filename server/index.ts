import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { fetchUrl } from "./boards.ts";
import { openDb } from "./db.ts";
import { check, staleCompanies } from "./discovery.ts";

const dbPath = process.env.DB_PATH ?? fileURLToPath(new URL("../data/jobtrack.db", import.meta.url));

const db = openDb(dbPath);

// While the app runs, check any company not looked at in the last day.
const checkStale = () => check(db, fetchUrl, () => staleCompanies(db)).catch(console.error);
setInterval(checkStale, 3_600_000);

createApp(db).listen(8787, "127.0.0.1", (error) => {
  if (error) throw error;
  console.log("API on http://127.0.0.1:8787");
  checkStale();
});
