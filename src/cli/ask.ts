import type { Answer, Question } from "../engine/session";
import { command, explain, safe, type Paint } from "./paint";

export interface Terminal {
  say: (text: string) => void;
  /** Reads one line from the person. Null if nobody is there. */
  read: (question: string) => Promise<string | null>;
  paint: Paint;
}

/** Shows a question in the terminal, and waits for a human. Everything that is not a clear yes is a no. */
export function asker(t: Terminal, by: string): (q: Question) => Promise<Answer> {
  const { say, paint } = t;
  const no = (text: string | null): Answer => ({ yes: false, ...(text && !/^(n|no)?$/i.test(text.trim()) ? { why: text.trim().slice(0, 300) } : {}) });
  return async (q) => {
    say("");
    if (q.kind === "look") {
      say(paint(" The model wants to look at something. RunbookAI is not sure about it. ", "bold", "yellow"));
      say(`\n    ${command(q.command, q.verdict, paint)}\n`);
      for (const line of explain(q.command, q.verdict, paint)) say(`  ${line}`);
      if (q.why) say(`  ${paint("It says:", "dim")} ${safe(q.why)}`);
      const answer = await t.read(`\n  Run it once? ${paint("[y]", "bold")}es, or ${paint("[n]", "bold")}o and why: `);
      return /^y(es)?$/i.test(answer?.trim() ?? "") ? { yes: true, by } : no(answer);
    }
    const { plan } = q;
    say(paint(` Change something? ${safe(plan.title)} `, "bold", "yellow"));
    say(`\n    ${command(plan.command, q.verdict, paint)}\n`);
    for (const line of explain(plan.command, q.verdict, paint)) say(`  ${line}`);
    if (!plan.step) say(`  ${paint("●", "red")} This is not in the runbook. The model made it up.`);
    say(`\n  ${paint("Why", "bold")}        ${safe(plan.why)}`);
    for (const b of plan.because) say(`             ${paint(`${b.look}:`, "dim")} ${safe(b.quote.replace(/\s+/g, " ").slice(0, 160))}`);
    say(`  ${paint("Way back", "bold")}   ${plan.undo === null ? paint(`none. ${safe(plan.final ?? "")}`, "red") : safe(plan.undo).replaceAll("\n", "\n             ")}`);
    say(`  ${paint("Proof", "bold")}      ${safe(plan.prove).replaceAll("\n", "\n             ")}`);
    for (const [v, what] of [[q.undo, "way back"], [q.prove, "proof"]] as const) if (v && (v.level === "unclear" || v.level === "secret")) say(`  ${paint("●", "yellow")} About the ${what}: ${v.marks.filter((m) => m.level === v.level).map((m) => safe(m.says)).join(" ")}`);
    for (const line of q.orders) say(`  ${paint("●", "red")} Careful. This line tries to give orders to the model:\n             ${safe(line)}`);
    // The runbook knows its way back. If the model made the change up, the rules of RunbookAI count.
    const hard = plan.undo === null || (!plan.step && q.verdict.marks.some((m) => m.level === "change" && m.back === "no"));
    if (hard) {
      const answer = await t.read(`\n  This cannot be taken back completely. Write ${paint("agree", "bold")} to do it, or no and why: `);
      return answer?.trim().toLowerCase() === "agree" ? { yes: true, by, undoIfItFails: plan.undo !== null } : no(answer);
    }
    const answer = await t.read(`\n  ${paint("[y]", "bold")}es, and take it back if the proof fails. ${paint("[k]", "bold")}eep it even then. Or ${paint("[n]", "bold")}o and why: `);
    const text = answer?.trim().toLowerCase() ?? "";
    return /^y(es)?$/.test(text) ? { yes: true, by, undoIfItFails: true } : /^k(eep)?$/.test(text) ? { yes: true, by, undoIfItFails: false } : no(answer);
  };
}
