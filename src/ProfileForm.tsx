import { useState, type FormEvent } from "react";
import type { Profile } from "../shared/profile.ts";

const lines = (value: string) => value.split("\n");
const tidy = (values: string[]) => values.map((v) => v.trim()).filter(Boolean);

export function ProfileForm({ initial, onSave }: { initial: Profile; onSave: (p: Profile) => void }) {
  const [p, setP] = useState(initial);
  // Comma and line lists are edited as text, and split only on save.
  const [skills, setSkills] = useState(initial.skills.join(", "));

  const set = (patch: Partial<Profile>) => setP({ ...p, ...patch });
  const edit = <K extends "experience" | "education" | "projects">(key: K, i: number, patch: object) =>
    set({ [key]: p[key].map((item, n) => (n === i ? { ...item, ...patch } : item)) });
  const drop = (key: "experience" | "education" | "projects", i: number) =>
    set({ [key]: p[key].filter((_, n) => n !== i) });

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave({
      ...p,
      links: tidy(p.links),
      skills: tidy(skills.split(",")),
      experience: p.experience.map((r) => ({ ...r, bullets: tidy(r.bullets) })),
      projects: p.projects.map((r) => ({ ...r, bullets: tidy(r.bullets) })),
    });
  }

  const input = (label: string, value: string, onChange: (v: string) => void, required = false) => (
    <label>
      {label}
      <input value={value} required={required} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
  const area = (label: string, value: string, onChange: (v: string) => void, rows = 4) => (
    <label className="wide">
      {label}
      <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

  return (
    <form className="grid" onSubmit={submit}>
      {input("Name", p.name, (name) => set({ name }), true)}
      {input("Email", p.email, (email) => set({ email }))}
      {input("Phone", p.phone, (phone) => set({ phone }))}
      {input("Location", p.location, (location) => set({ location }))}
      {area("Links (one per line)", p.links.join("\n"), (v) => set({ links: lines(v) }), 2)}
      {area("Summary", p.summary, (summary) => set({ summary }), 3)}
      {area("Skills (separate with commas)", skills, setSkills, 3)}

      {p.experience.map((r, i) => (
        <fieldset key={i} className="wide grid">
          <legend>Experience</legend>
          {input("Employer", r.employer, (employer) => edit("experience", i, { employer }), true)}
          {input("Title", r.title, (title) => edit("experience", i, { title }), true)}
          {input("Start", r.start, (start) => edit("experience", i, { start }))}
          {input("End", r.end, (end) => edit("experience", i, { end }))}
          {area("What you did (one point per line)", r.bullets.join("\n"), (v) => edit("experience", i, { bullets: lines(v) }))}
          <button type="button" onClick={() => drop("experience", i)}>
            Remove
          </button>
        </fieldset>
      ))}
      {p.education.map((s, i) => (
        <fieldset key={i} className="wide grid">
          <legend>Education</legend>
          {input("School", s.school, (school) => edit("education", i, { school }), true)}
          {input("Degree", s.degree, (degree) => edit("education", i, { degree }))}
          {input("Dates", s.dates, (dates) => edit("education", i, { dates }))}
          {input("Details", s.details, (details) => edit("education", i, { details }))}
          <button type="button" onClick={() => drop("education", i)}>
            Remove
          </button>
        </fieldset>
      ))}
      {p.projects.map((r, i) => (
        <fieldset key={i} className="wide grid">
          <legend>Project</legend>
          {input("Name", r.name, (name) => edit("projects", i, { name }), true)}
          {area("Points (one per line)", r.bullets.join("\n"), (v) => edit("projects", i, { bullets: lines(v) }))}
          <button type="button" onClick={() => drop("projects", i)}>
            Remove
          </button>
        </fieldset>
      ))}

      <div className="wide row">
        <button type="button" onClick={() => set({ experience: [...p.experience, { id: "", employer: "", title: "", start: "", end: "", bullets: [] }] })}>
          Add experience
        </button>
        <button type="button" onClick={() => set({ education: [...p.education, { school: "", degree: "", dates: "", details: "" }] })}>
          Add education
        </button>
        <button type="button" onClick={() => set({ projects: [...p.projects, { name: "", bullets: [] }] })}>
          Add project
        </button>
      </div>
      <button className="primary">Save and confirm</button>
    </form>
  );
}
