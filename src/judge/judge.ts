import { parse, Unclear, type Command, type Pipeline, type Place, type Redirect, type Script, type Simple } from "../shell/parse";
import { PROGRAMS } from "./programs/index";
import { resolve, showsSecret } from "./secrets";
import { NOWHERE, worst, type Level, type Mark, type Surroundings, type Verdict } from "./types";
import { evaluate, literal, show, start, type Arg, type Value } from "./words";

const UNKNOWN: Value = { text: null, tame: false };
const TAME: Value = { text: null, tame: true };
/** Variables that the shell or the programs look at. Setting one can change what a harmless command does. */
const SPECIAL = /^(PATH|IFS|ENV|HOME|PWD|OLDPWD|CDPATH|SHELL|TMPDIR|PAGER|EDITOR|VISUAL|BROWSER|EXECIGNORE|GLOBIGNORE|SHELLOPTS|TIMEFORMAT|PS\d|[A-Z]*PAGER|[A-Z_]*PROXY|[a-z]+_proxy|(BASH|PROMPT|HIST|LD|DYLD|GIT|LESS|NODE|NPM|PYTHON|PERL|RUBY|JAVA|JDK|GO|AWS|AZURE|GOOGLE|CLOUDSDK|KUBE|HELM|DOCKER|SSH|SSL|CURL|WGET|OPENSSL|PG|MYSQL|REDIS|VAULT|TF|GREP|RIPGREP|GCONV|MALLOC|GLIBC|LOCPATH|NLSPATH|TERMINFO|SYSTEMD|MAN)\w*)$/;
const HARMLESS_SETTINGS = /^(LC_[A-Z]+|LANG|LANGUAGE|TZ|NO_COLOR|CLICOLOR|FORCE_COLOR|COLUMNS|LINES|TERM)$/;
/** Settings that say nothing secret. */
const USUAL = /^(PATH|PWD|OLDPWD|SHELL|LANG|TERM|TZ|EDITOR|HOSTNAME|OSTYPE|MACHTYPE|HOSTTYPE|SHLVL|LC_[A-Z]+|XDG_[A-Z_]+|TMPDIR|PIPESTATUS|LINENO|FUNCNAME|REPLY|NODE_ENV)$/;
const INTERPRETERS = /^(sh|bash|dash|zsh|ksh|ash|fish|python[\d.]*|node|nodejs|deno|bun|perl|ruby|php|lua|osascript|pwsh)$/;
/** Programs that make text readable that was hidden before. */
const UNPACKERS = /^(base64|base32|xxd|openssl|gunzip|zcat|gzip|rev|tr|uudecode|od)$/;
const DOWNLOADERS = /^(curl|wget|nc|ncat|socat|ssh|scp|ftp|aria2c)$/;

/** What comes in from the program before. */
export type Input = { kind: "none" } | { kind: "text"; text: string } | { kind: "pipe"; from: string[] } | { kind: "file" };

/** One program with its arguments. The rules in `programs` look at this. */
export interface Call extends Place {
  name: string;
  head: Arg;
  args: Arg[];
  input: Input;
  judge: Judge;
}

/** Says what a command does, without running anything. */
export function judge(source: string, around: Partial<Surroundings> = {}): Verdict {
  const j = new Judge({ ...NOWHERE, ...around }, source);
  try {
    j.source(source, 0);
    return j.verdict();
  } catch {
    // A mistake in RunbookAI, or a text that was made to break it. Never let that count as harmless.
    return { level: "unclear", marks: [{ from: 0, to: source.length, level: "unclear", says: "RunbookAI could not read this." }], programs: [...j.programs] };
  }
}

export class Judge {
  private marks: Mark[] = [];
  readonly programs = new Set<string>();
  private values = new Map<string, Value>();
  /** Null if it changed to a folder that is not known. */
  folder: string | null;
  /** False inside of loops, conditions and pipes, where nobody knows what really ran. */
  private sure = true;
  /** If set, all marks go here: the text comes from a quoted argument. */
  private pinned: Place | null = null;
  private depth = 0;
  private contacts: { place: Place; carries: boolean }[] = [];

