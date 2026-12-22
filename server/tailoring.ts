import {
  EMPTY_PROFILE,
  profileSchema,
  tailoredSchema,
  type Profile,
  type ProfileState,
  type Tailored,
  type TailoringDetail,
  type TailoringRow,
} from "../shared/profile.ts";
import type { Db } from "./db.ts";

/** A mistake the person, or Claude, can fix. Its message is safe to show. */
export class UserError extends Error {}

interface ProfileRecord {
  data: string;
  confirmed: number;
  resumeName: string;
  resumeText: string;
}

function record(db: Db): ProfileRecord {
  db.prepare("INSERT OR IGNORE INTO profile (id) VALUES (1)").run();
  return db
    .prepare("SELECT data, confirmed, resume_name AS resumeName, resume_text AS resumeText FROM profile WHERE id = 1")
    .get() as ProfileRecord;
}

export function getProfile(db: Db): ProfileState & { resumeText: string } {
  const row = record(db);
  return {
    profile: row.data ? JSON.parse(row.data) : EMPTY_PROFILE,
    confirmed: row.confirmed === 1,
    resumeName: row.resumeName,
    resumeText: row.resumeText,
  };
}

function parse<T>(schema: { safeParse: (v: unknown) => any }, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new UserError(`${issue.path.join(".")}: ${issue.message}`);
}

/** Gives each role a unique id, which tailored versions refer to. */
function withIds(profile: Profile): Profile {
  const used = new Set<string>();
  let next = 1;
  const experience = profile.experience.map((role) => {
    let id = role.id;
    while (!id || used.has(id)) id = `e${next++}`;
    used.add(id);
    return { ...role, id };
  });
  return { ...profile, experience };
}

function writeProfile(db: Db, profile: Profile, confirmed: boolean) {
  record(db);
  db.transaction(() => {
    db.prepare("UPDATE profile SET data = ?, confirmed = ? WHERE id = 1").run(
      JSON.stringify(withIds(profile)),
      Number(confirmed),
    );
    // Drafts were written from the old facts.
    db.prepare("UPDATE tailorings SET status = 'queued', content = '', flags = '[]'").run();
  })();
}

/** Saved by the person in the app, which confirms it. */
export function confirmProfile(db: Db, input: unknown) {
  writeProfile(db, parse<Profile>(profileSchema, input), true);
}

/** Proposed by Claude. It can't replace facts the person has confirmed. */
export function proposeProfile(db: Db, input: unknown) {
  if (getProfile(db).confirmed)
    throw new UserError("The profile is already confirmed. The person can edit it, or unlock it, in the app.");
  writeProfile(db, parse<Profile>(profileSchema, input), false);
}

export function unlockProfile(db: Db) {
  record(db);
  db.prepare("UPDATE profile SET confirmed = 0 WHERE id = 1").run();
}

export function saveResume(db: Db, name: string, text: string) {
  record(db);
  db.prepare("UPDATE profile SET resume_name = ?, resume_text = ? WHERE id = 1").run(name, text);
}

export function listTailorings(db: Db): TailoringRow[] {
  const rows = db
    .prepare(
      `SELECT j.id AS jobId, j.company, j.role, j.description != '' AS hasDescription,
              COALESCE(t.status, '') AS status
       FROM jobs j JOIN applications a ON a.job_id = j.id LEFT JOIN tailorings t ON t.job_id = j.id
       WHERE a.stage = 'saved' OR t.job_id IS NOT NULL
       ORDER BY j.id DESC`,
    )
    .all() as (Omit<TailoringRow, "hasDescription"> & { hasDescription: number })[];
  return rows.map((r) => ({ ...r, hasDescription: r.hasDescription === 1 }));
}

/** Queues jobs for tailoring, or queues them again with a note on what to change. */
export function queueJobs(db: Db, jobIds: number[], request = "") {
  if (!getProfile(db).confirmed) throw new UserError("Confirm your profile first");
  const queue = db.prepare(
    `INSERT INTO tailorings (job_id, request)
     SELECT id, ? FROM jobs WHERE id = ? AND description != ''
     ON CONFLICT (job_id) DO UPDATE SET status = 'queued', content = '', flags = '[]', request = excluded.request`,
  );
  db.transaction(() => jobIds.forEach((id) => queue.run(request, id)))();
}

export function getTailoring(db: Db, jobId: number): TailoringDetail | undefined {
  const row = db.prepare("SELECT status, content, flags, request FROM tailorings WHERE job_id = ?").get(jobId) as
    | { status: TailoringDetail["status"]; content: string; flags: string; request: string }
    | undefined;
  return row && { ...row, content: row.content ? JSON.parse(row.content) : null, flags: JSON.parse(row.flags) };
}

const numbers = (text: string) => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ""));

/** Checks a tailored version against the profile. Returns claims the person should look at. */
export function checkTailored(profile: Profile, tailored: Tailored): string[] {
  const skills = new Set(profile.skills.map((s) => s.toLowerCase()));
  const extra = tailored.skills.filter((s) => !skills.has(s.toLowerCase()));
  if (extra.length) throw new UserError(`Not in the profile's skills: ${extra.join(", ")}. Remove them.`);

  for (const change of tailored.experience) {
    const role = profile.experience.find((r) => r.id === change.id);
    if (!role) throw new UserError(`No experience with id "${change.id}"`);
    const bad = change.bullets.find((b) => b.from >= role.bullets.length);
    if (bad) throw new UserError(`Role ${change.id} has no bullet ${bad.from}`);
  }

  const known = new Set(numbers(JSON.stringify(profile)));
  const written = [tailored.summary, ...tailored.experience.flatMap((r) => r.bullets.map((b) => b.text))];
  return written.flatMap((text) => {
    const added = numbers(text).filter((n) => !known.has(n));
    return added.length ? [`Number not in your profile (${added.join(", ")}): "${text}"`] : [];
  });
}

export function saveTailored(db: Db, jobId: number, input: unknown): string[] {
  const { profile, confirmed } = getProfile(db);
  if (!confirmed) throw new UserError("The person hasn't confirmed their profile yet");
  if (getTailoring(db, jobId)?.status !== "queued") throw new UserError("That job isn't waiting to be tailored");
  const content = parse<Tailored>(tailoredSchema, input);
  const flags = checkTailored(profile, content);
  db.prepare("UPDATE tailorings SET status = 'draft', content = ?, flags = ? WHERE job_id = ?").run(
    JSON.stringify(content),
    JSON.stringify(flags),
    jobId,
  );
  return flags;
}

export function approveTailoring(db: Db, jobId: number) {
  const { changes } = db.prepare("UPDATE tailorings SET status = 'approved' WHERE job_id = ? AND status = 'draft'").run(jobId);
  if (!changes) throw new UserError("There's no draft to approve");
}
