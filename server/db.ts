import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLOSE_REASONS,
  STAGES,
  type ActivityEvent,
  type Contact,
  type Job,
  type JobDetail,
  type NewJob,
  type Status,
} from "../shared/types.ts";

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
  `
  ALTER TABLE applications ADD COLUMN next_step TEXT NOT NULL DEFAULT '';
  ALTER TABLE applications ADD COLUMN next_step_date TEXT NOT NULL DEFAULT '';
  ALTER TABLE applications ADD COLUMN next_step_time TEXT NOT NULL DEFAULT '';
  `,
  `
  ALTER TABLE watchlist ADD COLUMN region TEXT NOT NULL DEFAULT '';
  ALTER TABLE watchlist ADD COLUMN last_checked TEXT NOT NULL DEFAULT '';
  ALTER TABLE watchlist ADD COLUMN last_error TEXT NOT NULL DEFAULT '';
  -- Every posting seen. Keyed by board rather than watchlist row, so a dismissal
  -- survives removing and re-adding a company.
  CREATE TABLE postings (
    id INTEGER PRIMARY KEY,
    job_system TEXT NOT NULL,
    board_name TEXT NOT NULL,
    external_id TEXT NOT NULL,
    company TEXT NOT NULL,
    title TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    workplace TEXT NOT NULL DEFAULT '',
    salary TEXT NOT NULL DEFAULT '',
    salary_max INTEGER,
    salary_checked INTEGER NOT NULL DEFAULT 0,
    link TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    posted_at TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new','saved','dismissed')),
    job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    gone INTEGER NOT NULL DEFAULT 0,
    UNIQUE (job_system, board_name, external_id)
  );
  CREATE TABLE filters (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value TEXT NOT NULL
  );
  `,
  `
  -- Rebuilt to allow 'workday' as a job system.
  CREATE TABLE watchlist_new (
    id INTEGER PRIMARY KEY,
    company TEXT NOT NULL,
    job_system TEXT NOT NULL CHECK (job_system IN ('greenhouse','lever','ashby','workday')),
    board_name TEXT NOT NULL,
    region TEXT NOT NULL DEFAULT '',
    last_checked TEXT NOT NULL DEFAULT '',
    last_error TEXT NOT NULL DEFAULT '',
    UNIQUE (job_system, board_name)
  );
  INSERT INTO watchlist_new SELECT id, company, job_system, board_name, region, last_checked, last_error FROM watchlist;
  DROP TABLE watchlist;
  ALTER TABLE watchlist_new RENAME TO watchlist;
  -- 0 while only the address is known and the job's page hasn't been read.
  ALTER TABLE postings ADD COLUMN detailed INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE postings ADD COLUMN last_seen TEXT NOT NULL DEFAULT '';
  `,
  `
  ALTER TABLE profile ADD COLUMN data TEXT NOT NULL DEFAULT '';
  ALTER TABLE profile ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE profile ADD COLUMN resume_name TEXT NOT NULL DEFAULT '';
  ALTER TABLE profile ADD COLUMN resume_text TEXT NOT NULL DEFAULT '';
  CREATE TABLE tailorings (
    job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','draft','approved')),
    content TEXT NOT NULL DEFAULT '',
    flags TEXT NOT NULL DEFAULT '[]',
    request TEXT NOT NULL DEFAULT ''
  );
  `,
];

export type Db = Database.Database;

export const dbPath = () => process.env.DB_PATH ?? fileURLToPath(new URL("../data/jobtrack.db", import.meta.url));

export function openDb(path: string): Db {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  // The app and the MCP server may open the database at once, so take the write
  // lock before reading which migrations have run.
  db.transaction(() => {
    const version = db.pragma("user_version", { simple: true }) as number;
    MIGRATIONS.slice(version).forEach((sql, i) => {
      db.exec(sql);
      db.pragma(`user_version = ${version + i + 1}`);
    });
  }).immediate();
  return db;
}

