/**
 * A runbook is a normal Markdown file, that people can read and follow by hand.
 *
 *   ## Take the old version back          a step
 *   ```sh check                           looks, and changes nothing. RunbookAI makes sure of that
 *   ```sh fix                             changes something. A human has to agree
 *   ```sh undo                            takes the fix back
 *   ```sh prove                           shows that the fix worked. Exit code 0 means yes
 *
 * Instead of "undo", the step can say "No way back: …" and why. `compile` reads the file, checks
 * every command, and says what is wrong with which line.
 */
import { judge } from "../judge/judge";
import type { Surroundings, Verdict } from "../judge/types";

export type Kind = "check" | "fix" | "undo" | "prove";

export interface Block {
  kind: Kind;
  code: string;
  /** The line in the file on which the code starts. */
  line: number;
  verdict: Verdict;
}

export interface Step {
  id: string;
  title: string;
  /** What people should know, without the code. */
  text: string;
  line: number;
  checks: Block[];
  fix: Block | null;
  undo: Block | null;
  prove: Block | null;
  /** Why there is no way back, if the runbook says so. */
  final: string | null;
}

export interface Runbook {
  title: string;
  /** What stands before the first step. */
  about: string;
  /** Variables that have to be set, with what they mean. "Default: x" at the end gives a value. */
  needs: Record<string, string>;
  /** Computers that the checks may ask. */
  hosts: string[];
  steps: Step[];
  source: string;
}

export interface Trouble {
  line: number;
  /** "wrong" stops the runbook from running, "careful" does not. */
  level: "wrong" | "careful";
  says: string;
}

const KINDS = /^(check|fix|undo|prove)$/;

