import { useEffect, useState, type FormEvent } from "react";
import type { Company, Filters } from "../shared/types.ts";
import { api, fields, shortDate } from "./api.ts";

const words = (value: FormDataEntryValue) =>
  String(value)
    .split(",")
    .map((w) => w.trim())
    .filter(Boolean);

export function Companies({ onChanged }: { onChanged: () => void }) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [filters, setFilters] = useState<Filters>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const load = () => api<Company[]>("/companies").then(setCompanies);
  const report = (e: unknown) => setError((e as Error).message);

  useEffect(() => {
    load().catch(report);
    api<Filters>("/filters").then(setFilters).catch(report);
  }, []);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    try {
      await api("/companies", "POST", fields(form));
      form.reset();
      setError("");
      await load();
      onChanged();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: Company) {
    if (!confirm(`Stop watching ${c.company}? Jobs you saved stay on the board.`)) return;
    try {
      await api(`/companies/${c.id}`, "DELETE");
      await load();
      onChanged();
    } catch (e) {
      report(e);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await api("/filters", "PUT", {
        include: words(data.get("include")!),
        exclude: words(data.get("exclude")!),
        locations: words(data.get("locations")!),
        includeRemote: data.has("includeRemote"),
        minSalary: Number(data.get("minSalary") || 0),
      });
      setError("");
      setSaved(true);
      onChanged();
    } catch (e) {
      report(e);
    }
  }

  return (
    <div className="page">
      {error && <p role="alert">{error}</p>}

      <h2>Companies you watch</h2>
      <form className="row" onSubmit={add}>
        <input name="url" placeholder="Careers page link, e.g. jobs.lever.co/acme" aria-label="Careers page link" required />
        <input name="company" placeholder="Company name (optional)" aria-label="Company name" />
        <button className="primary" disabled={busy}>
          {busy ? "Checking…" : "Watch company"}
        </button>
      </form>
      <p className="meta">Works with Greenhouse, Lever, Ashby and Workday careers pages. Workday lists at most 100 jobs per site, with no
        salary. After changing filters, use Check now to read more Workday jobs.</p>
      <ul className="plain">
        {companies.map((c) => (
          <li key={c.id}>
            <span>
              {c.company}{" "}
              <span className="meta">
                {c.jobSystem} · {c.boardName}
                {c.lastChecked && ` · checked ${shortDate(c.lastChecked)}`}
              </span>
              {c.lastError && <span className="error"> {c.lastError}</span>}
            </span>
            <button onClick={() => remove(c)}>Remove</button>
          </li>
        ))}
      </ul>

      <h2>What to look for</h2>
      {filters && (
        <form className="grid" onSubmit={save} onChange={() => setSaved(false)}>
          <label className="wide">
            Job title contains any of (separate with commas)
            <input name="include" defaultValue={filters.include.join(", ")} placeholder="software engineer, developer" />
          </label>
          <label className="wide">
            Skip titles containing
            <input name="exclude" defaultValue={filters.exclude.join(", ")} placeholder="senior, staff, manager" />
          </label>
          <label>
            Locations
            <input name="locations" defaultValue={filters.locations.join(", ")} placeholder="New York, Atlanta" />
          </label>
          <label>
            Minimum yearly salary (USD)
            <input name="minSalary" type="number" min="0" step="1000" defaultValue={filters.minSalary || ""} />
          </label>
          <label className="check wide">
            <input name="includeRemote" type="checkbox" defaultChecked={filters.includeRemote} />
            Include remote jobs
          </label>
          <button className="primary">Save filters</button>
          {saved && <span className="meta">Saved</span>}
        </form>
      )}
    </div>
  );
}
