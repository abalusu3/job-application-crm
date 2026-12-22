import { useEffect, useState, type FormEvent } from "react";
import type { Profile, TailoringDetail, TailoringRow } from "../shared/profile.ts";
import { api, fields } from "./api.ts";
import { Modal } from "./Modal.tsx";

interface Props {
  row: TailoringRow;
  profile: Profile;
  onClose: () => void;
  onChanged: () => void;
}

export function Review({ row, profile, onClose, onChanged }: Props) {
  const [detail, setDetail] = useState<TailoringDetail>();
  const [error, setError] = useState("");
  const report = (e: unknown) => setError((e as Error).message);
  const path = `/tailorings/${row.jobId}`;

  useEffect(() => {
    api<TailoringDetail>(path).then(setDetail).catch(report);
  }, [path]);

  async function approve() {
    try {
      await api(`${path}/approve`, "POST", {});
      setDetail(await api<TailoringDetail>(path));
      onChanged();
    } catch (e) {
      report(e);
    }
  }

  async function redo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await api("/tailorings", "POST", { jobIds: [row.jobId], ...fields(event.currentTarget) });
      onChanged();
      onClose();
    } catch (e) {
      report(e);
    }
  }

  const content = detail?.content;
  return (
    <Modal label="Review tailored resume" onClose={onClose}>
      <h2>{row.role}</h2>
      <p className="meta">{row.company}</p>
      {error && <p role="alert">{error}</p>}
      {content && (
        <>
          {detail.flags.length > 0 && (
            <div role="alert">
              <b>Check these before approving</b>
              {detail.flags.map((f) => (
                <p key={f}>{f}</p>
              ))}
            </div>
          )}
          <h3>Summary</h3>
          <p>{content.summary || "None"}</p>
          {content.summary !== profile.summary && <p className="meta">Was: {profile.summary || "none"}</p>}
          <h3>Skills, most relevant first</h3>
          <p>{content.skills.join(", ")}</p>
          {profile.experience.map((role) => {
            const change = content.experience.find((c) => c.id === role.id);
            if (!change) return null;
            const kept = new Set(change.bullets.map((b) => b.from));
            const left = role.bullets.filter((_, i) => !kept.has(i));
            return (
              <section key={role.id}>
                <h3>
                  {role.title}, {role.employer}
                </h3>
                <ul>
                  {change.bullets.map((b, i) => (
                    <li key={i}>
                      {b.text}
                      {b.text !== role.bullets[b.from] && <div className="meta">Was: {role.bullets[b.from]}</div>}
                    </li>
                  ))}
                </ul>
                {left.length > 0 && <p className="meta">Left out: {left.join(" / ")}</p>}
              </section>
            );
          })}

          <div className="row">
            {detail.status === "draft" && (
              <button className="primary" onClick={approve}>
                Approve
              </button>
            )}
            <a href={`/api${path}/pdf`} target="_blank" rel="noreferrer">
              {detail.status === "approved" ? "Open PDF" : "Preview PDF"}
            </a>
          </div>
          <form className="row" onSubmit={redo}>
            <input name="request" placeholder="What should Claude change?" aria-label="What should Claude change?" required />
            <button>Ask for another draft</button>
          </form>
        </>
      )}
    </Modal>
  );
}
