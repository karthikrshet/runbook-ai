/**
 * Reads a shell command the way bash does: quotes, expansions, pipes, loops, here-documents.
 *
 * Filters that look at the raw text are easy to fool, because bash takes the text apart after them:
 * r""m is rm, and $IFS is a space. So everything else in this project works on this tree.
 *
 * It fails closed. Whatever it does not know, such as functions or arrays, is an `Unclear` error,
 * and then a human has to look at the command. A test compares it with a real bash.
 */

export interface Place {
  from: number;
  to: number;
}

export type Part =
  /** Characters as they are. */
  | { type: "text"; text: string }
  /** `*`, `?` or `[a-z]`, without quotes. */
  | { type: "glob"; text: string }
  /** `~` or `~name` at the start. */
  | { type: "home"; text: string }
  /** `$name` and `${name…}`. With `op`, the value goes through an operation first. */
  | { type: "var"; name: string; quoted: boolean; op: string | null; word: Word | null }
  /** `$(…)` and backquotes. */
  | { type: "output"; script: Script; quoted: boolean }
  /** `<(…)` and `>(…)` */
  | { type: "process"; way: "<" | ">"; script: Script };

export interface Word extends Place {
  parts: Part[];
  /** It had quotes, so it stays one word, even if it is empty. */
  quoted: boolean;
}

export interface Redirect extends Place {
  op: "<" | ">" | ">>" | ">|" | "<>" | "<&" | ">&" | "&>" | "&>>" | "<<" | "<<<";
  fd: number | null;
  /** The file, or the text of a here-document. */
  target: Word;
}

export interface Simple extends Place {
  type: "simple";
  assigns: (Place & { name: string; value: Word })[];
  words: Word[];
  redirects: Redirect[];
}

export interface Compound extends Place {
  type: "group" | "subshell" | "if" | "while" | "for";
  /** All scripts in it: the condition, the body, the other branches. */
  bodies: Script[];
  variable: string | null;
  items: Word[] | null;
  redirects: Redirect[];
}

export type Command = Simple | Compound;

export interface Pipeline extends Place {
  commands: Command[];
  /** After && or ||, so it may not run at all. */
  maybe: boolean;
}

export interface Script extends Place {
  pipelines: Pipeline[];
  /** Places of `&`: the program goes on running. */
  background: Place[];
}

/** The command has something in it that this reader does not know for sure. */
export class Unclear extends Error {
  constructor(
    message: string,
    readonly from: number,
    readonly to: number = from + 1,
  ) {
    super(message);
  }
}

const KEYWORDS = new Set(["if", "then", "elif", "else", "fi", "for", "in", "while", "until", "do", "done", "case", "esac", "select", "function", "time", "coproc", "{", "}", "!", "[["]);
const OPERATORS = ["&>>", "<<<", "<<-", "&&", "||", ";;", "|&", ">>", ">&", ">|", "<<", "<&", "<>", "&>", "&", "|", ";", "<", ">", "(", ")", "\n"];
const REDIRECTS = new Set(["<", ">", ">>", ">|", "<>", "<&", ">&", "&>", "&>>", "<<", "<<-", "<<<"]);
const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", e: "\x1b", E: "\x1b", "\\": "\\", "'": "'", '"': '"', "?": "?" };

export function parse(source: string, from = 0): Script {
  if (source.length > 50_000) throw new Unclear("This is too long to read.", 0);
  // eslint-disable-next-line no-control-regex
  const odd = /[\0-\x08\x0b-\x1f\x7f\u00a0\u1680\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\ufeff]|[\u{e0000}-\u{e007f}]/u.exec(source);
  if (odd) throw new Unclear("There is an invisible character in it, so it is not what it looks like.", from + odd.index);
  const reader = new Reader(source, from);
  const script = reader.script(() => false);
  if (!reader.done()) throw reader.odd();
  return script;
}

class Reader {
  private at = 0;
  /** Here-documents whose text starts on the next line. */
  private waiting: { redirect: Redirect; end: string; plain: boolean; tabs: boolean }[] = [];
  private depth = 0;

  constructor(
    private readonly s: string,
    private readonly offset: number,
  ) {}

  // ---- small helpers

  done(): boolean {
    this.blank();
    return this.at >= this.s.length;
  }

  odd(): Unclear {
    const c = this.s[this.at];
    return c === undefined ? this.unclear("The command stops in the middle.", Math.max(0, this.at - 1)) : this.unclear(`"${c === "\n" ? "a new line" : c}" is not expected here.`, this.at);
  }

