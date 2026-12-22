import { useEffect, useState, type FormEvent } from "react";
import type { Job } from "../shared/types.ts";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? "Can't reach the server");
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

const INPUTS = [
  ["company", "Company"],
  ["role", "Role"],
  ["location", "Location"],
  ["salary", "Salary range"],
  ["source", "Source"],
  ["link", "Posting link"],
] as const;

export function App() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const report = (e: unknown) => setError((e as Error).message);
  const load = () => api<Job[]>("/api/jobs").then(setJobs);

  useEffect(() => {
    load().catch(report);
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    try {
      await api("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      form.reset();
      setError("");
      await load();
    } catch (e) {
      report(e);
    } finally {
      setSaving(false);
    }
  }

  async function remove(job: Job) {
    if (!confirm(`Delete ${job.role} at ${job.company}?`)) return;
    try {
      await api(`/api/jobs/${job.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      report(e);
    }
  }

  return (
    <main>
      <h1>
        jobtrack <span>/ applications</span>
      </h1>

      <form onSubmit={save}>
        {INPUTS.map(([name, label]) => (
          <label key={name}>
            {label}
            <input name={name} required={name === "company" || name === "role"} />
          </label>
        ))}
        <label>
          Deadline
          <input name="deadline" type="date" />
        </label>
        <label className="wide">
          Job description
          <textarea name="description" rows={5} />
        </label>
        <button disabled={saving}>Save job</button>
        {error && <p role="alert">{error}</p>}
      </form>

      <p className="count">{jobs.length} saved</p>
      <ul>
        {jobs.map((job) => (
          <li key={job.id}>
            <div>
              <strong>{job.role}</strong>
              <div className="meta">
                {[job.company, job.location, job.salary, job.source, job.deadline && `closes ${job.deadline}`]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {job.link && (
                <a href={job.link} target="_blank" rel="noreferrer">
                  posting
                </a>
              )}
            </div>
            <button onClick={() => remove(job)}>Delete</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
