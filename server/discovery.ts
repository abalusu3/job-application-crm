import type { CheckResult, Company, Filters, Job, Match, Matches } from "../shared/types.ts";
import {
  fetchGreenhousePay,
  fetchPostings,
  fetchWorkdayJob,
  type Board,
  type Fetcher,
  type Listing,
  type Posting,
} from "./boards.ts";
import { createJob, type Db } from "./db.ts";

const SHOWN = 200;
const PAY_LOOKUPS_PER_CHECK = 100;
const PAGE_READS_PER_CHECK = 40;
// Unsaved jobs that dropped off a partial list are hidden after this long.
const UNSEEN_DAYS = 30;
export const NO_FILTERS: Filters = { include: [], exclude: [], locations: [], includeRemote: true, minSalary: 0 };

// Whole words only, so "intern" doesn't match "internal".
const contains = (text: string, phrase: string) =>
  new RegExp(`(^|[^a-z0-9])${phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(
    text.toLowerCase(),
  );

type Filterable = Pick<Posting, "title" | "location" | "workplace" | "salaryMax">;

export function matchesFilters(p: Filterable, f: Filters): boolean {
  if (f.include.length && !f.include.some((w) => contains(p.title, w))) return false;
  if (f.exclude.some((w) => contains(p.title, w))) return false;
  if (f.locations.length) {
    const here = f.locations.some((w) => contains(p.location, w));
    if (!here && !(f.includeRemote && p.workplace === "remote")) return false;
  } else if (!f.includeRemote && p.workplace === "remote") return false;
  // Jobs that list no salary stay in.
  return !(f.minSalary && p.salaryMax !== null && p.salaryMax < f.minSalary);
}

export function getFilters(db: Db): Filters {
  const row = db.prepare("SELECT value FROM filters WHERE id = 1").get() as { value: string } | undefined;
  return row ? { ...NO_FILTERS, ...JSON.parse(row.value) } : NO_FILTERS;
}

export function saveFilters(db: Db, filters: Filters) {
  db.prepare(
    "INSERT INTO filters (id, value) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value",
  ).run(JSON.stringify(filters));
}

const SELECT_COMPANIES = `
  SELECT id, company, job_system AS jobSystem, board_name AS boardName, region,
         last_checked AS lastChecked, last_error AS lastError
  FROM watchlist`;

export function listCompanies(db: Db): Company[] {
  return db.prepare(`${SELECT_COMPANIES} ORDER BY company COLLATE NOCASE`).all() as Company[];
}

function storePostings(db: Db, company: Company, { postings, complete }: Listing): number {
  const key = [company.jobSystem, company.boardName] as const;
  const exists = db.prepare("SELECT 1 FROM postings WHERE job_system = ? AND board_name = ? AND external_id = ?");
  const upsert = db.prepare(`
    INSERT INTO postings (job_system, board_name, external_id, company, title, location, workplace,
                          salary, salary_max, link, description, posted_at, detailed, last_seen)
    VALUES (@jobSystem, @boardName, @externalId, @company, @title, @location, @workplace,
            @salary, @salaryMax, @link, @description, @postedAt, @detailed, @lastSeen)
    ON CONFLICT (job_system, board_name, external_id) DO UPDATE SET
      company = excluded.company, link = excluded.link, gone = 0, last_seen = excluded.last_seen,
      -- A list entry must not overwrite what was read from the job's own page.
      title = CASE WHEN postings.detailed > excluded.detailed THEN postings.title ELSE excluded.title END,
      location = CASE WHEN postings.detailed > excluded.detailed THEN postings.location ELSE excluded.location END,
      workplace = CASE WHEN postings.detailed > excluded.detailed THEN postings.workplace ELSE excluded.workplace END,
      description = CASE WHEN postings.detailed > excluded.detailed THEN postings.description ELSE excluded.description END,
      posted_at = CASE WHEN postings.detailed > excluded.detailed THEN postings.posted_at ELSE excluded.posted_at END,
      -- Keep pay looked up separately (Greenhouse).
      salary = CASE WHEN postings.salary_checked THEN postings.salary ELSE excluded.salary END,
      salary_max = CASE WHEN postings.salary_checked THEN postings.salary_max ELSE excluded.salary_max END`);

  return db.transaction(() => {
    let added = 0;
    // Missing from a partial list doesn't mean the job is gone.
    if (complete) db.prepare("UPDATE postings SET gone = 1 WHERE job_system = ? AND board_name = ?").run(...key);
    const lastSeen = new Date().toISOString();
    for (const p of postings) {
      if (!exists.get(...key, p.externalId)) added++;
      upsert.run({
        ...p,
        detailed: Number(p.detailed),
        lastSeen,
        jobSystem: company.jobSystem,
        boardName: company.boardName,
        company: company.company,
      });
    }
    return added;
  })();
}

async function lookUpPay(db: Db, company: Company, get: Fetcher) {
  const filters = getFilters(db);
  const candidates = db
    .prepare(
      `SELECT id, external_id AS externalId, title, location, workplace, salary_max AS salaryMax
       FROM postings WHERE job_system = 'greenhouse' AND board_name = ?
         AND state = 'new' AND gone = 0 AND salary_checked = 0`,
    )
    .all(company.boardName) as (Filterable & { id: number; externalId: string })[];
  const update = db.prepare("UPDATE postings SET salary = ?, salary_max = ?, salary_checked = 1 WHERE id = ?");

  for (const p of candidates.filter((c) => matchesFilters(c, filters)).slice(0, PAY_LOOKUPS_PER_CHECK)) {
    try {
      const pay = await fetchGreenhousePay(company.boardName, p.externalId, get);
      update.run(pay.salary, pay.salaryMax, p.id);
    } catch {
      return; // Pay is extra detail; try again at the next check.
    }
  }
}

async function readWorkdayPages(db: Db, company: Company, listing: Listing, get: Fetcher) {
  const filters = getFilters(db);
  const unread = db
    .prepare(
      `SELECT id, title, link FROM postings
       WHERE job_system = 'workday' AND board_name = ? AND state = 'new' AND gone = 0 AND detailed = 0
       ORDER BY id`,
    )
    .all(company.boardName) as { id: number; title: string; link: string }[];
  const update = db.prepare(
    `UPDATE postings SET title = @title, location = @location, workplace = @workplace,
       description = @description, posted_at = @postedAt, detailed = 1 WHERE id = @id`,
  );
  const markGone = db.prepare("UPDATE postings SET gone = 1 WHERE id = ?");

  // Only the title is reliable before reading the page, so other filters wait.
  const titles = { ...NO_FILTERS, include: filters.include, exclude: filters.exclude };
  const wanted = unread.filter((p) => matchesFilters({ ...p, location: "", workplace: "", salaryMax: null }, titles));
  for (const p of wanted.slice(0, PAGE_READS_PER_CHECK)) {
    try {
      const job = await fetchWorkdayJob(company.boardName, p.link, get);
      if (job) update.run({ ...job, id: p.id });
      else markGone.run(p.id);
    } catch {
      break; // Try the rest at the next check.
    }
  }

  // A saved job that left a partial list: its own page says whether it's still open.
  if (listing.complete) return;
  const listed = new Set(listing.postings.map((p) => p.externalId));
  const saved = db
    .prepare(
      `SELECT id, external_id AS externalId, link FROM postings
       WHERE job_system = 'workday' AND board_name = ? AND state = 'saved' AND job_id IS NOT NULL AND gone = 0`,
    )
    .all(company.boardName) as { id: number; externalId: string; link: string }[];
  for (const p of saved.filter((s) => !listed.has(s.externalId))) {
    try {
      if (!(await fetchWorkdayJob(company.boardName, p.link, get))) markGone.run(p.id);
    } catch {
      return;
    }
  }
}

/** Stores a board's jobs, then reads any extra detail they need. */
async function importListing(db: Db, company: Company, listing: Listing, get: Fetcher) {
  const added = storePostings(db, company, listing);
  if (company.jobSystem === "greenhouse") await lookUpPay(db, company, get);
  if (company.jobSystem === "workday") await readWorkdayPages(db, company, listing, get);
  return added;
}

async function checkCompany(db: Db, company: Company, get: Fetcher): Promise<number | null> {
  const stamp = () => new Date().toISOString();
  try {
    const listing = await fetchPostings(company, get);
    // The company may have been removed while we were waiting.
    if (!db.prepare("SELECT 1 FROM watchlist WHERE id = ?").get(company.id)) return 0;
    const added = await importListing(db, company, listing, get);
    db.prepare("UPDATE watchlist SET last_checked = ?, last_error = '' WHERE id = ?").run(stamp(), company.id);
    return added;
  } catch (e) {
    db.prepare("UPDATE watchlist SET last_checked = ?, last_error = ? WHERE id = ?").run(
      stamp(),
      (e as Error).message,
      company.id,
    );
    return null;
  }
}

const running = new WeakMap<Db, Promise<unknown>>();

/** Checks the given companies, one at a time. Checks never overlap. */
export function check(db: Db, get: Fetcher, companies = () => listCompanies(db)): Promise<CheckResult> {
  const next = (running.get(db) ?? Promise.resolve()).then(async () => {
    const result: CheckResult = { checked: 0, added: 0, failed: 0 };
    for (const company of companies()) {
      const added = await checkCompany(db, company, get);
      result.checked++;
      if (added === null) result.failed++;
      else result.added += added;
    }
    return result;
  });
  running.set(db, next.catch(() => {}));
  return next;
}

/** Companies not checked in the last day. */
export const staleCompanies = (db: Db) =>
  listCompanies(db).filter((c) => !c.lastChecked || Date.now() - Date.parse(c.lastChecked) > 86_400_000);

export async function addCompany(db: Db, name: string, board: Board, get: Fetcher): Promise<Company | string> {
  const duplicate = db.prepare("SELECT 1 FROM watchlist WHERE job_system = ? AND board_name = ?");
  if (duplicate.get(board.jobSystem, board.boardName)) return "You're already watching that job board";

  // Make sure the board loads before keeping it.
  let listing: Listing;
  try {
    listing = await fetchPostings(board, get);
  } catch (e) {
    return `Couldn't load that job board: ${(e as Error).message}`;
  }
  if (duplicate.get(board.jobSystem, board.boardName)) return "You're already watching that job board";

  // Workday board names look like "acme.wd5/Careers".
  const short = board.jobSystem === "workday" ? board.boardName.split(".")[0] : board.boardName;
  const company = name || short.charAt(0).toUpperCase() + short.slice(1);
  const { lastInsertRowid } = db
    .prepare("INSERT INTO watchlist (company, job_system, board_name, region) VALUES (?, ?, ?, ?)")
    .run(company, board.jobSystem, board.boardName, board.region);
  const added = db.prepare(`${SELECT_COMPANIES} WHERE id = ?`).get(lastInsertRowid) as Company;
  await importListing(db, added, listing, get);
  const lastChecked = new Date().toISOString();
  db.prepare("UPDATE watchlist SET last_checked = ? WHERE id = ?").run(lastChecked, added.id);
  return { ...added, lastChecked };
}