export function compile(source: string, values: Record<string, string> = {}, around: Partial<Surroundings> = {}): { book: Runbook; troubles: Trouble[] } {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const troubles: Trouble[] = [];
  const wrong = (line: number, says: string): void => void troubles.push({ line, level: "wrong", says });
  const careful = (line: number, says: string): void => void troubles.push({ line, level: "careful", says });
  const book: Runbook = { title: "", about: "", needs: {}, hosts: [], steps: [], source };
  let at = 0;

  // ---- settings at the top, between ---
  if (lines[0]?.trim() === "---") {
    let section: "needs" | "hosts" | null = null;
    for (at = 1; at < lines.length && lines[at]!.trim() !== "---"; at++) {
      const line = lines[at]!.replace(/\s+#.*$/, "");
      if (!line.trim()) continue;
      const head = /^(needs|hosts):\s*(.*)$/.exec(line);
      const need = /^\s+([A-Za-z_]\w*):\s*(.*)$/.exec(line);
      const host = /^\s*-\s*(\S+)\s*$/.exec(line);
      if (head) {
        section = head[1] as "needs" | "hosts";
        if (head[2]) section === "hosts" ? book.hosts.push(...head[2].replace(/[[\]"']/g, "").split(",").map((h) => h.trim()).filter(Boolean)) : wrong(at + 1, 'Write every name in its own line below "needs:", with two spaces before it.');
      } else if (section === "needs" && need) book.needs[need[1]!] = need[2]!.replace(/^["']|["']$/g, "");
      else if (section === "hosts" && host) book.hosts.push(host[1]!.replace(/["']/g, ""));
      else if (/^\w[\w-]*:/.test(line)) section = null;
      else wrong(at + 1, "This line of the settings cannot be read.");
    }
    if (at >= lines.length) wrong(1, "The settings at the top do not end with ---.");
    at++;
  }
  for (const h of book.hosts) if (!/^(\*\.)?[\w-]+(\.[\w-]+)*$/.test(h) || h === "*") wrong(1, `"${h}" is not the name of a computer.`);

  // ---- which computers and variables the commands may use
  const known: Record<string, string> = {};
  for (const name of Object.keys(book.needs)) known[name] = values[name] ?? around.known?.[name] ?? usual(book.needs[name]!) ?? example(name, book.needs[name]!);
  const hosts = [...hostsOf(book, known), ...(around.hosts ?? [])];

  // ---- text and steps
  let step: Step | null = null;
  const texts = new Map<Step | null, string[]>([[null, []]]);
  const ids = new Set<string>();
  for (; at < lines.length; at++) {
    const line = lines[at]!;
    const fence = /^(\s{0,3})(`{3,}|~{3,})\s*([\w-]*)\s*(.*?)\s*$/.exec(line);
    if (fence) {
      const [, , marks, language, info] = fence;
      const start = at + 1;
      const code: string[] = [];
      while (++at < lines.length && !new RegExp(`^\\s{0,3}${marks![0]}{${marks!.length},}\\s*$`).test(lines[at]!)) code.push(lines[at]!);
      if (at >= lines.length) wrong(start, "This block of code does not end.");
      const kind = info!.toLowerCase();
      if (!KINDS.test(kind)) {
        if (/^(sh|bash|shell|console|zsh)$/.test(language!)) careful(start, 'Nobody will run this. Write "sh check", "sh fix", "sh undo" or "sh prove" after the ```.');
        else if (kind) careful(start, `RunbookAI does not know "${kind}".`);
        texts.get(step)!.push(`${marks}${language}`, ...code, marks!);
        continue;
      }
      add(kind as Kind, code.join("\n").trim(), start + 1);
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading?.[1] === "#") {
      if (book.title) careful(at + 1, "There is already a title. Steps start with ##.");
      else book.title = heading[2]!;
    } else if (heading?.[1] === "##") {
      const title = heading[2]!.replace(/^(step\s*)?\d+\s*[.:)]\s*/i, "");
      let id = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || `step-${book.steps.length + 1}`;
      while (ids.has(id)) id += "-2";
      ids.add(id);
      step = { id, title, text: "", line: at + 1, checks: [], fix: null, undo: null, prove: null, final: null };
      book.steps.push(step);
      texts.set(step, []);
    } else {
      const final = /^\s*(?:[*_>-]\s*)*no way back[*_]*\s*:\s*[*_]*\s*(.+?)[*_]*\s*$/i.exec(line)?.[1];
      if (final && step) step.final = final;
      texts.get(step)!.push(line);
    }
  }

  function add(kind: Kind, code: string, line: number): void {
    if (!step) return wrong(line, "This command stands before the first step. Steps start with ##.");
    if (!code) return wrong(line, "This block is empty.");
    const verdict = judge(code, { ...around, known, hosts });
    const block: Block = { kind, code, line, verdict };
    const where = (m: { from: number }) => line + code.slice(0, m.from).split("\n").length - 1;
    const worst = verdict.marks.filter((m) => m.level === verdict.level);
    if (kind === "check" || kind === "prove") {
      for (const m of worst) if (m.level === "change" || m.level === "never") wrong(where(m), `This ${kind === "check" ? "check" : "proof"} changes something: ${m.says}. Make it a fix.`);
      for (const m of worst) if (m.level === "unclear" || m.level === "secret") careful(where(m), `RunbookAI will ask before it runs this. ${m.says}`);
    } else {
      for (const m of worst) if (m.level === "never") wrong(where(m), `RunbookAI never runs this. ${m.says}`);
      if (kind === "fix" && verdict.level === "look") careful(line, "This only looks. It could be a check.");
    }
    if (kind === "check") step.checks.push(block);
    else if (step[kind]) wrong(line, `This step has two blocks with "${kind}". Make two steps out of it.`);
    else step[kind] = block;
  }

  book.about = texts.get(null)!.join("\n").trim();
  for (const s of book.steps) {
    s.text = texts.get(s)!.join("\n").trim();
    if (s.fix && !s.undo && !s.final) wrong(s.fix.line, 'How do you take this back? Add a block with "sh undo", or write "No way back:" and why.');
    if (s.fix && !s.prove) wrong(s.fix.line, 'How do you know that it worked? Add a block with "sh prove".');
    if (!s.fix && (s.undo || s.prove)) wrong((s.undo ?? s.prove)!.line, "There is no fix in this step that this belongs to.");
    if (!s.fix && !s.checks.length && !s.text) careful(s.line, "This step is empty.");
  }
  if (!book.title) careful(1, "The title is missing. Write it as # Title.");
  if (!book.steps.length) wrong(1, "There are no steps. A step starts with ##.");
  else if (!book.steps.some((s) => s.checks.length)) careful(1, "Nothing in here looks at the problem first.");
  // Every variable that a command uses has to be named at the top, or be set in the command.
  for (const s of book.steps)
    for (const b of [...s.checks, s.fix, s.undo, s.prove])
      for (const name of b ? free(b.code) : []) if (!(name in book.needs)) careful(b!.line, `$${name} is not set anywhere. Name it at the top, below "needs:".`);
  return { book, troubles: troubles.toSorted((a, b) => a.line - b.line) };
}

/** Variables that a command reads and does not set itself. */
function free(code: string): string[] {
  const set = new Set([...code.matchAll(/(?:^|[\s;&|(])(?:for\s+|read\s+(?:-r\s+)?|export\s+)?([A-Za-z_]\w*)(?==|\s+in\s|\s*;?\s*do\b)/g)].map((m) => m[1]!));
  for (const m of code.matchAll(/\bread\s+(?:-r\s+)?([A-Za-z_]\w*)/g)) set.add(m[1]!);
  const plain = code.replace(/'[^']*'/g, "");
  return [...new Set([...plain.matchAll(/(?<!\\)\$\{?([A-Za-z_]\w*)/g)].map((m) => m[1]!))].filter((n) => !set.has(n) && !/^(HOME|USER|PWD|HOSTNAME|RANDOM|SECONDS)$/.test(n));
}

/** The computers that the checks may ask. A name or an address that a person gives as a setting is one that they know. */
export function hostsOf(book: Runbook, values: Record<string, string>): string[] {
  const given = Object.values(values).flatMap((v) => /^(?:https?:\/\/)?([\w-]+(?:\.[\w-]+)*)(?::\d+)?(?:\/[^@]*)?$/.exec(v)?.[1] ?? []);
  return [...book.hosts, ...given];
}

/** The value after "Default:". */
export const usual = (about: string): string | null => /\bdefault:\s*(\S+)\s*$/i.exec(about)?.[1] ?? null;

/** A value to check a command with, before anybody has given a real one. */
const example = (name: string, about: string): string => (/URL|address/i.test(`${name} ${about}`) ? "https://example.invalid" : /PORT/.test(name) ? "8080" : "example");
