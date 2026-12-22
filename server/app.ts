import express, { type ErrorRequestHandler } from "express";
import type { NewJob } from "../shared/types.ts";
import { createJob, deleteJob, listJobs, type Db } from "./db.ts";

const FIELDS = ["company", "role", "location", "salary", "source", "link", "description", "deadline"] as const;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

function parseJob(body: unknown): Required<NewJob> | string {
  const input = (body ?? {}) as Record<string, unknown>;
  const job = {} as Required<NewJob>;
  for (const field of FIELDS) {
    const value = input[field] ?? "";
    if (typeof value !== "string") return `${field} must be text`;
    job[field] = value.trim();
  }
  if (!job.company) return "Enter a company";
  if (!job.role) return "Enter a role";
  if (job.link && !/^https?:\/\//i.test(job.link)) return "Link must start with http:// or https://";
  return job;
}

export function createApp(db: Db) {
  const app = express();

  // Only answer requests addressed to this machine (blocks DNS rebinding).
  app.use((req, res, next) => {
    if (LOCAL_HOSTS.has(req.hostname)) return next();
    res.status(403).json({ error: "Forbidden" });
  });
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/jobs", (_req, res) => {
    res.json(listJobs(db));
  });

  app.post("/api/jobs", (req, res) => {
    const job = parseJob(req.body);
    if (typeof job === "string") return void res.status(400).json({ error: job });
    res.status(201).json(createJob(db, job));
  });

  app.delete("/api/jobs/:id", (req, res) => {
    if (!deleteJob(db, Number(req.params.id))) return void res.status(404).json({ error: "Job not found" });
    res.status(204).end();
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error(err);
    res.status(err.status ?? 500).json({ error: "Something went wrong" });
  };
  app.use(onError);

  return app;
}
