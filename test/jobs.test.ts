import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";

async function withServer(path: string, run: (url: string) => Promise<void>) {
  const db = openDb(path);
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as { port: number };
  try {
    await run(`http://127.0.0.1:${port}/api/jobs`);
  } finally {
    server.closeAllConnections();
    server.close();
    db.close();
  }
}

const post = (url: string, body: object) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("jobs persist across restarts, validate input and delete cleanly", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jobtrack-"));
  const path = join(dir, "test.db");
  try {
    await withServer(path, async (url) => {
      assert.equal((await post(url, { company: "Northwind", role: "Engineer" })).status, 201);
      assert.equal((await post(url, { company: " ", role: "Engineer" })).status, 400);
      assert.equal((await post(url, { company: "A", role: "B", link: "javascript:alert(1)" })).status, 400);
    });
    await withServer(path, async (url) => {
      const jobs = await (await fetch(url)).json();
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0].company, "Northwind");
      assert.equal(jobs[0].stage, "saved");
      assert.equal((await fetch(`${url}/${jobs[0].id}`, { method: "DELETE" })).status, 204);
      assert.deepEqual(await (await fetch(url)).json(), []);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
