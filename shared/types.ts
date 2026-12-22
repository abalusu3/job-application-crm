export const STAGES = ["saved", "applied", "screening", "interviewing", "offer", "closed"] as const;
export type Stage = (typeof STAGES)[number];

export const CLOSE_REASONS = ["rejected", "ghosted", "withdrew", "accepted"] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

export interface NewJob {
  company: string;
  role: string;
  location?: string;
  salary?: string;
  source?: string;
  link?: string;
  description?: string;
  deadline?: string;
}

export interface Status {
  stage: Stage;
  appliedOn: string; // YYYY-MM-DD, or "" if not applied
  closeReason: CloseReason | "";
  nextStep: string;
  nextStepDate: string; // YYYY-MM-DD or ""
  nextStepTime: string; // HH:MM or ""
}

export interface Job extends Required<NewJob>, Status {
  id: number;
  createdAt: string;
  lastActivity: string;
  contactCount: number;
  postingRemoved: number; // 1 if the imported posting left the company's board
}

export type JobUpdate = Partial<NewJob & Status>;

export interface ActivityEvent {
  id: number;
  type: string; // "saved", "note" or "stage:<stage>"
  happenedAt: string;
  notes: string;
}

export interface Contact {
  id: number;
  name: string;
  relationship: string;
}

export interface JobDetail {
  job: Job;
  events: ActivityEvent[];
  contacts: Contact[];
}

export const JOB_SYSTEMS = ["greenhouse", "lever", "ashby", "workday"] as const;
export type JobSystem = (typeof JOB_SYSTEMS)[number];

export interface Company {
  id: number;
  company: string;
  jobSystem: JobSystem;
  boardName: string;
  region: "" | "eu";
  lastChecked: string;
  lastError: string;
}

export interface Filters {
  include: string[]; // title must contain one of these (empty: any title)
  exclude: string[];
  locations: string[]; // empty: anywhere
  includeRemote: boolean; // remote jobs pass the location filter
  minSalary: number; // annual USD, 0 for none
}

export interface Match {
  id: number;
  company: string;
  title: string;
  location: string;
  workplace: string;
  salary: string;
  link: string;
  postedAt: string;
}

export interface Matches {
  total: number; // all matches, even if only some are listed
  matches: Match[];
}

export interface CheckResult {
  checked: number;
  added: number;
  failed: number;
}
