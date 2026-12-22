import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fetchPostings, htmlToText, parseBoardUrl, robotsAllows, type Fetcher } from "../server/boards.ts";
import { createApp } from "../server/app.ts";
import { addCompany, check, listMatches, matchesFilters, NO_FILTERS, saveFilters, saveMatch } from "../server/discovery.ts";
import { getJob, openDb } from "../server/db.ts";

// Trimmed to the shape of real responses seen on 2026-12-22.
const greenhouseJob = (id: number, title: string, location = "New York, NY") => ({
  id,
  title,
  location: { name: location },
  absolute_url: `https://job-boards.greenhouse.io/acme/jobs/${id}`,
  first_published: "2026-12-11T10:04:37-05:00",
  content: "&lt;p&gt;Build &amp;amp; ship.&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
});

test("careers links are recognised, and only those", () => {
  const read = (url: string) => {
    const b = parseBoardUrl(url);
    return b && `${b.jobSystem}:${b.boardName}:${b.region}`;
  };
  assert.equal(read("https://job-boards.greenhouse.io/acme/jobs/1"), "greenhouse:acme:");
  assert.equal(read("boards.greenhouse.io/embed/job_board?for=acme"), "greenhouse:acme:");
  assert.equal(read("jobs.eu.lever.co/acme"), "lever:acme:eu");
  assert.equal(read("https://jobs.ashbyhq.com/Acme"), "ashby:Acme:");
  assert.equal(read("https://evil.example/jobs.lever.co/acme"), null);
  assert.equal(read("https://jobs.lever.co/%2e%2e%2f"), null);
  assert.equal(read("not a link"), null);
  assert.equal(read("https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/x"), "workday:acme.wd5/Careers:");
  assert.equal(read("https://acme.wd5.myworkdayjobs.com/"), null);
  assert.equal(read("https://myworkdayjobs.com.evil.example/Careers"), null);
});

test("Lever and Ashby responses are read", async () => {
  const { postings: [lever] } = await fetchPostings({ jobSystem: "lever", boardName: "a", region: "" }, async () => [
    {
      id: "l1",
      text: "Engineer",
      categories: { location: "Atlanta" },
      workplaceType: "hybrid",
      salaryRange: { min: 85000, max: 175000, currency: "USD", interval: "per-year-salary" },
      hostedUrl: "https://jobs.lever.co/a/l1",
      descriptionPlain: "Do things",
      lists: [{ text: "Skills", content: "<li>SQL</li>" }],
      createdAt: 1788199939703,
    },
  ]);
  assert.deepEqual([lever.salary, lever.salaryMax, lever.workplace], ["USD 85,000 - 175,000", 175000, "hybrid"]);
  assert.match(lever.description, /Skills\n- SQL/);

  const { postings: [ashby] } = await fetchPostings({ jobSystem: "ashby", boardName: "a", region: "" }, async () => ({
    jobs: [
      {
        id: "a1",
        title: "Engineer",
        location: "Remote",
        workplaceType: "Remote",
        jobUrl: "javascript:alert(1)",
        compensation: {
          summaryComponents: [{ compensationType: "Salary", interval: "1 YEAR", currencyCode: "EUR", minValue: 1, maxValue: 2 }],
        },
      },
    ],
  }));
  assert.deepEqual([ashby.workplace, ashby.link, ashby.salaryMax], ["remote", "", null]);
  assert.equal(htmlToText("<p>a&#39;b &#99999999;</p>"), "a'b &#99999999;");
});

test("filters match whole words and keep jobs without a salary", () => {
  const job = { title: "Internal Tools Engineer", location: "Boston, MA", workplace: "", salaryMax: null };
  assert.ok(matchesFilters(job, { ...NO_FILTERS, exclude: ["intern"], minSalary: 100000 }));
  assert.ok(!matchesFilters(job, { ...NO_FILTERS, include: ["designer"] }));
  assert.ok(!matchesFilters(job, { ...NO_FILTERS, locations: ["New York"] }));
  assert.ok(matchesFilters({ ...job, workplace: "remote" }, { ...NO_FILTERS, locations: ["New York"] }));
  assert.ok(!matchesFilters({ ...job, salaryMax: 90000 }, { ...NO_FILTERS, minSalary: 100000 }));
});

