import { useState } from "react";
import { STAGES, type Job, type Stage } from "../shared/types.ts";
import { capitalize, daysSince, shortDate, today } from "./api.ts";

interface Props {
  jobs: Job[];
  onOpen: (id: number) => void;
  onMove: (id: number, stage: Stage) => void;
}

const DRAG_TYPE = "application/x-job-id";

function Card({ job, onOpen }: { job: Job; onOpen: (id: number) => void }) {
  const quiet = daysSince(job.lastActivity);
  return (
    <button
      className="card"
      draggable
      onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, String(job.id))}
      onClick={() => onOpen(job.id)}
    >
      <strong>{job.role}</strong>
      <span className="meta">{[job.company, job.location].filter(Boolean).join(" · ")}</span>
      {(job.salary || job.source) && <span className="meta">{[job.salary, job.source].filter(Boolean).join(" · ")}</span>}
      {job.appliedOn && (
        <span className="meta">
          applied {shortDate(job.appliedOn)}
          {job.stage !== "closed" && quiet > 0 && ` · ${quiet}d quiet`}
        </span>
      )}
      <span className="chips">
        {job.nextStep && job.stage !== "closed" && (
          <span className={`chip${job.nextStepDate && job.nextStepDate <= today() ? " due" : ""}`}>
            {[job.nextStep, job.nextStepDate && shortDate(job.nextStepDate), job.nextStepTime].filter(Boolean).join(" · ")}
          </span>
        )}
        {job.deadline && job.stage === "saved" && <span className="chip">closes {shortDate(job.deadline)}</span>}
        {job.closeReason && <span className="chip">{job.closeReason}</span>}
        {job.postingRemoved === 1 && <span className="chip">posting removed</span>}
        {job.contactCount > 0 && (
          <span className="chip">
            {job.contactCount} {job.contactCount === 1 ? "contact" : "contacts"}
          </span>
        )}
      </span>
    </button>
  );
}

export function Board({ jobs, onOpen, onMove }: Props) {
  const [over, setOver] = useState<Stage>();
  const [showClosed, setShowClosed] = useState(false);

  return (
    <div className="board">
      {STAGES.map((stage) => {
        const cards = jobs.filter((j) => j.stage === stage);
        const collapsed = stage === "closed" && !showClosed;
        return (
          <section
            key={stage}
            aria-label={capitalize(stage)}
            className={`column${over === stage ? " over" : ""}`}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
              e.preventDefault();
              setOver(stage);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(undefined);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setOver(undefined);
              const id = Number(e.dataTransfer.getData(DRAG_TYPE));
              if (jobs.some((j) => j.id === id && j.stage !== stage)) onMove(id, stage);
            }}
          >
            <header>
              <h2>{capitalize(stage)}</h2>
              <span className="meta">{cards.length}</span>
              {stage === "closed" && (
                <button aria-expanded={showClosed} onClick={() => setShowClosed(!showClosed)}>
                  {showClosed ? "Hide" : "Show"}
                </button>
              )}
            </header>
            {!collapsed && cards.map((job) => <Card key={job.id} job={job} onOpen={onOpen} />)}
            {!collapsed && cards.length === 0 && <p className="empty">Drag a card here</p>}
          </section>
        );
      })}
    </div>
  );
}
