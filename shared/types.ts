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

export interface Job extends Required<NewJob> {
  id: number;
  stage: Stage;
  createdAt: string;
}
