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
