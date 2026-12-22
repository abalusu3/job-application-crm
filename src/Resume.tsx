import { useEffect, useState, type FormEvent } from "react";
import type { Profile, ProfileState, TailoringRow } from "../shared/profile.ts";
import { api } from "./api.ts";
import { ProfileForm } from "./ProfileForm.tsx";
import { Review } from "./Review.tsx";

const STATUS = { "": "Not queued", queued: "Waiting for Claude", draft: "Ready to review", approved: "Approved" };

export function Resume() {
  const [state, setState] = useState<ProfileState>();
  const [rows, setRows] = useState<TailoringRow[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [reviewing, setReviewing] = useState<TailoringRow>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0); // remounts the profile form with fresh values

  const load = () =>
    Promise.all([api<ProfileState>("/profile"), api<TailoringRow[]>("/tailorings")]).then(([s, t]) => {
      setState(s);
      setRows(t);
    });

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      setError("");
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }
  const reload = () => run(async () => {}).then(() => setRevision((r) => r + 1));

  useEffect(() => {
    run(async () => {});
  }, []);

  async function upload(event: FormEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    await run(async () => {
      const res = await fetch(`/api/profile/resume?name=${encodeURIComponent(file.name)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/pdf" },
        body: file,
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Upload failed");
    });
  }

  const save = async (profile: Profile) => {
    if (rows.some((r) => r.status === "draft" || r.status === "approved")) {
      if (!confirm("Saving your profile discards existing drafts and queues those jobs again. Continue?")) return;
    }
    if (await run(() => api("/profile", "PUT", profile))) setRevision((r) => r + 1);
  };

  if (!state) return <div className="page">{error && <p role="alert">{error}</p>}</div>;
  const queued = rows.filter((r) => r.status === "queued").length;

  return (
    <div className="page">
      {error && <p role="alert">{error}</p>}

      <h2>Your resume</h2>
      <label>
        Upload a PDF
        <input type="file" accept="application/pdf" onChange={upload} />
      </label>
      {state.resumeName && <p className="meta">Uploaded: {state.resumeName}</p>}
      {!state.confirmed && (
        <p>
          Next, ask Claude: <b>“Set up my jobtrack profile from my resume.”</b> Then check it below and save. Claude needs the
          jobtrack MCP server connected (see the README).
        </p>
      )}

      <div className="row">
        <h2>Tailored resumes</h2>
        <button onClick={reload}>Refresh</button>
        <button
          className="primary"
          disabled={!state.confirmed || picked.length === 0}
          onClick={() => run(() => api("/tailorings", "POST", { jobIds: picked })).then((ok) => ok && setPicked([]))}
        >
          Queue selected
        </button>
      </div>
      {!state.confirmed && <p className="meta">Confirm your profile to queue jobs.</p>}
      {queued > 0 && (
        <p>
          {queued} waiting. Ask Claude: <b>“Tailor my queued jobs.”</b> Then press Refresh.
        </p>
      )}
      <ul className="plain">
        {rows.map((r) => (
          <li key={r.jobId}>
            <label className="check">
              <input
                type="checkbox"
                disabled={!r.hasDescription || r.status === "queued"}
                checked={picked.includes(r.jobId)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, r.jobId] : picked.filter((id) => id !== r.jobId))}
              />
              <span>
                {r.role} <span className="meta">{r.company}</span>
              </span>
            </label>
            <span className="actions">
              <span className="meta">{r.hasDescription ? STATUS[r.status] : "No job description"}</span>
              {(r.status === "draft" || r.status === "approved") && <button onClick={() => setReviewing(r)}>Review</button>}
            </span>
          </li>
        ))}
      </ul>

      <h2>Profile {state.confirmed ? "(confirmed)" : "(not confirmed)"}</h2>
      <p className="meta">Tailored resumes only use what's here.</p>
      {state.confirmed && (
        <button onClick={() => run(() => api("/profile/unlock", "POST", {}))}>Let Claude rebuild it</button>
      )}
      <ProfileForm key={revision} initial={state.profile} onSave={save} />

      {reviewing && (
        <Review
          row={reviewing}
          profile={state.profile}
          onClose={() => setReviewing(undefined)}
          onChanged={() => run(async () => {})}
        />
      )}
    </div>
  );
}