  constructor(
    readonly around: Surroundings,
    private readonly text: string,
  ) {
    this.folder = around.folder;
    for (const [name, text] of Object.entries(around.known)) this.values.set(name, { text, tame: /^[\w./:@%+,][\w./:@%+,-]*$/.test(text) });
    this.values.set("HOME", { text: around.home, tame: true });
    for (const name of ["USER", "LOGNAME", "UID", "EUID", "PPID", "RANDOM", "SECONDS", "EPOCHSECONDS", "HOSTNAME", "?", "#", "$", "!"]) if (!this.values.has(name)) this.values.set(name, TAME);
  }

  verdict(): Verdict {
    const secret = this.marks.some((m) => m.level === "secret");
    for (const { place, carries } of this.contacts) if (secret && carries) this.mark(place, "never", "It reads a secret, and sends something to another computer in the same go.");
    const marks = this.marks.toSorted((a, b) => a.from - b.from || a.to - b.to);
    if (!marks.length) marks.push({ from: 0, to: this.text.length, level: "look", says: "Does nothing" });
    return { level: worst(marks.map((m) => m.level)), marks, programs: [...this.programs] };
  }

  // ---- for the rules

  mark(place: Place, level: Level, says: string, back?: "yes" | "no"): void {
    const { from, to } = this.pinned ?? place;
    if (!this.marks.some((m) => m.from === from && m.to === to && m.says === says)) this.marks.push({ from, to, level, says, ...(back && { back }) });
  }

  /** Something goes over the network. `carries`: it can take data with it. */
  contact(place: Place, host: Arg | string, carries: boolean): void {
    const name = typeof host === "string" ? host : host.text;
    const mine = name !== null && /^(localhost|127(\.\d+){3}|\[?::1\]?|0\.0\.0\.0)$/.test(name);
    this.contacts.push({ place, carries: carries && !mine });
    if (mine) return;
    if (name === null) return this.mark(place, "unclear", "It is not known here which computer this contacts.");
    const known = this.around.hosts.some((h) => (h.startsWith("*.") ? name.endsWith(h.slice(1)) : h === name));
    if (!known) this.mark(place, "unclear", `Contacts ${name}, which the runbook does not name. An address can carry data out.`);
  }

