import { z } from "zod";

const line = z.string().trim().max(300);
const bullets = z.array(z.string().trim().min(1).max(1000)).max(30);

export const profileSchema = z.object({
  name: line.min(1, "Enter your name"),
  email: line,
  phone: line,
  location: line,
  links: z.array(line.min(1)).max(10),
  summary: z.string().trim().max(2000),
  skills: z.array(line.min(1)).max(100),
  experience: z
    .array(z.object({ id: line, employer: line.min(1), title: line.min(1), start: line, end: line, bullets }))
    .max(30),
  education: z.array(z.object({ school: line.min(1), degree: line, dates: line, details: line })).max(10),
  projects: z.array(z.object({ name: line.min(1), bullets })).max(20),
});
export type Profile = z.infer<typeof profileSchema>;

export const EMPTY_PROFILE: Profile = {
  name: "",
  email: "",
  phone: "",
  location: "",
  links: [],
  summary: "",
  skills: [],
  experience: [],
  education: [],
  projects: [],
};

/** What Claude may change for one job. Employers, titles and dates always come from the profile. */
export const tailoredSchema = z.object({
  summary: z.string().trim().max(2000),
  skills: z.array(line.min(1)).max(100).describe("Most relevant first. Only skills already in the profile."),
  experience: z
    .array(
      z.object({
        id: z.string().describe("Experience id from the profile"),
        bullets: z
          .array(
            z.object({
              from: z.number().int().min(0).describe("Index of the profile bullet this rewords, starting at 0"),
              text: z.string().trim().min(1).max(1000),
            }),
          )
          .max(30),
      }),
    )
    .max(30)
    .describe("Roles left out keep their original bullets"),
});
export type Tailored = z.infer<typeof tailoredSchema>;

export type TailoringStatus = "queued" | "draft" | "approved";

export interface ProfileState {
  profile: Profile;
  confirmed: boolean;
  resumeName: string; // uploaded file, or ""
}

export interface TailoringRow {
  jobId: number;
  company: string;
  role: string;
  hasDescription: boolean;
  status: TailoringStatus | "";
}

export interface TailoringDetail {
  status: TailoringStatus;
  content: Tailored | null;
  flags: string[];
  request: string;
}