const sameLink = (link: string) => link.replace(/\/+$/, "").toLowerCase();

export function listMatches(db: Db): Matches {
  const filters = getFilters(db);
  const known = new Set(
    (db.prepare("SELECT link FROM jobs WHERE link != ''").all() as { link: string }[]).map((j) => sameLink(j.link)),
  );
  const rows = db
    .prepare(
      `SELECT p.id, w.company, p.title, p.location, p.workplace, p.salary, p.salary_max AS salaryMax,
              p.link, p.posted_at AS postedAt
       FROM postings p JOIN watchlist w ON w.job_system = p.job_system AND w.board_name = p.board_name
       WHERE p.state = 'new' AND p.gone = 0 AND p.detailed = 1
         AND (p.job_system != 'workday' OR p.last_seen > ?)
       ORDER BY p.posted_at DESC, p.id DESC`,
    )
    .all(new Date(Date.now() - UNSEEN_DAYS * 86_400_000).toISOString()) as (Match & { salaryMax: number | null })[];
  const all = rows.filter((r) => matchesFilters(r, filters) && !(r.link && known.has(sameLink(r.link))));
  return { total: all.length, matches: all.slice(0, SHOWN).map(({ salaryMax, ...match }) => match) };
}

const SYSTEM_NAMES = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", workday: "Workday" };

export function saveMatch(db: Db, id: number): Job | undefined {
  return db.transaction(() => {
    const p = db.prepare("SELECT * FROM postings WHERE id = ? AND state = 'new'").get(id) as any;
    if (!p) return undefined;
    const job = createJob(db, {
      company: p.company,
      role: p.title,
      location: p.location,
      salary: p.salary,
      source: SYSTEM_NAMES[p.job_system as keyof typeof SYSTEM_NAMES],
      link: p.link,
      description: p.description,
      deadline: "",
    });
    db.prepare("UPDATE postings SET state = 'saved', job_id = ? WHERE id = ?").run(job.id, id);
    return job;
  })();
}

export function dismissMatch(db: Db, id: number): boolean {
  return db.prepare("UPDATE postings SET state = 'dismissed' WHERE id = ? AND state = 'new'").run(id).changes > 0;
}
