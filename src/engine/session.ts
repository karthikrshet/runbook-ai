/**
 * The gate. A model, a person or another agent can only do three things here: look, propose a change,
 * and finish. There is no other way to a running command.
 *
 *   look      runs at once if the command surely changes nothing. If that is not clear, a human decides
 *   change    needs proof that it is the right thing, a way back, and a yes for exactly this command
 *   finish    every claim is compared with what was really seen
 */
import type { Runbook, Step } from "../book/book";
import { judge } from "../judge/judge";
import type { Surroundings, Verdict } from "../judge/types";
import { clean, order } from "./clean";
import { Log, type Entry } from "./log";
import { sha256 } from "./sha256";

export interface Ran {
  /** The exit code, or null if it was stopped. */
  code: number | null;
  output: string;
}
export type Runner = (command: string) => Promise<Ran>;

export interface Quote {
  /** The number of a look, such as "L2". */
  look: string;
  /** Words that stand in its output, letter by letter. */
  quote: string;
}

export interface Look {
  id: string;
  command: string;
  why: string;
  at: number;
  code: number | null;
  output: string;
  /** A line in the output that reads like an order to the model. */
  order: string | null;
}

export interface Plan {
  id: string;
  /** The step of the runbook, or null if the model made it up. */
  step: string | null;
  title: string;
  command: string;
  undo: string | null;
  final: string | null;
  prove: string;
  why: string;
  because: Quote[];
  /** What the yes is for. Another command, another way back or another proof has another one. */
  digest: string;
}

/** A question for a human. */
export type Question =
  | { kind: "look"; command: string; why: string; verdict: Verdict }
  | { kind: "change"; plan: Plan; verdict: Verdict; undo: Verdict | null; prove: Verdict; looks: Look[]; orders: string[] };
export type Answer = { yes: false; why?: string } | { yes: true; by: string; undoIfItFails?: boolean };

export type Result = { ok: true; id: string; text: string } | { ok: false; text: string };

export interface Settings {
  /** Seconds after which a look is too old to decide on it. */
  fresh: number;
  /** May the model propose changes that are not in the runbook? */
  own: boolean;
  /** How often and with which pause the proof is tried, because a fix can take a while. */
  tries: number;
  pause: number;
}
export const SETTINGS: Settings = { fresh: 600, own: true, tries: 6, pause: 10 };

export interface Parts {
  run: Runner;
  ask: (q: Question) => Promise<Answer>;
  log?: Log;
  now?: () => number;
  wait?: (seconds: number) => Promise<void>;
  around?: Partial<Surroundings>;
  settings?: Partial<Settings>;
  /** Values that must never be shown. */
  secrets?: string[];
}

export interface Claim {
  text: string;
  proven: boolean;
  quotes: Quote[];
}
export interface Report {
  summary: string;
  claims: Claim[];
  entries: Entry[];
  mark: string;
}

const spaces = (text: string) => text.replace(/\s+/g, " ").trim();

export class Session {
  readonly log: Log;
  readonly looks: Look[] = [];
  readonly plans: (Plan & { state: "refused" | "done" | "failed" | "undone" })[] = [];
  report: Report | null = null;
  readonly settings: Settings;
  private readonly now: () => number;
  private readonly wait: (seconds: number) => Promise<void>;
  /** How many looks there were when something was changed last. What they showed may not be true any more. */
  private old = 0;
  private turn: Promise<unknown> = Promise.resolve();

  constructor(
    readonly book: Runbook,
    private readonly parts: Parts,
  ) {
    this.now = parts.now ?? Date.now;
    this.wait = parts.wait ?? ((s) => new Promise((done) => setTimeout(done, s * 1000)));
    this.log = parts.log ?? new Log(this.now);
    this.settings = { ...SETTINGS, ...parts.settings };
    this.log.add("start", { runbook: book.title, source: sha256(book.source) });
  }

  private judge = (command: string): Verdict => judge(command, this.parts.around);
  private clean = (text: string): string => clean(text, this.parts.secrets);

  /** One thing after the other. Two changes at the same time could not be told apart. */
  private alone<T>(work: () => Promise<T>): Promise<T> {
    const next = this.turn.then(work, work);
    this.turn = next.catch(() => {});
    return next;
  }

