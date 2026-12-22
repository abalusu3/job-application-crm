import { useEffect, useState } from "react";
import type { CheckResult, Company, Job, Match, Matches, Stage } from "../shared/types.ts";
import { api, confirmUnapply, daysSince, today } from "./api.ts";
import { Board } from "./Board.tsx";
import { Companies } from "./Companies.tsx";
import { NewMatches } from "./Matches.tsx";
import { Resume } from "./Resume.tsx";
import { Detail } from "./Detail.tsx";
import { NewJobDialog } from "./NewJob.tsx";

const VIEWS = { board: "Board", matches: "New matches", companies: "Companies", resume: "Resume" } as const;

export function App() {
  const [view, setView] = useState<keyof typeof VIEWS>("board");
  const [matches, setMatches] = useState<Matches>({ total: 0, matches: [] });
  const [watched, setWatched] = useState(0);
  const [checking, setChecking] = useState(false);
  const [checkStatus, setCheckStatus] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");

  const load = () =>
    api<Job[]>("/jobs")
      .then((next) => {
        setJobs(next);
        setError("");
      })
      .catch((e: Error) => setError(e.message));

  const loadMatches = () =>
    Promise.all([api<Matches>("/matches"), api<Company[]>("/companies")])
      .then(([next, companies]) => {
        setMatches(next);
        setWatched(companies.length);
      })
      .catch((e: Error) => setError(e.message));

  // Reload when switching views, to pick up automatic checks.
  useEffect(() => {
    load();
    loadMatches();
  }, [view]);

  async function checkNow() {
    setChecking(true);
    setCheckStatus("");
    try {
      const r = await api<CheckResult>("/check", "POST", {});
      setCheckStatus(
        `${r.added} new postings` + (r.failed ? `, ${r.failed} of ${r.checked} companies failed (see Companies)` : ""),
      );
      await Promise.all([loadMatches(), load()]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  }

  async function decide(match: Match, action: "save" | "dismiss") {
    try {
      await api(`/matches/${match.id}/${action}`, "POST", {});
    } catch (e) {
      setError((e as Error).message);
    }
    await Promise.all([loadMatches(), load()]);
  }

  async function move(id: number, stage: Stage) {
    const appliedOn = jobs.find((j) => j.id === id)?.appliedOn;
    if (stage === "saved" && appliedOn && !confirmUnapply(appliedOn)) return;
    try {
      await api(`/jobs/${id}`, "PATCH", { stage });
      await load();
      if (stage === "closed") setOpenId(id); // so the reason can be picked
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const needle = query.trim().toLowerCase();
  const visible = jobs.filter((j) => `${j.role} ${j.company} ${j.location}`.toLowerCase().includes(needle));
  const applied = jobs.filter((j) => j.appliedOn);
  const stats = [
    [jobs.length, "jobs"],
    [jobs.filter((j) => j.stage !== "closed" && j.nextStepDate && j.nextStepDate <= today()).length, "due"],
    [applied.length, "applied"],
    [applied.filter((j) => daysSince(`${j.appliedOn}T00:00`) < 7).length, "in the last 7 days"],
    [jobs.filter((j) => j.stage === "interviewing").length, "interviewing"],
    [jobs.filter((j) => j.stage === "offer").length, "offers"],
  ] as const;

  return (
    <>
      <header className="top">
        <h1>
          jobtrack <span className="meta">/ applications</span>
        </h1>
        <nav>
          {Object.entries(VIEWS).map(([key, label]) => (
            <button key={key} aria-current={view === key ? "page" : undefined} onClick={() => setView(key as keyof typeof VIEWS)}>
              {label}
              {key === "matches" && matches.total > 0 && ` (${matches.total})`}
            </button>
          ))}
        </nav>
        {view === "board" && <input type="search" placeholder="Search role, company, city" aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)} />}
        <button className="primary" onClick={() => setAdding(true)}>
          + New job
        </button>
        <p className="stats">
          {stats.map(([count, label]) => (
            <span key={label}>
              <b>{count}</b> {label}
            </span>
          ))}
        </p>
      </header>

      {error && <p role="alert">{error}</p>}
      {view === "board" && <Board jobs={visible} onOpen={setOpenId} onMove={move} />}
      {view === "matches" && (
        <NewMatches
          data={matches}
          hasCompanies={watched > 0}
          checking={checking}
          status={checkStatus}
          onCheck={checkNow}
          onDecide={decide}
        />
      )}
      {view === "companies" && <Companies onChanged={loadMatches} />}
      {view === "resume" && <Resume />}

      {adding && (
        <NewJobDialog
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            load();
          }}
        />
      )}
      {openId !== undefined && <Detail key={openId} id={openId} onClose={() => setOpenId(undefined)} onChanged={load} />}
    </>
  );
}
