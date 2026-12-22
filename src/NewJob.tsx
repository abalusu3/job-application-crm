import { useState, type FormEvent } from "react";
import { api, fields } from "./api.ts";
import { JobFields } from "./JobFields.tsx";
import { Modal } from "./Modal.tsx";

export function NewJobDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await api("/jobs", "POST", fields(event.currentTarget));
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal label="New job" onClose={onClose}>
      <h2>New job</h2>
      <form className="grid" onSubmit={save}>
        <JobFields />
        <button className="primary" disabled={saving}>
          Save job
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
