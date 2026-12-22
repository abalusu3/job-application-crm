// Reads the public job lists of Greenhouse, Lever, Ashby and Workday. Read-only.
import type { Company, JobSystem } from "../shared/types.ts";

export type Fetcher = (url: string) => Promise<unknown>;

export interface Posting {
  externalId: string;
  title: string;
  location: string;
  workplace: string; // "remote", "hybrid", "onsite" or ""
  salary: string;
  salaryMax: number | null; // annual USD, when known
  link: string;
  description: string;
  postedAt: string;
  detailed: boolean; // false until the job's own page has been read (Workday)
}

export interface Listing {
  postings: Posting[];
  complete: boolean; // false if the board may hold jobs that weren't listed
}

export type Board = Pick<Company, "jobSystem" | "boardName" | "region">;

// Workday turns away rapid requests, across its sites, so space them out.
const WORKDAY_GAP_MS = 1500;
let nextWorkdayAt = 0;
async function workdayTurn() {
  const at = Math.max(Date.now(), nextWorkdayAt);
  nextWorkdayAt = at + WORKDAY_GAP_MS;
  await new Promise((resolve) => setTimeout(resolve, at - Date.now()));
}

/** Returns parsed JSON for JSON responses, and the text of anything else. */
export const fetchUrl: Fetcher = async (url) => {
  const workday = new URL(url).hostname.endsWith(".myworkdayjobs.com");
  if (workday) await workdayTurn();
  // Workday job pages return a stub instead of the page if asked for JSON.
  const accept = workday ? "text/html,application/xml,text/plain" : "application/json";
  const res = await fetch(url, {
    headers: { "User-Agent": "jobtrack/0.1", Accept: accept },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(res.status === 404 ? "Job board not found" : `Job board returned ${res.status}`);
  return res.headers.get("content-type")?.includes("json") ? res.json() : res.text();
};

const BOARD_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const WORKDAY_HOST = /^[a-z0-9][a-z0-9_-]*\.wd\d+\.myworkdayjobs\.com$/;

/** Works out the job system and board name from a careers page link. */
export function parseBoardUrl(input: string): Board | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const [first = "", second = "", third = ""] = url.pathname.split("/").filter(Boolean);
  let jobSystem: JobSystem;
  let boardName = first;
  let region: Board["region"] = "";

  if (host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io") {
    jobSystem = "greenhouse";
    if (first === "embed") boardName = url.searchParams.get("for") ?? "";
  } else if (host === "boards-api.greenhouse.io") {
    jobSystem = "greenhouse";
    boardName = first === "v1" && second === "boards" ? third : "";
  } else if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    jobSystem = "lever";
    if (host === "jobs.eu.lever.co") region = "eu";
  } else if (host === "jobs.ashbyhq.com") {
    jobSystem = "ashby";
  } else if (WORKDAY_HOST.test(host)) {
    // e.g. acme.wd5.myworkdayjobs.com/en-US/Careers
    const site = /^[a-z]{2}-[A-Z]{2}$/.test(first) ? second : first;
    return BOARD_NAME.test(site)
      ? { jobSystem: "workday", boardName: `${host.replace(".myworkdayjobs.com", "")}/${site}`, region }
      : null;
  } else return null;

  return BOARD_NAME.test(boardName) ? { jobSystem, boardName, region } : null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? match;
    const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : match;
  });