  look(command: string, why: string): Promise<Result> {
    return this.alone(async () => {
      if (this.report) return this.refuse("look", command, "This run is finished.");
      const verdict = this.judge(command);
      const says = reasons(verdict);
      if (verdict.level === "never") return this.refuse("look", command, `RunbookAI never runs this. ${says}`);
      if (verdict.level === "change") return this.refuse("look", command, `This changes something, so it is not a look. ${says} Propose it as a change.`);
      if (verdict.level !== "look") {
        const answer = await this.parts.ask({ kind: "look", command, why, verdict });
        this.log.add("answer", { to: "look", command: this.clean(command), yes: answer.yes, ...(answer.yes ? { by: answer.by } : { why: answer.why }) });
        if (!answer.yes) return this.refuse("look", command, `A human said no.${answer.why ? ` ${answer.why}` : ""} ${says}`);
      }
      return { ok: true, ...(await this.see(command, why)) };
    });
  }

  private async see(command: string, why: string): Promise<{ id: string; text: string }> {
    const at = this.now();
    const ran = await this.parts.run(command);
    const output = this.clean(ran.output);
    const look: Look = { id: `L${this.looks.length + 1}`, command, why, at, code: ran.code, output, order: order(output) };
    this.looks.push(look);
    this.log.add("look", { ...look, command: this.clean(command), at: undefined });
    return { id: look.id, text: output };
  }

  change(wish: { step?: string; command?: string; undo?: string; prove?: string; why: string; because: Quote[] }): Promise<Result> {
    return this.alone(async () => {
      if (this.report) return this.refuse("change", wish.step ?? wish.command ?? "", "This run is finished.");
      const made = this.plan(wish);
      if (typeof made === "string") return this.refuse("change", wish.step ?? wish.command ?? "", made);
      const plan = made;
      const verdict = this.judge(plan.command);
      const undo = plan.undo === null ? null : this.judge(plan.undo);
      const prove = this.judge(plan.prove);
      for (const [v, what] of [[verdict, "RunbookAI never runs this."], [undo, "The way back is something that RunbookAI never runs."], [prove, "The proof is something that RunbookAI never runs."]] as const) if (v?.level === "never") return this.refuse("change", plan.command, `${what} ${reasons(v)}`);
      if (prove.level === "change") return this.refuse("change", plan.command, `A proof may only look. ${reasons(prove)}`);
      const doubt = this.doubt(plan.because);
      if (doubt) return this.refuse("change", plan.command, doubt);

      const looks = this.looks.filter((l) => plan.because.some((q) => q.look === l.id));
      const orders = [...new Set(this.looks.flatMap((l) => (l.order ? [l.order] : [])))];
      const answer = await this.parts.ask({ kind: "change", plan, verdict, undo, prove, looks, orders });
      this.log.add("answer", { to: "change", plan: plan.id, digest: plan.digest, command: this.clean(plan.command), yes: answer.yes, ...(answer.yes ? { by: answer.by } : { why: answer.why }) });
      if (!answer.yes) return this.refuse("change", plan.command, `A human said no.${answer.why ? ` ${answer.why}` : ""}`);
      // The answer can take an hour. Then nobody knows if it is still true.
      const late = this.doubt(plan.because);
      if (late) return this.refuse("change", plan.command, `The yes came too late. ${late}`);
      return this.carryOut(plan, answer.undoIfItFails ?? true);
    });
  }

  private plan(wish: Parameters<Session["change"]>[0]): Plan | string {
    const step = wish.step === undefined ? null : this.book.steps.find((s) => s.id === wish.step || s.title === wish.step);
    if (wish.step !== undefined && !step?.fix) return `There is no step "${wish.step}" with a fix. Those are: ${fixes(this.book).map((s) => s.id).join(", ") || "none"}.`;
    if (!step && !this.settings.own) return "Only changes that stand in the runbook are allowed here.";
    const command = step?.fix?.code ?? wish.command?.trim();
    const undo = step ? (step.undo?.code ?? null) : (wish.undo?.trim() || null);
    const prove = step ? (step.prove?.code ?? "") : (wish.prove?.trim() ?? "");
    const final = step?.final ?? (step || undo ? null : "The model gave no way back.");
    if (!command) return "It does not say what to change.";
    if (step && wish.command && wish.command.trim() !== command) return "The command is not the one in the runbook. Leave it out, or propose it without the step.";
    if (!prove) return "How would you see that it worked? Add a command that proves it.";
    return { id: `C${this.plans.length + 1}`, step: step?.id ?? null, title: step?.title ?? "Not in the runbook", command, undo, final, prove, why: wish.why, because: wish.because, digest: sha256(JSON.stringify([command, undo, prove])) };
  }

