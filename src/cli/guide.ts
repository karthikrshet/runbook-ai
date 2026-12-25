import type { Report, Session } from "../engine/session";
import { safe, type Paint } from "./paint";
import type { Terminal } from "./ask";

/** Walks through a runbook with a person, without any model. The same gate, the same log, the same report. */
export async function guide(session: Session, t: Terminal): Promise<Report> {
  const { say, paint } = t;
  const steps = session.book.steps;
  let what = "";
  for (const [i, step] of steps.entries()) {
    say(`\n${paint(`${i + 1} of ${steps.length}  ${safe(step.title)}`, "bold", "cyan")}`);
    if (step.text) say(step.text.split("\n").map((l) => `  ${safe(l)}`).join("\n"));
    for (const block of step.checks) {
      say(`\n    ${safe(block.code).replaceAll("\n", "\n    ")}`);
      const answer = (await t.read(`  ${paint("[Enter]", "bold")} runs it, ${paint("[s]", "bold")}kips it, ${paint("[q]", "bold")}uits: `))?.trim().toLowerCase();
      if (answer === undefined || answer === "q") return end();
      if (answer === "s") continue;
      const r = await session.look(block.code, step.title);
      say(output(r.text, r.ok, paint));
      if (r.ok) say(`  ${paint(`${r.id}, exit code ${session.looks.at(-1)!.code ?? "none"}`, "dim")}`);
    }
    if (!step.fix) continue;
    say(`\n    ${safe(step.fix.code).replaceAll("\n", "\n    ")}`);
    const wanted = (await t.read(`  Is this the right fix? ${paint("[y]", "bold")}es, ${paint("[n]", "bold")}o and go on, ${paint("[q]", "bold")}uit: `))?.trim().toLowerCase();
    if (wanted === undefined || wanted === "q") return end();
    if (!/^y(es)?$/.test(wanted)) continue;
    // The person chooses the lines that speak for it. They go into the report.
    const lines = session.looks.flatMap((l) => l.output.split("\n").filter((x) => x.trim().length > 2).slice(-25).map((x) => ({ look: l.id, quote: x.trim() })));
    if (!lines.length) {
      say("  Look at something first. A fix needs a reason.");
      continue;
    }
    say("");
    lines.forEach((l, n) => say(`  ${paint(String(n + 1).padStart(3), "bold")} ${paint(l.look, "dim")} ${safe(l.quote).slice(0, 140)}`));
    const chosen = (await t.read("  Which lines show it? Write their numbers: "))?.split(/[^\d]+/).filter(Boolean).map((n) => lines[Number(n) - 1]).filter((l) => l !== undefined) ?? [];
    what = (await t.read("  In one sentence, what is wrong? "))?.trim() || step.title;
    const r = await session.change({ step: step.id, why: what, because: chosen.slice(0, 10) });
    say(output(r.text, r.ok, paint));
  }
  return end();

  async function end(): Promise<Report> {
    const done = session.plans.filter((p) => p.state === "done");
    const summary = (await t.read("\nWhat was it, for the report? "))?.trim() || what || (done.length ? `Done: ${done.map((p) => p.title).join(", ")}.` : "Nothing was changed.");
    return session.finish(summary, done.map((p) => ({ text: p.why, because: p.because })));
  }
}

export const output = (text: string, ok: boolean, paint: Paint): string => {
  const lines = safe(text).trimEnd().split("\n");
  const shown = lines.length > 30 ? [...lines.slice(0, 15), `… ${lines.length - 30} more lines …`, ...lines.slice(-15)] : lines;
  return shown.map((l) => `  ${paint("│", ok ? "dim" : "red")} ${l.slice(0, 400)}`).join("\n");
};
