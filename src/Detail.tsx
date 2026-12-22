import { useEffect, useRef, useState, type FormEvent } from "react";
import { CLOSE_REASONS, STAGES, type ActivityEvent, type JobDetail, type Stage } from "../shared/types.ts";
import { api, capitalize, confirmUnapply, fields, shortDate } from "./api.ts";
import { Note } from "./Note.tsx";
import { JobFields } from "./JobFields.tsx";
import { Modal } from "./Modal.tsx";

const describe = (e: ActivityEvent) => (e.type === "saved" ? "Saved" : `Moved to ${capitalize(e.type.slice(6))}`);

export function Detail({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<JobDetail>();
  const [stage, setStage] = useState<Stage>("saved");
  const [revision, setRevision] = useState(0); // bumping it resets the form to the saved values
  const [error, setError] = useState("");
  const dirty = useRef(false);

  const load = async () => {
    const next = await api<JobDetail>(`/jobs/${id}`);
    setDetail(next);
    return next;
  };
  const report = (e: unknown) => setError((e as Error).message);

  useEffect(() => {
    load()
      .then((d) => setStage(d.job.stage))
      .catch(report);
  }, [id]);

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      setError("");
      await load();
      onChanged();
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = fields(event.currentTarget);
    const appliedOn = detail?.job.appliedOn;
    if (values.stage === "saved" && appliedOn && !confirmUnapply(appliedOn)) return;
    if (await run(() => api(`/jobs/${id}`, "PATCH", values))) {
      dirty.current = false;
      setRevision((r) => r + 1);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>, path: string) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await run(() => api(`/jobs/${id}/${path}`, "POST", fields(form)))) form.reset();
  }

  async function remove() {
    if (!confirm("Delete this job and its history?")) return;
    try {
      await api(`/jobs/${id}`, "DELETE");
      onChanged();
      onClose();
    } catch (e) {
      report(e);
    }
  }

  const close = () => {
    if (!dirty.current || confirm("Discard unsaved changes?")) onClose();
  };

  return (
    <Modal label="Job details" onClose={close}>
      {error && <p role="alert">{error}</p>}
      {detail && (
        <>
          <h2>{detail.job.role}</h2>
          <p className="meta">{detail.job.company}</p>
          {detail.job.link && (
            <a href={detail.job.link} target="_blank" rel="noreferrer">
              Open posting
            </a>
          )}

          <form key={revision} className="grid" onSubmit={save} onChange={() => (dirty.current = true)}>
            <label>
              Stage
              <select name="stage" value={stage} onChange={(e) => setStage(e.target.value as Stage)}>
                {STAGES.map((s) => (
                  <option key={s} value={s}>
                    {capitalize(s)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Applied on
              <input name="appliedOn" type="date" defaultValue={detail.job.appliedOn} />
            </label>
            {stage === "closed" && (
              <label>
                Why it closed
                <select name="closeReason" defaultValue={detail.job.closeReason}>
                  <option value="">Not set</option>
                  {CLOSE_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {capitalize(r)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="wide">
              Next step
              <input name="nextStep" defaultValue={detail.job.nextStep} placeholder="Technical interview" />
            </label>
            <label>
              Next step date
              <input name="nextStepDate" type="date" defaultValue={detail.job.nextStepDate} />
            </label>
            <label>
              Time
              <input name="nextStepTime" type="time" defaultValue={detail.job.nextStepTime} />
            </label>
            <JobFields job={detail.job} />
            <button className="primary">Save changes</button>
          </form>

          <h3>Contacts</h3>
          <ul className="plain">
            {detail.contacts.map((c) => (
              <li key={c.id}>
                <span>
                  {c.name} <span className="meta">{c.relationship}</span>
                </span>
                <button onClick={() => run(() => api(`/contacts/${c.id}`, "DELETE"))}>Remove</button>
              </li>
            ))}
          </ul>
          <form className="row" onSubmit={(e) => add(e, "contacts")}>
            <input name="name" placeholder="Name" aria-label="Contact name" required />
            <input name="relationship" placeholder="Referral, recruiter…" aria-label="Relationship" />
            <button>Add contact</button>
          </form>

          <h3>Timeline and notes</h3>
          <form className="row" onSubmit={(e) => add(e, "notes")}>
            <textarea name="notes" rows={2} placeholder="Interview questions, next steps…" aria-label="Note" required />
            <button>Add note</button>
          </form>
          <ul className="plain">
            {detail.events.map((e) =>
              e.type === "note" ? (
                <Note
                  key={e.id}
                  note={e}
                  onSave={(notes) => run(() => api(`/notes/${e.id}`, "PATCH", { notes }))}
                  onDelete={() => run(() => api(`/notes/${e.id}`, "DELETE"))}
                />
              ) : (
                <li key={e.id}>
                  <span className="note">{describe(e)}</span>
                  <span className="meta">{shortDate(e.happenedAt)}</span>
                </li>
              ),
            )}
          </ul>

          <button className="danger" onClick={remove}>
            Delete job
          </button>
        </>
      )}
    </Modal>
  );
}
