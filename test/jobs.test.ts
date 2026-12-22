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

test("stage moves, notes and contacts are recorded", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jobtrack-"));
  try {
    await withServer(join(dir, "test.db"), async (url) => {
      const { id } = await (await post(url, { company: "Northwind", role: "Engineer" })).json();
      const patch = (body: object) =>
        fetch(`${url}/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

      const applied = await (await patch({ stage: "applied" })).json();
      assert.match(applied.appliedOn, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(applied.company, "Northwind");

      const closed = await (await patch({ stage: "closed", closeReason: "rejected" })).json();
      assert.equal(closed.closeReason, "rejected");
      assert.equal(closed.appliedOn, applied.appliedOn);

      const reset = await (await patch({ stage: "saved" })).json();
      assert.deepEqual([reset.appliedOn, reset.closeReason], ["", ""]);

      assert.equal((await patch({ stage: "nope" })).status, 400);
      assert.equal((await patch({ company: "" })).status, 400);

      assert.equal((await post(`${url}/${id}/notes`, { notes: "Asked about React" })).status, 204);
      assert.equal((await post(`${url}/${id}/contacts`, { name: "Sam", relationship: "referral" })).status, 204);

      const detail = await (await fetch(`${url}/${id}`)).json();
      assert.equal(detail.job.contactCount, 1);
      assert.deepEqual(
        detail.events.map((e: { type: string }) => e.type),
        ["note", "stage:saved", "stage:closed", "stage:applied", "saved"],
      );
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("next steps validate, and only notes can be edited or deleted", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jobtrack-"));
  try {
    await withServer(join(dir, "test.db"), async (url) => {
      const { id } = await (await post(url, { company: "Northwind", role: "Engineer" })).json();
      const send = (target: string, method: string, body?: object) =>
        fetch(target, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
      const job = `${url}/${id}`;
      const notes = url.replace("/jobs", "/notes");

      const step = { nextStep: "Interview", nextStepDate: "2026-12-23", nextStepTime: "14:00" };
      const saved = await (await send(job, "PATCH", step)).json();
      assert.equal(saved.nextStepTime, "14:00");
      assert.equal((await send(job, "PATCH", { nextStep: "" })).status, 400);
      assert.equal((await send(job, "PATCH", { nextStepDate: "" })).status, 400);

      await post(`${job}/notes`, { notes: "Tpyo" });
      const [note, savedEvent] = (await (await fetch(job)).json()).events;
      assert.equal((await send(`${notes}/${note.id}`, "PATCH", { notes: "Typo" })).status, 204);
      assert.equal((await (await fetch(job)).json()).events[0].notes, "Typo");
      assert.equal((await send(`${notes}/${savedEvent.id}`, "DELETE")).status, 404);
      assert.equal((await send(`${notes}/${note.id}`, "DELETE")).status, 204);
      assert.equal((await (await fetch(job)).json()).events.length, 1);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
