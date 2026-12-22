import express, { type ErrorRequestHandler, type Request, type Response } from "express";
import { CLOSE_REASONS, STAGES, type Job, type NewJob, type Status } from "../shared/types.ts";
import {
  addContact,
  addNote,
  createJob,
  deleteContact,
  deleteJob,
  deleteNote,
  getDetail,
  getJob,
  listJobs,
  updateJob,
  updateNote,
  type Db,
} from "./db.ts";

const FIELDS = ["company", "role", "location", "salary", "source", "link", "description", "deadline"] as const;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

type Body = Record<string, unknown>;
const bodyOf = (req: Request) => (req.body ?? {}) as Body;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function parseJob(input: Body): Required<NewJob> | string {
  const job = {} as Required<NewJob>;
  for (const field of FIELDS) {
    const value = input[field] ?? "";
    if (typeof value !== "string") return `${field} must be text`;
    job[field] = value.trim();
  }
  if (!job.company) return "Enter a company";
  if (!job.role) return "Enter a role";
  if (job.link && !/^https?:\/\//i.test(job.link)) return "Link must start with http:// or https://";
  if (job.deadline && !DATE.test(job.deadline)) return "Deadline must be a date";
  return job;
}

function parseStatus(input: Body, current: Job): Status | string {
  const stage = input.stage ?? current.stage;
  let appliedOn = input.appliedOn ?? current.appliedOn;
  let closeReason = input.closeReason ?? current.closeReason;
  if (!STAGES.includes(stage as Status["stage"])) return "Unknown stage";
  if (typeof appliedOn !== "string" || (appliedOn && !DATE.test(appliedOn))) return "Applied date must be a date";
  if (closeReason !== "" && !CLOSE_REASONS.includes(closeReason as never)) return "Unknown close reason";

  if (stage !== "closed") closeReason = "";
  if (stage === "saved") appliedOn = "";
  // Moving into an active stage for the first time counts as applying today (local date).
  else if (stage !== "closed" && !appliedOn) appliedOn = new Date().toLocaleDateString("en-CA");

  const nextStep = input.nextStep ?? current.nextStep;
  const nextStepDate = input.nextStepDate ?? current.nextStepDate;
  const nextStepTime = input.nextStepTime ?? current.nextStepTime;
  if (typeof nextStep !== "string") return "Next step must be text";
  if (typeof nextStepDate !== "string" || (nextStepDate && !DATE.test(nextStepDate))) return "Next step date must be a date";
  if (typeof nextStepTime !== "string" || (nextStepTime && !TIME.test(nextStepTime))) return "Next step time must be a time";
  if ((nextStepDate || nextStepTime) && !nextStep.trim()) return "Describe the next step";
  if (nextStepTime && !nextStepDate) return "Pick a date for the next step";

  return { stage, appliedOn, closeReason, nextStep: nextStep.trim(), nextStepDate, nextStepTime } as Status;
}

export function createApp(db: Db) {
  const app = express();

  // Only answer requests addressed to this machine (blocks DNS rebinding).
  app.use((req, res, next) => {
    if (LOCAL_HOSTS.has(req.hostname)) return next();
    res.status(403).json({ error: "Forbidden" });
  });
  app.use(express.json({ limit: "1mb" }));

  const fail = (res: Response, status: number, error: string) => void res.status(status).json({ error });
  const findJob = (req: Request, res: Response) => {
    const job = getJob(db, Number(req.params.id));
    if (!job) fail(res, 404, "Job not found");
    return job;
  };

  app.get("/api/jobs", (_req, res) => {
    res.json(listJobs(db));
  });

  app.post("/api/jobs", (req, res) => {
    const job = parseJob(bodyOf(req));
    if (typeof job === "string") return fail(res, 400, job);
    res.status(201).json(createJob(db, job));
  });

  app.get("/api/jobs/:id", (req, res) => {
    const detail = getDetail(db, Number(req.params.id));
    if (!detail) return fail(res, 404, "Job not found");
    res.json(detail);
  });

  app.patch("/api/jobs/:id", (req, res) => {
    const current = findJob(req, res);
    if (!current) return;
    const job = parseJob({ ...current, ...bodyOf(req) });
    if (typeof job === "string") return fail(res, 400, job);
    const status = parseStatus(bodyOf(req), current);
    if (typeof status === "string") return fail(res, 400, status);
    res.json(updateJob(db, current, job, status));
  });

  app.delete("/api/jobs/:id", (req, res) => {
    if (!deleteJob(db, Number(req.params.id))) return fail(res, 404, "Job not found");
    res.status(204).end();
  });

  app.post("/api/jobs/:id/notes", (req, res) => {
    const job = findJob(req, res);
    if (!job) return;
    const notes = text(bodyOf(req).notes);
    if (!notes) return fail(res, 400, "Enter a note");
    addNote(db, job.id, notes);
    res.status(204).end();
  });

  app.patch("/api/notes/:id", (req, res) => {
    const notes = text(bodyOf(req).notes);
    if (!notes) return fail(res, 400, "Enter a note");
    if (!updateNote(db, Number(req.params.id), notes)) return fail(res, 404, "Note not found");
    res.status(204).end();
  });

  app.delete("/api/notes/:id", (req, res) => {
    if (!deleteNote(db, Number(req.params.id))) return fail(res, 404, "Note not found");
    res.status(204).end();
  });

  app.post("/api/jobs/:id/contacts", (req, res) => {
    const job = findJob(req, res);
    if (!job) return;
    const name = text(bodyOf(req).name);
    if (!name) return fail(res, 400, "Enter a name");
    addContact(db, job, name, text(bodyOf(req).relationship));
    res.status(204).end();
  });

  app.delete("/api/contacts/:id", (req, res) => {
    if (!deleteContact(db, Number(req.params.id))) return fail(res, 404, "Contact not found");
    res.status(204).end();
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error(err);
    res.status(err.status ?? 500).json({ error: "Something went wrong" });
  };
  app.use(onError);

  return app;
}
