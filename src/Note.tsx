import { useState, type FormEvent } from "react";
import type { ActivityEvent } from "../shared/types.ts";
import { fields, shortDate } from "./api.ts";

interface Props {
  note: ActivityEvent;
  onSave: (notes: string) => Promise<boolean>;
  onDelete: () => void;
}

export function Note({ note, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSave(String(fields(event.currentTarget).notes))) setEditing(false);
  }

  if (editing)
    return (
      <li>
        <form className="row grow" onSubmit={save}>
          <textarea name="notes" rows={3} defaultValue={note.notes} aria-label="Edit note" required autoFocus />
          <button>Save note</button>
          <button type="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      </li>
    );

  return (
    <li>
      <span className="note">{note.notes}</span>
      <span className="actions">
        <span className="meta">{shortDate(note.happenedAt)}</span>
        <button onClick={() => setEditing(true)}>Edit</button>
        <button onClick={() => confirm("Delete this note?") && onDelete()}>Delete</button>
      </span>
    </li>
  );
}