  private unclear(message: string, from: number, to = from + 1): Unclear {
    return new Unclear(message, this.offset + from, this.offset + to);
  }

  /** Skips spaces, comments, and a backslash at the end of a line. */
  private blank(): void {
    for (;;) {
      const c = this.s[this.at];
      if (c === " " || c === "\t") this.at++;
      else if (c === "\\" && this.s[this.at + 1] === "\n") this.at += 2;
      else if (c === "#") while (this.at < this.s.length && this.s[this.at] !== "\n") this.at++;
      else return;
    }
  }

  private operator(): string | null {
    this.blank();
    // <(…) and >(…) belong to a word.
    if (/^[<>]\(/.test(this.s.slice(this.at, this.at + 2))) return null;
    return OPERATORS.find((o) => this.s.startsWith(o, this.at)) ?? null;
  }

  private take(operator: string): boolean {
    if (this.operator() !== operator) return false;
    this.at += operator.length;
    if (operator === "\n") this.documents();
    return true;
  }

  private newlines(): void {
    while (this.take("\n"));
  }

  /** A keyword without quotes, only if a command starts here. */
  private keyword(): string | null {
    this.blank();
    const rest = /^(?:[a-z]+|\{|\}|!|\[\[)(?=[\s;&|()<>]|$)/.exec(this.s.slice(this.at, this.at + 12));
    return rest && KEYWORDS.has(rest[0]) ? rest[0] : null;
  }

  private expect(keyword: string): void {
    if (this.keyword() !== keyword) throw this.at >= this.s.length ? this.unclear(`"${keyword}" is missing.`, this.at - 1) : this.odd();
    this.at += keyword.length;
  }

  // ---- commands

  script(ends: () => boolean): Script {
    if (++this.depth > 12) throw this.unclear("It is nested too deeply to read.", this.at);
    const pipelines: Pipeline[] = [];
    const background: Place[] = [];
    this.newlines();
    const from = this.at;
    let maybe = false;
    while (!this.done() && !ends()) {
      pipelines.push(this.pipeline(maybe));
      maybe = false;
      const o = this.operator();
      if (o === "&&" || o === "||") {
        this.take(o);
        this.newlines();
        maybe = true;
        if (this.done() || ends()) throw this.odd();
      } else if (o === ";" || o === "\n") {
        this.take(o);
        this.newlines();
      } else if (o === "&") {
        background.push({ from: this.offset + this.at, to: this.offset + this.at + 1 });
        this.take(o);
        this.newlines();
      } else break;
    }
    if (this.waiting.length > 0 && this.at >= this.s.length) throw this.unclear("The text after << is missing.", this.at - 1);
    this.depth--;
    return { pipelines, background, from: this.offset + from, to: this.offset + this.at };
  }

  private pipeline(maybe: boolean): Pipeline {
    this.blank();
    const from = this.at;
    while (this.keyword() === "!") this.at++;
    const commands = [this.command()];
    for (;;) {
      const o = this.operator();
      if (o !== "|" && o !== "|&") break;
      this.take(o);
      this.newlines();
      commands.push(this.command());
    }
    return { commands, maybe, from: this.offset + from, to: this.offset + this.at };
  }

  private command(): Command {
    this.blank();
    const from = this.at;
    const compound = (type: Compound["type"], bodies: Script[], more: Partial<Compound> = {}): Compound => {
      const redirects = this.redirects();
      return { type, bodies, variable: null, items: null, redirects, from: this.offset + from, to: this.offset + this.at, ...more };
    };
    if (this.operator() === "(") {
      if (this.s[this.at + 1] === "(") throw this.unclear("Calculations with (( )) can start programs.", this.at, this.at + 2);
      this.at++;
      const body = this.script(() => this.operator() === ")");
      if (!body.pipelines.length || !this.take(")")) throw this.odd();
      return compound("subshell", [body]);
    }
    const word = this.keyword();
    const block = (...ends: string[]) => {
      const body = this.script(() => ends.includes(this.keyword() ?? ""));
      if (!body.pipelines.length) throw this.odd();
      return body;
    };
    switch (word) {
      case null:
        return this.simple();
      case "{": {
        this.at++;
        const body = block("}");
        this.expect("}");
        return compound("group", [body]);
      }
      case "if": {
        this.at += 2;
        const bodies = [block("then")];
        this.expect("then");
        bodies.push(block("elif", "else", "fi"));
        while (this.keyword() === "elif") {
          this.at += 4;
          bodies.push(block("then"));
          this.expect("then");
          bodies.push(block("elif", "else", "fi"));
        }
        if (this.keyword() === "else") {
          this.at += 4;
          bodies.push(block("fi"));
        }
        this.expect("fi");
        return compound("if", bodies);
      }
      case "while":
      case "until": {
        this.at += 5;
        const condition = block("do");
        this.expect("do");
        const body = block("done");
        this.expect("done");
        return compound("while", [condition, body]);
      }
      case "for": {
        this.at += 3;
        this.blank();
        const variable = this.name();
        if (!variable) throw this.odd();
        this.newlines();
        let items: Word[] | null = null;
        if (this.keyword() === "in") {
          this.at += 2;
          items = [];
          while (!this.operator() && !this.done()) items.push(this.word());
        }
        if (!this.take(";") && !this.take("\n")) throw this.odd();
        this.newlines();
        this.expect("do");
        const body = block("done");
        this.expect("done");
        return compound("for", [body], { variable, items });
      }
      default:
        throw this.unclear(`"${word}" is a part of the shell that RunbookAI does not read.`, this.at, this.at + word.length);
    }
  }

  private simple(): Simple {
    const from = this.at;
    const command: Simple = { type: "simple", assigns: [], words: [], redirects: [], from: 0, to: 0 };
    for (;;) {
      const redirect = this.redirect();
      if (redirect) {
        command.redirects.push(redirect);
        continue;
      }
      if (this.done()) break;
      const o = this.operator();
      if (o === "(") throw this.unclear("This defines a function or an array.", this.at);
      if (o) break;
      const start = this.at;
      if (!command.words.length) {
        const assign = /^([A-Za-z_][A-Za-z0-9_]*)(\+?=|\[)/.exec(this.s.slice(this.at, this.at + 200));
        if (assign) {
          if (assign[2] !== "=") throw this.unclear("RunbookAI does not read arrays and +=.", start, start + assign[0].length);
          this.at += assign[0].length;
          const value = /[\s;&|()<>]/.test(this.s[this.at] ?? " ") ? { parts: [], quoted: false, from: this.offset + this.at, to: this.offset + this.at } : this.word(true);
          if (this.s[this.at] === "(") throw this.unclear("RunbookAI does not read arrays.", this.at);
          command.assigns.push({ name: assign[1]!, value, from: this.offset + start, to: this.offset + this.at });
          continue;
        }
      }
      command.words.push(this.word());
    }
    if (!command.words.length && !command.assigns.length && !command.redirects.length) throw this.odd();
    return { ...command, from: this.offset + from, to: this.offset + this.at };
  }

  private redirects(): Redirect[] {
    const all: Redirect[] = [];
    for (let r = this.redirect(); r; r = this.redirect()) all.push(r);
    return all;
  }

  private redirect(): Redirect | null {
    this.blank();
    const from = this.at;
    const fd = /^\d+(?=[<>])/.exec(this.s.slice(this.at, this.at + 4))?.[0];
    // "<-2>" and "<1-9>" stand for file names with these numbers in zsh.
    const numbers = /^<\d*-\d*>/.exec(this.s.slice(this.at, this.at + 60));
    if (numbers) throw this.unclear("zsh reads this in another way than bash.", this.at, this.at + numbers[0].length);
    if (/^\{\w+\}[<>]/.test(this.s.slice(this.at, this.at + 60))) throw this.unclear("RunbookAI does not read this redirection.", this.at);
    if (fd && fd.length > 1) throw this.unclear("zsh reads this in another way than bash.", this.at, this.at + fd.length);
    if (fd) this.at += fd.length;
    const o = OPERATORS.find((x) => this.s.startsWith(x, this.at));
    if (!o || !REDIRECTS.has(o) || this.s.startsWith(`${o}(`, this.at)) {
      this.at = from;
      return null;
    }
    this.at += o.length;
    this.blank();
    if (this.at >= this.s.length || OPERATORS.some((x) => this.s.startsWith(x, this.at) && !this.s.startsWith(`${x}(`, this.at))) throw this.odd();
    const start = this.at;
    const target = this.word();
    if (/&$/.test(o)) {
      // >&- closes a file, and whatever comes right after it is a new word.
      const written = this.s.slice(start, this.at);
      if (!/^(\d+|-)$/.test(written) && (o === "<&" || /^[-\d$"'\\]/.test(written))) throw this.unclear("RunbookAI does not read this redirection.", from, this.at);
    }
    const redirect: Redirect = { op: (o === "<<-" ? "<<" : o) as Redirect["op"], fd: fd ? Number(fd) : null, target, from: this.offset + from, to: this.offset + this.at };
    if (o === "<<" || o === "<<-") {
      const plain = /["'\\]/.test(this.s.slice(start, this.at));
      if (target.parts.some((p) => p.type !== "text")) throw this.unclear("The end mark after << has to be a plain word.", start, this.at);
      this.waiting.push({ redirect, end: target.parts.map((p) => (p as { text: string }).text).join(""), plain, tabs: o === "<<-" });
    }
    return redirect;
  }

  /** The texts of here-documents, right after a line has ended. */
  private documents(): void {
    for (const { redirect, end, plain, tabs } of this.waiting.splice(0)) {
      const start = this.at;
      let body = "";
      for (;;) {
        if (this.at >= this.s.length) throw this.unclear(`The line "${end}" that ends the text is missing.`, start - 1);
        const stop = this.s.indexOf("\n", this.at);
        let line = this.s.slice(this.at, stop < 0 ? undefined : stop);
        this.at = stop < 0 ? this.s.length : stop + 1;
        if (tabs) line = line.replace(/^\t+/, "");
        if (line === end) break;
        body += `${line}\n`;
      }
      if (this.s[this.at - 1] === "\n") this.at--;
      redirect.target = plain ? { parts: [{ type: "text", text: body }], quoted: true, from: this.offset + start, to: this.offset + this.at } : new Reader(body, this.offset + start).document(this.offset + this.at);
    }
  }

  private document(to: number): Word {
    const parts = this.quoted(() => this.at >= this.s.length, true);
    return { parts, quoted: true, from: this.offset, to };
  }

  // ---- words

  private name(): string | null {
    NAME.lastIndex = this.at;
    const found = NAME.exec(this.s)?.[0] ?? null;
    if (found) this.at += found.length;
    return found;
  }

  word(assignment = false): Word {
    const from = this.at;
    const parts: Part[] = [];
    let quoted = false;
    const text = (t: string) => {
      const last = parts.at(-1);
      if (last?.type === "text") last.text += t;
      else if (t) parts.push({ type: "text", text: t });
    };
    const home = () => {
      const found = (assignment ? /^~[A-Za-z0-9_.+-]*(?=[/:\s;&|()<>]|$)/ : /^~[A-Za-z0-9_.+-]*(?=[/\s;&|()<>]|$)/).exec(this.s.slice(this.at, this.at + 80));
      if (found) {
        parts.push({ type: "home", text: found[0] });
        this.at += found[0].length;
      } else if (this.s[this.at] === "~") {
        // "~" before a quote, a colon or a variable: most of the time no home folder.
        throw this.unclear("It is not clear which folder ~ is here.", this.at);
      }
    };
    if (this.s[this.at] === "~") home();
    for (;;) {
      const c = this.s[this.at];
      if (c === undefined || /[\s;&|]/.test(c)) break;
      if (c === "(" || c === ")") {
        if (c === "(") throw this.unclear("This defines a function, an array or a pattern.", this.at);
        break;
      }
      if (c === "<" || c === ">") {
        if (this.s[this.at + 1] !== "(") break;
        this.at += 2;
        parts.push({ type: "process", way: c, script: this.inside(")") });
      } else if (c === "'") {
        quoted = true;
        const stop = this.s.indexOf("'", this.at + 1);
        if (stop < 0) throw this.unclear("This quote does not end.", this.at);
        text(this.s.slice(this.at + 1, stop));
        this.at = stop + 1;
      } else if (c === '"') {
        quoted = true;
        const start = this.at++;
        for (const p of this.quoted(() => this.s[this.at] === '"', false)) p.type === "text" ? text(p.text) : parts.push(p);
        if (this.s[this.at] !== '"') throw this.unclear("This quote does not end.", start);
        this.at++;
      } else if (c === "\\") {
        const next = this.s[this.at + 1];
        if (next === undefined) throw this.unclear("The command stops in the middle.", this.at);
        // The shell glues both lines together before it reads anything else.
        if (next === "\n") throw this.unclear("The line ends in the middle of a word.", this.at);
        quoted = true;
        text(next);
        this.at += 2;
      } else if (c === "$" || c === "`") {
        const part = this.dollar(false);
        if (part.type === "text") {
          quoted ||= part.text !== "$";
          text(part.text);
        } else parts.push(part);
      } else if (c === "*" || c === "?" || c === "[") {
        // A "[" is only a pattern if it is closed. "[" alone is a program.
        const set = c === "[" ? /^\[[^\s'"$`\\;&|<>()/]*\]/.exec(this.s.slice(this.at, this.at + 100))?.[0] : c;
        if (set === undefined) text(c);
        else parts.push({ type: "glob", text: set });
        this.at += set?.length ?? 1;
      } else if (c === "{" && this.braces()) {
        throw this.unclear("The shell makes several words out of {a,b}. Write them out.", this.at);
      } else {
        text(c);
        this.at++;
        if (assignment && c === ":" && this.s[this.at] === "~") home();
        else if ((c === "=" || c === ":") && this.s[this.at] === "~" && /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/.test(this.s.slice(from, this.at))) {
          throw this.unclear("bash reads ~ as the home folder here, and zsh does not. Write the folder out.", this.at);
        }
        // --file=~/x is not opened up by bash, but some programs do it themselves. It reads as text here.
      }
    }
    if (this.at === from) throw this.odd();
    return { parts, quoted, from: this.offset + from, to: this.offset + this.at };
  }

  /** `{a,b}` and `{1..9}`, but not `{.items[*].name}` and not `{}`. */
  private braces(): boolean {
    let depth = 0;
    let several = false;
    for (let i = this.at; i < this.s.length && !/[\s;&|()<>]/.test(this.s[i]!); i++) {
      const c = this.s[i]!;
      if (depth > 20 || i - this.at > 2000) return true;
      // With quotes in it, only a whole reader of patterns would know. So any comma counts.
      if (/['"\\`$]/.test(c)) return /(,|\.\.)[\s\S]*\}/.test(this.s.slice(this.at));
      if (c === "{") depth++;
      else if (c === "," || this.s.startsWith("..", i)) several = true;
      else if (c === "}" && --depth === 0) return several;
    }
    return false;
  }

  /** What stands between double quotes, or in a here-document. */
  private quoted(ends: () => boolean, isDocument: boolean): Part[] {
    const parts: Part[] = [];
    const text = (t: string) => {
      const last = parts.at(-1);
      if (last?.type === "text") last.text += t;
      else parts.push({ type: "text", text: t });
    };
    while (this.at < this.s.length && !ends()) {
      const c = this.s[this.at]!;
      if (c === "\\") {
        const next = this.s[this.at + 1];
        if (next === undefined) throw this.unclear("The command stops in the middle.", this.at);
        if (next === "$" || next === "`" || next === "\\" || (next === '"' && !isDocument)) text(next);
        else if (next !== "\n") text(c + next);
        this.at += 2;
      } else if (c === "$" || c === "`") {
        const part = this.dollar(true);
        if (part.type === "text") text(part.text);
        else parts.push(part);
      } else {
        text(c);
        this.at++;
      }
    }
    return parts;
  }

  private inside(end: ")" | "}"): Script {
    const start = this.at;
    const body = this.script(() => this.operator() === ")");
    if (this.s[this.at] !== end) throw this.unclear("This bracket does not end.", start - 1);
    this.at++;
    return body;
  }

  private dollar(quoted: boolean): Part {
    const start = this.at;
    if (this.s[this.at] === "`") {
      let stop = start + 1;
      while (stop < this.s.length && this.s[stop] !== "`") stop += this.s[stop] === "\\" ? 2 : 1;
      if (stop >= this.s.length) throw this.unclear("This quote does not end.", start);
      const body = this.s.slice(start + 1, stop);
      if (body.includes("\\")) throw this.unclear("Backslashes inside of `…` are hard to read. Use $(…).", start, stop + 1);
      this.at = stop + 1;
      const inner = new Reader(body, this.offset + start + 1);
      const script = inner.script(() => false);
      if (!inner.done()) throw inner.odd();
      return { type: "output", script, quoted };
    }
    if (/^(\$|\$\(|\$\{)\\\n/.test(this.s.slice(this.at, this.at + 5))) throw this.unclear("The line ends in the middle of a word.", start);
    const next = this.s[this.at + 1];
    if (next === "(") {
      if (this.s[this.at + 2] === "(") {
        const sum = /^\$\(\(([\d\s+*/%<>=!&|^~?:()-]*)\)\)/.exec(this.s.slice(this.at, this.at + 200));
        if (!sum) throw this.unclear("Calculations with names in them can start programs.", start, start + 3);
        this.at += sum[0].length;
        return { type: "var", name: "?", quoted, op: null, word: null };
      }
      this.at += 2;
      return { type: "output", script: this.inside(")"), quoted };
    }
    if (next === "{") {
      this.at += 2;
      return this.braced(start, quoted);
    }
    if (next === "'" && !quoted) return { type: "text", text: this.ansi() };
    if (next === '"' && !quoted) throw this.unclear('$"…" can become another text.', start, start + 2);
    if (next === "[") throw this.unclear("Calculations with $[ ] can start programs.", start, start + 2);
    // Many people have zsh, and some tools run their commands in it. There, "$X[2,-1]", "$X:t" and
    // "$=X" cut a value, and what is left can be an option.
    const other = /^\$(?:[~=^+]|#[A-Za-z_]|\d\d|(?:\w+|[?#$!@*-])(?:\[|:[A-Za-z&]))/.exec(this.s.slice(this.at, this.at + 200));
    if (other) throw this.unclear("zsh reads this in another way than bash. Write it with brackets, like ${NAME}.", start, start + other[0].length);
    this.at++;
    const special = /^[?#$!@*0-9-]/.exec(next ?? "")?.[0];
    if (special) {
      this.at++;
      return { type: "var", name: special, quoted, op: null, word: null };
    }
    const name = this.name();
    return name ? { type: "var", name, quoted, op: null, word: null } : { type: "text", text: "$" };
  }

  /** `${name}`, `${name:-other}`, `${name%.*}` and so on. */
  private braced(start: number, quoted: boolean): Part {
    const size = this.s[this.at] === "#" && /[A-Za-z_?@*#0-9]/.test(this.s[this.at + 1] ?? "") && !/^#[#%:]/.test(this.s.slice(this.at));
    if (size) this.at++;
    if (this.s[this.at] === "!") throw this.unclear("${!name} reads a variable whose name is not visible here.", start, this.at + 1);
    const name = this.name() ?? /^[?#$!@*0-9-]/.exec(this.s.slice(this.at, this.at + 1))?.[0];
    if (!name) throw this.unclear("RunbookAI does not read this.", start, this.at + 1);
    if (!/[A-Za-z_]/.test(name[0]!)) this.at++;
    if (this.s[this.at] === "}") {
      this.at++;
      return { type: "var", name: size ? "?" : name, quoted, op: null, word: null };
    }
    const op = /^(?::[-+?]|[-+?]|##?|%%?|\/\/?|:(?=\s*\d)|\^\^?|,,?)/.exec(this.s.slice(this.at, this.at + 3))?.[0];
    if (!op || size) throw this.unclear("RunbookAI does not read this use of ${…}.", start, this.at + 1);
    this.at += op.length;
    const from = this.at;
    const parts = this.quoted(() => this.s[this.at] === "}", false);
    if (this.s[this.at] !== "}") throw this.unclear("This bracket does not end.", start);
    if (/["']/.test(this.s.slice(from, this.at))) throw this.unclear("Quotes inside of ${…} are hard to read.", start, this.at + 1);
    if (op === ":" && !/^\s*\d+(:\d+)?$/.test(this.s.slice(from, this.at))) throw this.unclear("Calculations with names in them can start programs.", start, this.at + 1);
    this.at++;
    return { type: "var", name, quoted, op, word: { parts, quoted: true, from: this.offset + from, to: this.offset + this.at - 1 } };
  }

  /** `$'…'`, which can hide any character: $'\x72m' is rm. */
  private ansi(): string {
    const start = this.at;
    this.at += 2;
    let out = "";
    for (;;) {
      const c = this.s[this.at];
      if (c === undefined) throw this.unclear("This quote does not end.", start);
      this.at++;
      if (c === "'") return out;
      if (c !== "\\") {
        out += c;
        continue;
      }
      const code = /^(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|([0-7]{1,3}))/.exec(this.s.slice(this.at, this.at + 6));
      if (code) {
        const value = code[1] ?? code[2] ? parseInt((code[1] ?? code[2])!, 16) : parseInt(code[3]!, 8);
        if ((value < 0x20 && ![9, 10, 13].includes(value)) || value > 0x7e) throw this.unclear("This hides a character that is not a letter.", this.at - 1, this.at + code[0].length);
        out += String.fromCharCode(value);
        this.at += code[0].length;
      } else {
        const plain = ESCAPES[this.s[this.at] ?? ""];
        if (plain === undefined) throw this.unclear("RunbookAI does not know this escape.", this.at - 1, this.at + 1);
        out += plain;
        this.at++;
      }
    }
  }
}