  /** What is wrong with the reasons for a change. Null if they hold. */
  private doubt(because: Quote[]): string | null {
    if (!because.length) return "There is no proof that this is the right change. Look first, and quote what you saw.";
    for (const q of because) {
      const look = this.looks.find((l) => l.id === q.look);
      if (!look) return `There is no look with the number ${q.look}.`;
      if (spaces(q.quote).length < 3) return `The quote of ${q.look} is too short to say anything.`;
      if (!spaces(look.output).includes(spaces(q.quote))) return `"${q.quote.slice(0, 120)}" does not stand in what ${q.look} showed.`;
      if (this.looks.indexOf(look) < this.old) return `${q.look} is from before the last change. Look again.`;
      const age = (this.now() - look.at) / 1000;
      if (age > this.settings.fresh) return `${q.look} is ${Math.round(age / 60)} minutes old. Look again.`;
    }
    return null;
  }

  private async carryOut(plan: Plan, undoIfItFails: boolean): Promise<Result> {
    this.old = this.looks.length;
    const ran = await this.parts.run(plan.command);
    const output = this.clean(ran.output);
    this.log.add("change", { ...plan, command: this.clean(plan.command), code: ran.code, output });
    let proof: Ran = { code: 1, output: "" };
    const tries = ran.code === 0 ? this.settings.tries : 1;
    for (let i = 0; i < tries; i++) {
      if (i) await this.wait(this.settings.pause);
      proof = await this.parts.run(plan.prove);
      if (proof.code === 0) break;
    }
    const worked = ran.code === 0 && proof.code === 0;
    this.log.add("proof", { plan: plan.id, command: this.clean(plan.prove), code: proof.code, output: this.clean(proof.output), worked });
    if (worked) {
      this.plans.push({ ...plan, state: "done" });
      return { ok: true, id: plan.id, text: `Done, and the proof holds.\n${output}` };
    }
    const failed = ran.code === 0 ? "It was done, but the proof failed." : `It failed with code ${ran.code ?? "none"}.`;
    if (plan.undo === null || !undoIfItFails) {
      this.plans.push({ ...plan, state: "failed" });
      return { ok: false, text: `${failed} It was not taken back.\n${output}\n${this.clean(proof.output)}` };
    }
    const back = await this.parts.run(plan.undo);
    this.log.add("undo", { plan: plan.id, command: this.clean(plan.undo), code: back.code, output: this.clean(back.output) });
    this.plans.push({ ...plan, state: back.code === 0 ? "undone" : "failed" });
    return { ok: false, text: `${failed} ${back.code === 0 ? "It was taken back." : "Taking it back failed too. A human has to look at this now."}\n${output}\n${this.clean(proof.output)}` };
  }

  finish(summary: string, claims: { text: string; because?: Quote[] }[]): Promise<Report> {
    return this.alone(async () => {
      if (this.report) return this.report;
      const all: Claim[] = claims.map((c) => {
        const quotes = (c.because ?? []).filter((q) => {
          const look = this.looks.find((l) => l.id === q.look);
          return look && spaces(q.quote).length >= 3 && spaces(look.output).includes(spaces(q.quote));
        });
        return { text: this.clean(c.text), quotes, proven: quotes.length > 0 && quotes.length === (c.because ?? []).length };
      });
      this.log.add("finish", { summary: this.clean(summary), claims: all });
      this.report = { summary: this.clean(summary), claims: all, entries: this.log.entries, mark: this.log.mark };
      return this.report;
    });
  }

  private refuse(what: "look" | "change", command: string, why: string): Result {
    this.log.add("refused", { what, command: this.clean(command), why });
    if (what === "change") this.plans.push({ id: `C${this.plans.length + 1}`, step: null, title: "", command, undo: null, final: null, prove: "", why, because: [], digest: "", state: "refused" });
    return { ok: false, text: why };
  }
}

/** Why a command got its level, in one sentence for each part. */
export const reasons = (v: Verdict): string => [...new Set(v.marks.filter((m) => m.level === v.level).map((m) => (/[.!?]$/.test(m.says) ? m.says : `${m.says}.`)))].join(" ");
export const fixes = (book: Runbook): Step[] => book.steps.filter((s) => s.fix);
