import type { Report } from "./session";
import type { Entry } from "./log";

const code = (text: unknown) => {
  const t = String(text ?? "").trim();
  const marks = "`".repeat(Math.max(0, ...[...t.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  return /\n/.test(t) ? `\n\n${"`".repeat(Math.max(3, marks.length))}sh\n${t}\n${"`".repeat(Math.max(3, marks.length))}\n` : t.startsWith("`") || t.endsWith("`") ? `${marks} ${t} ${marks}` : `${marks}${t}${marks}`;
};
/** Text from outside must not become a heading, a link or a picture. */
const plain = (text: unknown) => String(text ?? "").replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|!]/g, "\\$&").trim();

/** Writes the report as Markdown, for a ticket or a post-mortem. */
export function toMarkdown(title: string, report: Report): string {
  const of = (type: string) => report.entries.filter((e) => e.type === type);
  const time = (e: Entry) => e.at.slice(11, 19);
  const out = [`# ${plain(title)}`, "", plain(report.summary) || "There is no summary.", "", `${report.entries[0]?.at.slice(0, 16).replace("T", " ") ?? ""} to ${report.entries.at(-1)?.at.slice(11, 16) ?? ""} UTC`, ""];
  const proven = report.claims.filter((c) => c.proven);
  const open = report.claims.filter((c) => !c.proven);
  if (proven.length) out.push("## What is known", "", ...proven.flatMap((c) => [`- ${plain(c.text)}`, ...c.quotes.map((q) => `  - ${q.look}: ${code(q.quote.replace(/\s+/g, " "))}`)]), "");
  if (open.length) out.push("## Said, but not proven", "", ...open.map((c) => `- ${plain(c.text)}`), "");
  const changes = of("change");
  out.push("## What was changed", "");
  if (!changes.length) out.push("Nothing.", "");
  for (const e of changes) {
    const yes = report.entries.find((x) => x.type === "answer" && x.data.digest === e.data.digest && x.n < e.n);
    const proof = report.entries.find((x) => x.type === "proof" && x.n > e.n && x.data.plan === e.data.id);
    const undo = report.entries.find((x) => x.type === "undo" && x.n > e.n && x.data.plan === e.data.id);
    out.push(`- ${time(e)} ${code(e.data.command)}`, `  - Why: ${plain(e.data.why)}`, `  - Decided by: ${plain(yes?.data.by ?? "unknown")}`, `  - ${proof?.data.worked ? "The proof holds" : "The proof failed"}${undo ? `, and it was taken back with ${code(undo.data.command)}` : ""}`);
  }
  if (changes.length) out.push("");
  const refused = [...of("refused")];
  if (refused.length) out.push("## What was not allowed", "", ...refused.map((e) => `- ${time(e)} ${code(e.data.command)}: ${plain(e.data.why)}`), "");
  out.push("## Everything that was looked at", "", ...of("look").map((e) => `- ${time(e)} ${e.data.id}: ${code(e.data.command)}${e.data.why ? `, ${plain(e.data.why)}` : ""}`), "", `The log has ${report.entries.length} lines. The mark of the last one is \`${report.mark}\`.`, "");
  return out.join("\n");
}
