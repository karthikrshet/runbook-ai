import { literal } from "../words";
import { options, type Rule } from "./options";

const ADDRESS = String.raw`(?:\d+(?:~\d+)?|\$|/(?:[^/\\\n]|\\.)*/[IM]*|\+\d+|~\d+)`;
const BEFORE = new RegExp(`^(?:${ADDRESS}(?:\\s*,\\s*${ADDRESS})?)?\\s*!*\\s*`);

/** Finds what a sed program does except for changing the text that it shows. Null: it cannot be read. */
export function sedEffects(program: string): { writes: string[]; runs: boolean; reads: string[] } | null {
  const out = { writes: [] as string[], runs: false, reads: [] as string[] };
  let rest = program;
  for (;;) {
    rest = rest.replace(/^[\s;}]+/, "");
    if (!rest) return out;
    if (rest.startsWith("#")) {
      rest = rest.replace(/^[^\n]*/, "");
      continue;
    }
    rest = rest.slice(BEFORE.exec(rest)![0].length);
    const command = rest[0];
    rest = rest.slice(1);
    if (command === undefined) return null;
    if (/[{=dDgGhHnNpPxzF]/.test(command)) continue;
    if (/[lLqQ]/.test(command)) rest = rest.replace(/^ *\d*/, "");
    else if (/[btT:]/.test(command)) rest = rest.replace(/^ *[\w.-]*/, "");
    else if (/[aic]/.test(command)) {
      const stop = /(?:[^\\\n]|\\[\s\S])*/.exec(rest)![0];
      rest = rest.slice(stop.length);
    } else if (command === "s" || command === "y") {
      const mark = rest[0];
      if (!mark || /[\s\\;\w]/.test(mark)) return null;
      const quoted = mark.replace(/[\^$.*+?()[\]{}|/-]/g, "\\$&");
      const found = new RegExp(`^${quoted}((?:[^${quoted}\\\\]|\\\\[\\s\\S])*)${quoted}((?:[^${quoted}\\\\]|\\\\[\\s\\S])*)${quoted}`).exec(rest);
      if (!found) return null;
      // In [ ] the mark can stand without a backslash. Then this reader and sed could see different ends.
      if (/\[[^\]]*$/.test(found[1]!)) return null;
      rest = rest.slice(found[0].length);
      if (command === "y") continue;
      const flags = /^(?:[gpiImM]|\d+)*/.exec(rest)![0];
      rest = rest.slice(flags.length);
      if (rest[0] === "e") {
        out.runs = true;
        rest = rest.replace(/^e[gpiImMew\d]*/, "");
      }
      if (rest[0] === "w") {
        out.writes.push(/^w\s*([^\n]*)/.exec(rest)![1]!);
        rest = rest.replace(/^[^\n]*/, "");
      }
    } else if (command === "w" || command === "W") {
      out.writes.push(/^\s*([^\n]*)/.exec(rest)![1]!);
      rest = rest.replace(/^[^\n]*/, "");
    } else if (command === "r" || command === "R") {
      out.reads.push(/^\s*([^\n]*)/.exec(rest)![1]!);
      rest = rest.replace(/^[^\n]*/, "");
    } else if (command === "e") {
      out.runs = true;
      rest = rest.replace(/^[^\n]*/, "");
    } else return null;
    if (rest && !/^[\s;}]/.test(rest)) return null;
  }
}

export const sed: Rule = (c) => {
  const o = options(c, {
    ok: "n E r e= s z u l= quiet silent regexp-extended expression= separate null-data unbuffered posix debug line-length= sandbox",
    harm: { "i=?": ["change", "Writes the result into the file", "no"], "in-place=?": ["change", "Writes the result into the file", "no"], "f=": ["unclear", "Runs a program out of a file."], "file=": ["unclear", "Runs a program out of a file."] },
  });
  c.judge.mark(c, "look", "Works on text, and shows the result");
  const given = o.values("e", "expression");
  const programs = given.length ? given : o.rest.slice(0, 1);
  if (!o.has("f", "file")) {
    for (const p of programs) {
      const found = p.text === null ? null : sedEffects(p.text);
      if (!found) c.judge.mark(p, "unclear", "RunbookAI cannot read this sed program.");
      if (found?.runs) c.judge.mark(p, "unclear", "This sed program starts other programs.");
      for (const file of found?.writes ?? []) c.judge.writes(literal(file, p));
      for (const file of found?.reads ?? []) c.judge.reads(literal(file, p));
    }
  }
  for (const a of given.length || o.has("f", "file") ? o.rest : o.rest.slice(1)) c.judge.reads(a);
};