test("checking adds no duplicates, remembers dismissals and flags removed postings", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jobtrack-"));
  let jobs = [greenhouseJob(1, "Software Engineer"), greenhouseJob(2, "Senior Engineer"), greenhouseJob(3, "Data Engineer")];
  let broken = false;
  const get: Fetcher = async (url) => {
    if (broken) throw new Error("Job board returned 500");
    if (url.includes("pay_transparency")) return { pay_input_ranges: [] };
    return { jobs };
  };
  const db = openDb(join(dir, "test.db"));
  const server = createApp(db, get).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const send = (path: string, method: string, body: object = {}) =>
    fetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const read = async (path: string) => (await fetch(base + path)).json();

  try {
    assert.equal((await send("/companies", "POST", { url: "https://example.com" })).status, 400);
    const link = "boards.greenhouse.io/acme";
    assert.equal((await send("/companies", "POST", { url: link })).status, 201);
    assert.equal((await send("/companies", "POST", { url: link })).status, 400);
    await send("/filters", "PUT", { exclude: ["senior"], includeRemote: true });

    let { matches } = await read("/matches");
    assert.deepEqual(matches.map((m: any) => m.title).sort(), ["Data Engineer", "Software Engineer"]);
    const byTitle = (title: string) => matches.find((m: any) => m.title === title).id;

    assert.equal((await send(`/matches/${byTitle("Data Engineer")}/dismiss`, "POST")).status, 204);
    const saved = await (await send(`/matches/${byTitle("Software Engineer")}/save`, "POST")).json();
    assert.deepEqual([saved.company, saved.source, saved.stage], ["Acme", "Greenhouse", "saved"]);
    assert.equal((await read(`/jobs/${saved.id}`)).job.description, "Build & ship.");

    assert.deepEqual(await (await send("/check", "POST")).json(), { checked: 1, added: 0, failed: 0 });
    assert.equal((await read("/matches")).total, 0);

    // A failed check must not mark anything as removed.
    broken = true;
    assert.equal((await (await send("/check", "POST")).json()).failed, 1);
    assert.equal((await read("/jobs"))[0].postingRemoved, 0);

    broken = false;
    jobs = [greenhouseJob(3, "Data Engineer")];
    await send("/check", "POST");
    assert.equal((await read("/jobs"))[0].postingRemoved, 1);

    // Removing and re-adding the company keeps the dismissal.
    const [company] = await read("/companies");
    await send(`/companies/${company.id}`, "DELETE");
    await send("/companies", "POST", { url: link });
    assert.equal((await read("/matches")).total, 0);
  } finally {
    server.closeAllConnections();
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Workday: reads listed jobs' pages and only marks gone what a page confirms", async () => {
  assert.ok(!robotsAllows("User-agent: *\nDisallow: /Careers/", "/Careers/job/"));
  assert.ok(robotsAllows("User-agent: *\nDisallow: /\nAllow: /Careers/", "/Careers/job/"));
  assert.ok(robotsAllows("User-agent: other\nDisallow: /", "/Careers/job/"));

  const site = "https://acme.wd5.myworkdayjobs.com/Careers";
  const url = (id: number, title = "Software-Engineer") => `${site}/job/US-NY-New-York/${title}_JR${id}`;
  const page = `<html><script type="application/ld+json">${JSON.stringify({
    "@type": "JobPosting",
    title: "Software Engineer",
    datePosted: "2026-12-22",
    description: "Build things",
    jobLocationType: "TELECOMMUTE",
    jobLocation: { address: { addressLocality: "US, NY, New York" } },
  })}</script></html>`;
  // A full list of 100 means there may be more jobs than it shows.
  let urls = [url(1), url(2, "Senior-Engineer"), ...Array.from({ length: 98 }, (_, i) => url(100 + i, "Chef"))];
  const closed = new Set<string>();
  const read: string[] = [];
  const get: Fetcher = async (u) => {
    if (u.endsWith("/robots.txt")) return "User-agent: *\nAllow: /Careers/";
    if (u.endsWith("/siteMap.xml")) return `<urlset>${urls.map((l) => `<url><loc>${l}</loc></url>`).join("")}</urlset>`;
    read.push(u);
    return closed.has(u) ? "<html></html>" : page;
  };

  const dir = mkdtempSync(join(tmpdir(), "jobtrack-"));
  const db = openDb(join(dir, "test.db"));
  try {
    saveFilters(db, { ...NO_FILTERS, include: ["engineer"], exclude: ["senior"] });
    const added = await addCompany(db, "", { jobSystem: "workday", boardName: "acme.wd5/Careers", region: "" }, get);
    assert.equal(typeof added === "object" && added.company, "Acme");
    assert.deepEqual(read, [url(1)]); // titles that don't match aren't fetched

    const [match] = listMatches(db).matches;
    assert.deepEqual([match.title, match.workplace, match.location], ["Software Engineer", "flexible", "US, NY, New York"]);
    const job = saveMatch(db, match.id)!;

    urls = urls.slice(1).concat(url(500, "Chef"));
    await check(db, get);
    assert.equal(getJob(db, job.id)!.postingRemoved, 0); // off the list, but its page still shows it

    // A reply that isn't a page must not count as the job closing.
    await check(db, async (u) => (u.includes("_JR1") && u.includes("/job/") ? { widget: true } : get(u)));
    assert.equal(getJob(db, job.id)!.postingRemoved, 0);

    closed.add(url(1));
    await check(db, get);
    assert.equal(getJob(db, job.id)!.postingRemoved, 1);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
