import type { Match, Matches } from "../shared/types.ts";
import { shortDate } from "./api.ts";

interface Props {
  data: Matches;
  hasCompanies: boolean;
  checking: boolean;
  status: string;
  onCheck: () => void;
  onDecide: (match: Match, action: "save" | "dismiss") => void;
}

export function NewMatches({ data, hasCompanies, checking, status, onCheck, onDecide }: Props) {
  return (
    <div className="page">
      <div className="row">
        <h2>
          {data.total} new {data.total === 1 ? "match" : "matches"}
        </h2>
        <span className="meta" role="status">
          {status}
        </span>
        <button className="primary" onClick={onCheck} disabled={checking || !hasCompanies}>
          {checking ? "Checking…" : "Check now"}
        </button>
      </div>
      {!hasCompanies && <p>Add a company under Companies to start seeing matches.</p>}
      {data.total > data.matches.length && (
        <p className="meta">Showing the newest {data.matches.length}. Tighten your filters to narrow the list.</p>
      )}
      <ul className="plain">
        {data.matches.map((m) => (
          <li key={m.id}>
            <span>
              <strong>{m.title}</strong>
              <br />
              <span className="meta">
                {[m.company, m.location, m.workplace, m.salary, m.postedAt && `posted ${shortDate(m.postedAt)}`]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span className="actions">
              {m.link && (
                <a href={m.link} target="_blank" rel="noreferrer">
                  View
                </a>
              )}
              <button onClick={() => onDecide(m, "save")}>Save</button>
              <button onClick={() => onDecide(m, "dismiss")}>Dismiss</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
