import type { NewJob } from "../shared/types.ts";

const INPUTS = [
  ["company", "Company", "text"],
  ["role", "Role", "text"],
  ["location", "Location", "text"],
  ["salary", "Salary range", "text"],
  ["source", "Source", "text"],
  ["link", "Posting link", "url"],
  ["deadline", "Deadline", "date"],
] as const;

export function JobFields({ job }: { job?: NewJob }) {
  return (
    <>
      {INPUTS.map(([name, label, type]) => (
        <label key={name}>
          {label}
          <input name={name} type={type} defaultValue={job?.[name]} required={name === "company" || name === "role"} />
        </label>
      ))}
      <label className="wide">
        Job description
        <textarea name="description" rows={5} defaultValue={job?.description} />
      </label>
    </>
  );
}