/** Plain text from a posting's HTML. The result is only ever shown as text. */
export const htmlToText = (html: string) =>
  decode(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<\/(p|div|li|ul|ol|h[1-6])>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const str = (v: unknown) => (typeof v === "string" ? v : "");
const webLink = (v: unknown) => (/^https?:\/\//i.test(str(v)) ? str(v) : "");
const workplaceOf = (v: string) => {
  const s = v.toLowerCase().replace(/[^a-z]/g, "");
  return s.includes("remote") ? "remote" : s.includes("hybrid") ? "hybrid" : s.includes("onsite") ? "onsite" : "";
};

function money(min: number | undefined, max: number | undefined, currency: string, period = "") {
  const values = [...new Set([min, max].filter((v): v is number => typeof v === "number"))];
  if (!values.length) return "";
  return `${currency} ${values.map((v) => v.toLocaleString("en-US")).join(" - ")}${period}`.trim();
}

const list = (value: unknown): any[] => {
  if (!Array.isArray(value)) throw new Error("Unexpected response from the job board");
  return value;
};

function fromGreenhouse(j: any): Posting {
  const location = str(j.location?.name);
  return {
    externalId: String(j.id),
    title: str(j.title),
    location,
    workplace: workplaceOf(location),
    salary: "",
    salaryMax: null,
    link: webLink(j.absolute_url),
    // Greenhouse sends the HTML with its tags escaped.
    description: htmlToText(decode(str(j.content))),
    postedAt: str(j.first_published) || str(j.updated_at),
    detailed: true,
  };
}

function fromLever(j: any): Posting {
  const pay = j.salaryRange;
  const annual = /year/i.test(str(pay?.interval));
  const sections = list(j.lists ?? []).map((l) => `${str(l.text)}\n${htmlToText(str(l.content))}`);
  return {
    externalId: str(j.id),
    title: str(j.text),
    location: (j.categories?.allLocations?.join("; ") as string) || str(j.categories?.location),
    workplace: workplaceOf(str(j.workplaceType)),
    salary: pay ? money(pay.min, pay.max, str(pay.currency), annual ? "" : ` (${str(pay.interval)})`) : "",
    salaryMax: pay && annual && pay.currency === "USD" && typeof pay.max === "number" ? pay.max : null,
    link: webLink(j.hostedUrl),
    description: [str(j.descriptionPlain), ...sections, str(j.additionalPlain)].filter(Boolean).join("\n\n").trim(),
    postedAt: typeof j.createdAt === "number" ? new Date(j.createdAt).toISOString() : "",
    detailed: true,
  };
}

function fromAshby(j: any): Posting {
  const pay = j.compensation?.summaryComponents?.find((c: any) => c.compensationType === "Salary");
  const annual = pay?.interval === "1 YEAR";
  return {
    // The id is in real responses but not in the docs, so fall back to the job's address.
    externalId: str(j.id) || str(j.jobUrl),
    title: str(j.title),
    location: [j.location, ...(j.secondaryLocations ?? []).map((s: any) => s.location)].filter(Boolean).join("; "),
    workplace: workplaceOf(str(j.workplaceType) || (j.isRemote ? "remote" : "")),
    salary: pay ? money(pay.minValue, pay.maxValue, str(pay.currencyCode), annual ? "" : ` (${str(pay.interval)})`) : "",
    salaryMax: pay && annual && pay.currencyCode === "USD" && typeof pay.maxValue === "number" ? pay.maxValue : null,
    link: webLink(j.jobUrl),
    description: str(j.descriptionPlain),
    postedAt: str(j.publishedAt),
    detailed: true,
  };
}

// Workday publishes a sitemap for crawlers. It stops at this many jobs.
const WORKDAY_LIST_LIMIT = 100;

/** The site's address, from a board name like "acme.wd5/Careers". */
function workdaySite(boardName: string) {
  const [tenant, site] = boardName.split("/");
  const host = `${tenant}.myworkdayjobs.com`;
  if (!WORKDAY_HOST.test(host) || !BOARD_NAME.test(site ?? "")) throw new Error("Unrecognised Workday address");
  return { origin: `https://${host}`, site };
}

/** Whether robots.txt lets any crawler read this path. */
export function robotsAllows(robots: string, path: string): boolean {
  let applies = false;
  let inAgents = false;
  let best = { length: -1, allow: true };
  for (const line of robots.split("\n")) {
    const [, key = "", value = ""] = line.match(/^\s*([A-Za-z-]+)\s*:\s*([^#\r]*?)\s*(#.*)?\r?$/) ?? [];
    const k = key.toLowerCase();
    if (k === "user-agent") {
      applies = (inAgents && applies) || value === "*" || value.toLowerCase() === "jobtrack";
      inAgents = true;
    } else if (k === "allow" || k === "disallow") {
      inAgents = false;
      // The longest matching rule wins.
      if (applies && value && path.startsWith(value) && value.length > best.length)
        best = { length: value.length, allow: k === "allow" };
    }
  }
  return best.allow;
}

const words = (slug: string) => decodeURIComponent(slug).replace(/---/g, " - ").replace(/--/g, ", ").replace(/-/g, " ");

async function listWorkday(boardName: string, get: Fetcher): Promise<Listing> {
  const { origin, site } = workdaySite(boardName);
  const robots = String(await get(`${origin}/robots.txt`));
  if (!robotsAllows(robots, `/${site}/siteMap.xml`) || !robotsAllows(robots, `/${site}/job/`))
    throw new Error("This site asks automated tools not to read its jobs");

  const xml = String(await get(`${origin}/${site}/siteMap.xml`));
  if (!xml.includes("<urlset")) throw new Error("Unexpected response from the job board");
  const urls = [...xml.matchAll(/<loc>\s*(.*?)\s*<\/loc>/g)].map((m) => decode(m[1]));

  const postings = urls
    .filter((url) => url.startsWith(`${origin}/${site}/job/`))
    .map((link): Posting => {
      const parts = link.slice(`${origin}/${site}/job/`.length).split("/");
      const slug = parts.at(-1)!;
      const cut = slug.lastIndexOf("_");
      const location = parts.length > 1 ? words(parts[0]) : "";
      return {
        // The requisition number stays the same if the title is edited.
        externalId: cut > 0 ? slug.slice(cut + 1) : slug,
        title: words(cut > 0 ? slug.slice(0, cut) : slug),
        location,
        workplace: workplaceOf(location),
        salary: "",
        salaryMax: null,
        link,
        description: "",
        postedAt: "",
        detailed: false,
      };
    });
  return { postings, complete: urls.length < WORKDAY_LIST_LIMIT };
}

/** Reads one Workday job page. Returns null if it no longer shows a job. */
export async function fetchWorkdayJob(boardName: string, link: string, get: Fetcher) {
  const { origin, site } = workdaySite(boardName);
  if (!link.startsWith(`${origin}/${site}/job/`)) throw new Error("Not a job page on this site");
  const html = await get(link);
  // Anything but a page is a problem with the request, not proof the job closed.
  if (typeof html !== "string" || !/<html/i.test(html)) throw new Error("Unexpected response from the job board");
  const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (!block) return null;
  const job = JSON.parse(block[1]);
  if (job["@type"] !== "JobPosting") return null;
  const places = [job.jobLocation, job.applicantLocationRequirements].flat();
  const location = [...new Set(places.map((p: any) => str(p?.address?.addressLocality) || str(p?.name)).filter(Boolean))].join("; ");
  return {
    title: str(job.title),
    location,
    // Workday marks some office-based jobs TELECOMMUTE too, so that alone doesn't mean remote.
    workplace: workplaceOf(location) || (job.jobLocationType === "TELECOMMUTE" ? "flexible" : ""),
    description: htmlToText(str(job.description)),
    postedAt: str(job.datePosted),
  };
}

const LEVER_PAGE = 100;

export async function fetchPostings(board: Board, get: Fetcher): Promise<Listing> {
  const name = encodeURIComponent(board.boardName);
  let postings: Posting[];

  if (board.jobSystem === "workday") return listWorkday(board.boardName, get);

  if (board.jobSystem === "greenhouse") {
    const data = (await get(`https://boards-api.greenhouse.io/v1/boards/${name}/jobs?content=true`)) as any;
    postings = list(data?.jobs).map(fromGreenhouse);
  } else if (board.jobSystem === "ashby") {
    const data = (await get(`https://api.ashbyhq.com/posting-api/job-board/${name}?includeCompensation=true`)) as any;
    postings = list(data?.jobs).filter((j) => j.isListed !== false).map(fromAshby);
  } else {
    const host = board.region === "eu" ? "api.eu.lever.co" : "api.lever.co";
    const all: any[] = [];
    for (let skip = 0; skip < 50 * LEVER_PAGE; skip += LEVER_PAGE) {
      const page = list(await get(`https://${host}/v0/postings/${name}?mode=json&skip=${skip}&limit=${LEVER_PAGE}`));
      all.push(...page);
      if (page.length < LEVER_PAGE) break;
    }
    postings = all.map(fromLever);
  }
  return { postings: postings.filter((p) => p.externalId && p.title), complete: true };
}

/** Greenhouse only gives pay one job at a time. */
export async function fetchGreenhousePay(boardName: string, id: string, get: Fetcher) {
  const data = (await get(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardName)}/jobs/${encodeURIComponent(id)}?pay_transparency=true`,
  )) as any;
  const ranges: any[] = (data?.pay_input_ranges ?? []).filter((r: any) => r.currency_type === "USD");
  if (!ranges.length) return { salary: "", salaryMax: null };
  const min = Math.min(...ranges.map((r) => r.min_cents)) / 100;
  const max = Math.max(...ranges.map((r) => r.max_cents)) / 100;
  // Small figures are hourly or monthly rates, which can't be compared with a yearly minimum.
  const yearly = max >= 10_000;
  return { salary: money(min, max, "USD", yearly ? "" : " (not a yearly rate)"), salaryMax: yearly ? Math.round(max) : null };
}