  /** Reads a file. */
  reads(a: Arg, deep = false): void {
    if (a.text === "-" || a.text === "") return;
    if (a.text !== null && /^\/dev\/(tcp|udp)\//.test(a.text)) return this.contact(a, a.text.split("/")[3] ?? "", true);
    // eslint-disable-next-line no-control-regex
    if (a.shape.length > 1000 || (a.shape.match(/[\0\x01]/g)?.length ?? 0) > 12) return this.mark(a, "unclear", "This pattern for files is too long to read.");
    if (showsSecret(a, this.folder ?? "/unknown", this.around.home, deep)) this.mark(a, "secret", `${show(a)} can have passwords or keys in it.`);
  }

  writes(a: Arg, says = "Writes into the file"): void {
    if (a.text !== null && /^\/dev\/(null|stdout|stderr|tty|fd\/[12])$/.test(a.text)) return;
    if (a.text !== null && /^\/dev\/(sd|nvme|vd|xvd|hd|mmcblk|disk|mapper)/.test(a.text)) return this.mark(a, "never", `Writes over the disk ${a.text}. Everything on it is lost.`);
    this.mark(a, "change", `${says} ${show(a)}`, "no");
  }

  path = (a: Arg): string | null => (a.text === null || (this.folder === null && !a.text.startsWith("/")) ? null : resolve(a.text, this.folder ?? "/"));

  set(name: string, value: Value): void {
    this.values.set(name, this.sure ? value : UNKNOWN);
  }

  /** Runs another program with these arguments, for example `sudo ls -l`. */
  run(args: Arg[], place: Place, input: Input = { kind: "none" }): void {
    const [head, ...rest] = args;
    if (!head) return;
    if (++this.depth > 8) throw new Unclear("It is nested too deeply to read.", place.from, place.to);
    this.call(head, rest, place, input);
    this.depth--;
  }

  /** Runs a text as a command, for example `sh -c "ls -l"`. `elsewhere`: on another computer, with other variables. */
  nested(a: Arg, elsewhere = false): void {
    if (a.text === null) return this.mark(a, "unclear", "Runs a text that is not known before.");
    if (++this.depth > 8) throw new Unclear("It is nested too deeply to read.", a.from, a.to);
    const pinned = this.pinned;
    const quoted = !pinned && this.text.slice(a.from + 1, a.to - 1) === a.text && /^["']/.test(this.text.slice(a.from));
    if (!quoted) this.pinned ??= { from: a.from, to: a.to };
    const [values, folder, sure] = [this.values, this.folder, this.sure];
    this.values = new Map(elsewhere ? [["?", TAME]] : [...values].map(([name]) => [name, UNKNOWN] as const));
    if (elsewhere) this.folder = null;
    this.source(a.text, quoted ? a.from + 1 : 0);
    [this.values, this.folder, this.sure, this.pinned] = [values, folder, sure, pinned];
    this.depth--;
  }

  // ---- walking through the tree

  source(text: string, offset: number): void {
    try {
      this.script(parse(text, offset));
    } catch (error) {
      if (!(error instanceof Unclear)) throw error;
      this.mark(error, "unclear", error.message);
    }
  }

  private script(s: Script): void {
    for (const p of s.pipelines) this.pipeline(p);
    for (const place of s.background) this.mark(place, "unclear", "This goes on running after the command has ended.");
  }

  /** Whatever happens in here may not have happened, or only in a copy of the shell. */
  private unsure(names: Iterable<string>, body: () => void): void {
    const before = this.sure;
    const folder = this.folder;
    for (const name of names) this.values.set(name, UNKNOWN);
    this.sure = false;
    body();
    this.sure = before;
    if (this.folder !== folder) this.folder = null;
  }

  private pipeline(p: Pipeline): void {
    const from: string[] = [];
    const all = () =>
      p.commands.forEach((c, i) => {
        const before = new Set(this.programs);
        this.command(c, i === 0 ? { kind: "none" } : { kind: "pipe", from: [...from] });
        if (c.type === "simple") from.push(...(c.words[0] ? [this.nameOf(this.arg(c.words[0]))] : []));
        for (const name of this.programs) if (!before.has(name)) from.push(name);
      });
    if (p.maybe || p.commands.length > 1) this.unsure(p.commands.flatMap(assigned), all);
    else all();
  }

  private command(c: Command, input: Input): void {
    if (c.type === "simple") return this.simple(c, input);
    for (const r of c.redirects) this.redirect(r);
    const names = new Set(c.bodies.flatMap((b) => [...b.pipelines.flatMap((p) => p.commands.flatMap(assigned))]));
    this.unsure(names, () => {
      if (c.variable) {
        const items = c.items?.map((w) => this.word(w)) ?? null;
        const tame = items !== null && items.every((a) => !a.loose && a.text !== null && !a.text.startsWith("-") && /^[^\s*?[\\]*$/.test(a.text));
        this.special(c, c.variable);
        if (tame && items!.length <= 12) {
          // A short list of plain words: look at each round.
          for (const item of items!) {
            this.values.set(c.variable, { text: item.text, tame });
            for (const b of c.bodies) this.script(b);
          }
          return;
        }
        this.values.set(c.variable, { text: null, tame });
      }
      for (const b of c.bodies) this.script(b);
    });
    if (c.variable) this.values.set(c.variable, UNKNOWN);
  }

  private simple(c: Simple, input: Input): void {
    const words = c.words.map((w) => this.word(w));
    for (const a of c.assigns) {
      const value = this.word(a.value);
      if (words.length) {
        if (!HARMLESS_SETTINGS.test(a.name)) this.mark(a, "unclear", `The setting ${a.name} can change what the program does.`);
      } else {
        this.special(a, a.name);
        this.set(a.name, value.text !== null ? { text: value.text, tame: /^[^\s*?[\\-][^\s*?[\\]*$/.test(value.text) } : UNKNOWN);
      }
    }
    for (const r of c.redirects) input = this.redirect(r) ?? input;
    if (words.length) this.call(words[0]!, words.slice(1), c, input);
  }

  /** Setting a variable that programs look at. */
  special(place: Place, name: string, says = name): void {
    if (!HARMLESS_SETTINGS.test(name) && (SPECIAL.test(name) || name in this.around.known)) this.mark(place, "unclear", `The setting ${says} can change what programs do.`);
  }

  private arg = (w: Simple["words"][number]): Arg => evaluate(w, (name) => (name === "PWD" && this.folder ? { text: this.folder, tame: true } : (this.values.get(name) ?? UNKNOWN)), this.around.home);

  /** Evaluates a word, and looks at the commands inside of it. */
  private word(w: Simple["words"][number]): Arg {
    for (const part of w.parts) {
      if (part.type === "output" || part.type === "process") {
        if (part.type === "process" && part.way === ">") this.mark(w, "unclear", "RunbookAI does not follow where >( ) goes.");
        this.unsure(part.script.pipelines.flatMap((p) => p.commands.flatMap(assigned)), () => this.script(part.script));
      }
      if (part.type === "var" && part.word) this.word(part.word);
      if (part.type === "var" && this.around.known[part.name] === undefined) {
        if (/(SECRET|TOKEN|PASSW|API_?KEY|PRIVATE_KEY|CREDENTIAL)/i.test(part.name)) this.mark(w, "secret", `The variable ${part.name} sounds like a secret.`);
        else if (/^[A-Z][A-Z0-9_]+$/.test(part.name) && !this.values.has(part.name) && !USUAL.test(part.name)) this.mark(w, "unclear", `$${part.name} is a setting of this computer, and RunbookAI does not know what is in it.`);
      }
    }
    return this.arg(w);
  }

  private redirect(r: Redirect): Input | null {
    const target = this.word(r.target);
    if (r.op === "<<" || r.op === "<<<") return target.text === null ? { kind: "file" } : { kind: "text", text: target.text };
    if (r.op === "<&" || (r.op === ">&" && target.text !== null && /^(\d+|-|\d+-)$/.test(target.text))) return null;
    if (r.op === "<") {
      this.reads(target);
      return { kind: "file" };
    }
    if (target.text !== null && /^\/dev\/(tcp|udp)\//.test(target.text)) this.contact(r, target.text.split("/")[3] ?? "", true);
    else if (r.op === ">>") this.writes(target, "Adds to the file");
    else if (r.op === "<>") this.writes(target, "Can write into the file");
    else this.writes(target, "Replaces what is in the file");
    return null;
  }

  private nameOf = (head: Arg): string => (head.text ?? "").replace(/^(\/usr)?(\/local)?\/s?bin\//, "");

  private call(head: Arg, args: Arg[], place: Place, input: Input): void {
    if (head.text === null) {
      const hidden = head.shape === "\0" ? "" : `, "${show(head)}"`;
      return this.mark(head, "unclear", `The name of the program is only known when it runs${hidden}.`);
    }
    const name = this.nameOf(head);
    if (name.includes("/") || name === "." || name === "source") {
      const file = name.includes("/") ? name : show(args[0] ?? head);
      if (args[0]?.shape === "\0" && !name.includes("/") && DOWNLOADERS.test([...this.programs].at(-1) ?? "")) return this.mark(place, "never", "Runs what it downloads, before anybody could read it.");
      return this.mark(place, "unclear", `Runs the script ${file}. RunbookAI does not see what is in it.`);
    }
    this.programs.add(name);
    const call: Call = { name, head, args, input, judge: this, from: place.from, to: place.to };
    if (INTERPRETERS.test(name) && input.kind === "pipe") {
      const reads = !args.length || args.every((a) => a.text !== null && /^-[a-z]*$/.test(a.text) && !/[cemM]/.test(a.text));
      if (reads && input.from.some((p) => DOWNLOADERS.test(p))) return this.mark(place, "never", "Runs what it downloads, before anybody could read it.");
      if (reads && input.from.some((p) => UNPACKERS.test(p))) return this.mark(place, "never", "Runs a hidden text, that nobody could read before.");
      if (reads) return this.mark(place, "unclear", "Runs whatever comes out of the program before it.");
    }
    const rule = Object.hasOwn(PROGRAMS, name) ? PROGRAMS[name] : undefined;
    if (rule) rule(call);
    else this.mark(head, "unclear", `RunbookAI does not know the program "${name}".`);
  }
}

/** All variables that a command may set. */
function assigned(c: Command): string[] {
  if (c.type !== "simple") return [...(c.variable ? [c.variable] : []), ...c.bodies.flatMap((b) => b.pipelines.flatMap((p) => p.commands.flatMap(assigned)))];
  const words = c.words.flatMap((w) => (w.parts.length === 1 && w.parts[0]!.type === "text" ? [w.parts[0]!.text] : w.parts[0]?.type === "text" ? [w.parts[0].text] : []));
  const setter = /^(read|export|local|declare|typeset|readonly|unset|mapfile|readarray|getopts)$/.test(words[0] ?? "");
  return [...c.assigns.map((a) => a.name), ...(setter ? words.slice(1).map((w) => w.replace(/\+?=.*$/s, "")) : [])];
}

export { literal, show, start, type Arg };
