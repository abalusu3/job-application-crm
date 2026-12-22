import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { CLOSE_REASONS, STAGES, type Job, type NewJob } from "../shared/types.ts";

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");

// Each entry runs once, in order. Add new entries; never edit one that has shipped.
const MIGRATIONS = [
  `
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY,
    company TEXT NOT NULL,
    role TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    salary TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    deadline TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE resumes (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE applications (
    id INTEGER PRIMARY KEY,
    job_id INTEGER NOT NULL UNIQUE REFERENCES jobs(id) ON DELETE CASCADE,
    stage TEXT NOT NULL DEFAULT 'saved' CHECK (stage IN (${list(STAGES)})),
    applied_on TEXT,
    resume_id INTEGER REFERENCES resumes(id) ON DELETE SET NULL,
    cover_letter TEXT NOT NULL DEFAULT '',
    answers TEXT NOT NULL DEFAULT '',
    close_reason TEXT CHECK (close_reason IN (${list(CLOSE_REASONS)}))
  );
  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    happened_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    notes TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE contacts (
    id INTEGER PRIMARY KEY,
    job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    relationship TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    experience TEXT NOT NULL DEFAULT '',
    skills TEXT NOT NULL DEFAULT '',
    saved_answers TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE watchlist (
    id INTEGER PRIMARY KEY,
    company TEXT NOT NULL,
    job_system TEXT NOT NULL CHECK (job_system IN ('greenhouse','lever','ashby')),
    board_name TEXT NOT NULL,
    UNIQUE (job_system, board_name)
  );
  `,
];

export type Db = Database.Database;

export function openDb(path: string): Db {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  const version = db.pragma("user_version", { simple: true }) as number;
  MIGRATIONS.slice(version).forEach((sql, i) => {
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version + i + 1}`);
    })();
  });
  return db;
}

const SELECT_JOBS = `
  SELECT j.id, j.company, j.role, j.location, j.salary, j.source, j.link,
         j.description, j.deadline, j.created_at AS createdAt, a.stage
  FROM jobs j JOIN applications a ON a.job_id = j.id`;

export function listJobs(db: Db): Job[] {
  return db.prepare(`${SELECT_JOBS} ORDER BY j.id DESC`).all() as Job[];
}

export function createJob(db: Db, job: Required<NewJob>): Job {
  return db.transaction(() => {
    const { lastInsertRowid: jobId } = db
      .prepare(
        `INSERT INTO jobs (company, role, location, salary, source, link, description, deadline)
         VALUES (@company, @role, @location, @salary, @source, @link, @description, @deadline)`,
      )
      .run(job);
    const { lastInsertRowid: applicationId } = db
      .prepare("INSERT INTO applications (job_id) VALUES (?)")
      .run(jobId);
    db.prepare("INSERT INTO events (application_id, type) VALUES (?, 'saved')").run(applicationId);
    return db.prepare(`${SELECT_JOBS} WHERE j.id = ?`).get(jobId) as Job;
  })();
}

export function deleteJob(db: Db, id: number): boolean {
  return db.prepare("DELETE FROM jobs WHERE id = ?").run(id).changes > 0;
}
