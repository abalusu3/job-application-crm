import PDFDocument from "pdfkit";
import type { Profile, Tailored } from "../shared/profile.ts";

// The built-in PDF fonts cover Western European text only.
const clean = (text: string) =>
  text.normalize("NFC").replace(/[^\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\n]/g, "?");

export function resumePdf(profile: Profile, tailored: Tailored): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 54, info: { Title: clean(`${profile.name} resume`) } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const text = (value: string, size = 10, bold = false) =>
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).text(clean(value));
  const heading = (value: string) => {
    doc.moveDown(0.8);
    text(value.toUpperCase(), 11, true);
    doc.moveDown(0.3);
  };
  const list = (items: string[]) => {
    if (items.length) doc.font("Helvetica").fontSize(10).list(items.map(clean), { bulletRadius: 1.5, textIndent: 10 });
  };

  text(profile.name, 18, true);
  text([profile.email, profile.phone, profile.location, ...profile.links].filter(Boolean).join("  |  "), 9);

  if (tailored.summary) {
    heading("Summary");
    text(tailored.summary);
  }
  // Chosen skills first, then the rest, so nothing is silently dropped.
  const chosen = new Set(tailored.skills.map((s) => s.toLowerCase()));
  const skills = [...tailored.skills, ...profile.skills.filter((s) => !chosen.has(s.toLowerCase()))];
  if (skills.length) {
    heading("Skills");
    text(skills.join(", "));
  }
  if (profile.experience.length) heading("Experience");
  for (const role of profile.experience) {
    text(`${role.title}, ${role.employer}`, 10, true);
    text([role.start, role.end].filter(Boolean).join(" - "), 9);
    const change = tailored.experience.find((c) => c.id === role.id);
    list(change ? change.bullets.map((b) => b.text) : role.bullets);
    doc.moveDown(0.5);
  }
  if (profile.projects.length) heading("Projects");
  for (const project of profile.projects) {
    text(project.name, 10, true);
    list(project.bullets);
  }
  if (profile.education.length) heading("Education");
  for (const school of profile.education) {
    text(school.school, 10, true);
    text([school.degree, school.dates, school.details].filter(Boolean).join("  |  "));
  }

  doc.end();
  return done;
}
