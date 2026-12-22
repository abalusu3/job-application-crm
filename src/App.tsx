import { useEffect, useState } from "react";
import type { Job, Stage } from "../shared/types.ts";
import { api, confirmUnapply, daysSince, today } from "./api.ts";
import { Board } from "./Board.tsx";
import { Detail } from "./Detail.tsx";
import { NewJobDialog } from "./NewJob.tsx";

export function App() {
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

  useEffect(() => {
    load();
  }, []);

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
        <input type="search" placeholder="Search role, company, city" aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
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
      <Board jobs={visible} onOpen={setOpenId} onMove={move} />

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
