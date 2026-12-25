import type { Call } from "../judge";
import type { Level } from "../types";
import { show, start, type Arg } from "../words";

export type Rule = (c: Call) => void;
type Harm = string | [level: Level, says: string, back?: "yes" | "no"];

export interface Known {
  /** Harmless options: "a" is -a, "all" is --all, "n=" takes a value, "color=?" can have one after "=". */
  ok?: string;
  /** Options that do something, and what. Those with a value end with "=". */
  harm?: Record<string, Harm>;
  /** -5 is a number of lines. */
  numbers?: boolean;
  /** Options end at the first word that is none, as for `sudo` and `kubectl exec`. */
  first?: boolean;
  /** Long options have one dash, as for `find` and `terraform`. */
  single?: boolean;
  /** This program can do no harm with any option. */
  any?: boolean;
}

export interface Options {
  has: (...names: string[]) => boolean;
  value: (...names: string[]) => Arg | undefined;
  values: (...names: string[]) => Arg[];
  rest: Arg[];
}

const tables = new WeakMap<Known, Map<string, "flag" | "value" | "maybe">>();
function table(k: Known) {
  let t = tables.get(k);
  if (!t) {
    t = new Map();
    for (const word of `${k.ok ?? ""} ${Object.keys(k.harm ?? {}).join(" ")}`.split(/\s+/).filter(Boolean)) {
      const name = word.replace(/=\??$/, "");
      t.set(`${name.length === 1 || k.single ? "-" : "--"}${name}`, word.endsWith("=?") ? "maybe" : word.endsWith("=") ? "value" : "flag");
    }
    tables.set(k, t);
  }
  return t;
}

/**
 * Splits arguments into options and the rest. An option that is not in the table is "unclear": `sort -o`
 * writes a file, `rg --pre` starts a program, and nobody can keep a list of all such surprises.
 */
export function options(c: Call, k: Known, args = c.args): Options {
  const found: { name: string; value: Arg | null }[] = [];
  const rest: Arg[] = [];
  const t = table(k);
  const harms = new Map(Object.entries(k.harm ?? {}).map(([name, harm]) => [name.replace(/=\??$/, ""), harm]));
  const add = (name: string, place: Arg, value: Arg | null) => {
    found.push({ name: name.replace(/^--?/, ""), value });
    const harm = harms.get(name.replace(/^--?/, ""));
    if (harm === undefined) return;
    const [level, says, back] = typeof harm === "string" ? (["change", harm] as const) : harm;
    c.judge.mark({ from: place.from, to: value?.to ?? place.to }, level, says, back);
  };
  const odd = (a: Arg, name: string) => {
    if (!k.any) c.judge.mark(a, "unclear", `RunbookAI does not know what ${c.name} does with ${name}.`);
  };
  const part = (a: Arg, shape: string): Arg => ({ ...a, shape, text: a.text === null ? null : shape, loose: false });

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const text = start(a);
    if (a.text === "--") {
      rest.push(...args.slice(i + 1));
      break;
    }
    if (a.loose && !k.any) c.judge.mark(a, "unclear", `${show(a)} is not known before, and could turn into an option for ${c.name}.`);
    if (!text.startsWith("-") || a.text === "-") {
      if (k.first) {
        rest.push(...args.slice(i));
        break;
      }
      rest.push(a);
      continue;
    }
    if (k.numbers && /^-\d+$/.test(text) && a.text !== null) continue;
    const next = () => {
      const value = args[++i];
      if (!value) c.judge.mark(a, "unclear", `Something is missing after ${show(a)}.`);
      return value ?? null;
    };
    if (text.startsWith("--") || k.single) {
      const name = /^[^=]*/.exec(text)![0];
      const equals = text.length > name.length;
      const kind = t.get(name);
      if (kind === undefined || (kind === "flag" && equals) || (!equals && a.text === null)) odd(a, name);
      else if (equals) add(name, a, part(a, a.shape.slice(name.length + 1)));
      else add(name, a, kind === "value" ? next() : null);
      continue;
    }
    for (let at = 1; at < a.shape.length; at++) {
      const name = `-${a.shape[at]}`;
      const kind = t.get(name);
      if (kind === undefined) {
        odd(a, name.includes("\0") ? "an unknown option" : name);
        break;
      }
      if (kind === "flag") add(name, a, null);
      else {
        const joined = a.shape.slice(at + 1);
        add(name, a, joined ? part(a, joined) : kind === "value" ? next() : null);
        break;
      }
    }
  }
  const names = (all: string[]) => found.filter((f) => all.includes(f.name));
  return {
    has: (...all) => names(all).length > 0,
    value: (...all) => names(all).at(-1)?.value ?? undefined,
    values: (...all) => names(all).flatMap((f) => (f.value ? [f.value] : [])),
    rest,
  };
}

/** A program that only looks. `files`: which of its words are files that it shows. */
export function looks(says: string, k: Known, files: "all" | "none" | "but first" = "none", then?: (c: Call, o: Options) => void): Rule {
  return (c) => {
    const o = options(c, k);
    c.judge.mark(c, "look", says);
    if (files !== "none") for (const a of files === "all" ? o.rest : o.rest.slice(1)) c.judge.reads(a);
    then?.(c, o);
  };
}

export const changes =
  (says: string | ((c: Call) => string), back?: "yes" | "no"): Rule =>
  (c) =>
    c.judge.mark(c, "change", typeof says === "string" ? says : says(c), back);

/** The words that are no options, for a sentence. */
export const names = (args: Arg[], most = 3): string => {
  const words = args.filter((a) => !a.shape.startsWith("-")).map(show);
  return words.length > most ? `${words.slice(0, most).join(", ")} and ${words.length - most} more` : words.join(", ");
};

export const isHelp = (c: Call): boolean => c.args.length === 1 && /^(--help|--version)$/.test(c.args[0]!.text ?? "");