const SELECT_JOBS = `
  SELECT j.id, j.company, j.role, j.location, j.salary, j.source, j.link,
         j.description, j.deadline, j.created_at AS createdAt, a.stage,
         COALESCE(a.applied_on, '') AS appliedOn,
         COALESCE(a.close_reason, '') AS closeReason,
         a.next_step AS nextStep, a.next_step_date AS nextStepDate, a.next_step_time AS nextStepTime,
         (SELECT MAX(e.happened_at) FROM events e WHERE e.application_id = a.id) AS lastActivity,
         (SELECT COUNT(*) FROM contacts c WHERE c.job_id = j.id) AS contactCount,
         EXISTS (SELECT 1 FROM postings p WHERE p.job_id = j.id AND p.gone = 1) AS postingRemoved
  FROM jobs j JOIN applications a ON a.job_id = j.id`;

export function listJobs(db: Db): Job[] {
  return db.prepare(`${SELECT_JOBS} ORDER BY lastActivity DESC, j.id DESC`).all() as Job[];
}

export function getJob(db: Db, id: number): Job | undefined {
  return db.prepare(`${SELECT_JOBS} WHERE j.id = ?`).get(id) as Job | undefined;
}

function addEvent(db: Db, jobId: number, type: string, notes = "") {
  db.prepare(
    "INSERT INTO events (application_id, type, notes) SELECT id, ?, ? FROM applications WHERE job_id = ?",
  ).run(type, notes, jobId);
}

export function createJob(db: Db, job: Required<NewJob>): Job {
  return db.transaction(() => {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO jobs (company, role, location, salary, source, link, description, deadline)
         VALUES (@company, @role, @location, @salary, @source, @link, @description, @deadline)`,
      )
      .run(job);
    const jobId = Number(lastInsertRowid);
    db.prepare("INSERT INTO applications (job_id) VALUES (?)").run(jobId);
    addEvent(db, jobId, "saved");
    return getJob(db, jobId)!;
  })();
}

export function updateJob(db: Db, current: Job, job: Required<NewJob>, status: Status): Job {
  return db.transaction(() => {
    db.prepare(
      `UPDATE jobs SET company = @company, role = @role, location = @location, salary = @salary,
         source = @source, link = @link, description = @description, deadline = @deadline
       WHERE id = @id`,
    ).run({ ...job, id: current.id });
    db.prepare(
      `UPDATE applications SET stage = @stage, applied_on = NULLIF(@appliedOn, ''),
         close_reason = NULLIF(@closeReason, ''), next_step = @nextStep,
         next_step_date = @nextStepDate, next_step_time = @nextStepTime
       WHERE job_id = @id`,
    ).run({ ...status, id: current.id });
    if (status.stage !== current.stage) addEvent(db, current.id, `stage:${status.stage}`);
    return getJob(db, current.id)!;
  })();
}

export function deleteJob(db: Db, id: number): boolean {
  return db.prepare("DELETE FROM jobs WHERE id = ?").run(id).changes > 0;
}

export function getDetail(db: Db, id: number): JobDetail | undefined {
  const job = getJob(db, id);
  if (!job) return undefined;
  const events = db
    .prepare(
      `SELECT e.id, e.type, e.happened_at AS happenedAt, e.notes
       FROM events e JOIN applications a ON a.id = e.application_id
       WHERE a.job_id = ? ORDER BY e.happened_at DESC, e.id DESC`,
    )
    .all(id) as ActivityEvent[];
  const contacts = db
    .prepare("SELECT id, name, relationship FROM contacts WHERE job_id = ? ORDER BY id")
    .all(id) as Contact[];
  return { job, events, contacts };
}

export function addNote(db: Db, jobId: number, notes: string) {
  addEvent(db, jobId, "note", notes);
}

// Only user-written notes can be changed; the rest of the timeline is history.
export function updateNote(db: Db, id: number, notes: string): boolean {
  return db.prepare("UPDATE events SET notes = ? WHERE id = ? AND type = 'note'").run(notes, id).changes > 0;
}

export function deleteNote(db: Db, id: number): boolean {
  return db.prepare("DELETE FROM events WHERE id = ? AND type = 'note'").run(id).changes > 0;
}

export function addContact(db: Db, job: Job, name: string, relationship: string) {
  db.prepare("INSERT INTO contacts (job_id, name, company, relationship) VALUES (?, ?, ?, ?)").run(
    job.id,
    name,
    job.company,
    relationship,
  );
}

export function deleteContact(db: Db, id: number): boolean {
  return db.prepare("DELETE FROM contacts WHERE id = ?").run(id).changes > 0;
}
