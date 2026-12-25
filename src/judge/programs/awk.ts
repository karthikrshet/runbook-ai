import { options, type Rule } from "./options";

/** Says what an awk program does except for showing text: writing files and starting programs. */
export function awkEffects(program: string): "look" | "write" | "run" | "secret" | null {
  // Whatever hides in a text or a pattern: better ask once too often.
  if (/\bsystem\b|@|\|&/.test(program)) return "run";
  if (/\bENVIRON\b|\bPROCINFO\b/.test(program)) return "secret";
  // Both can read files that are not named in the command.
  if (/\bgetline\b|\bARGV\b/.test(program)) return null;
  let printing = false;
  let depth = 0;
  let before = "";
  let writes = false;
  for (let i = 0; i < program.length; ) {
    const rest = program.slice(i);
    const space = /^(?:[ \t\r]|\\\n)+/.exec(rest)?.[0];
    if (space) {
      i += space.length;
      continue;
    }
    if (rest[0] === "#") {
      i += /^[^\n]*/.exec(rest)![0].length;
      continue;
    }
    let token: string;
    if (rest[0] === '"') {
      const text = /^"(?:[^"\\\n]|\\[\s\S])*"/.exec(rest)?.[0];
      if (!text) return null;
      token = text;
    } else if (rest[0] === "/") {
      // A pattern or a division? After a value it is a division.
      if (/^(\+\+|--|in|return)$/.test(before)) return null;
      if (/^([\w$.]+|\)|\]|")$/.test(before) && !/^(print|printf|if|while|else|do)$/.test(before)) token = "/";
      else {
        const pattern = /^\/(?:[^/\\\n[]|\\.|\[\^?\]?[^\]\n/]*\])+\//.exec(rest)?.[0];
        if (!pattern || pattern.includes('"')) return null;
        token = pattern;
      }
    } else token = /^(?:[A-Za-z_]\w*|\d[\w.]*|\.\d+|\|\||&&|>=|<=|==|!=|!~|>>|\+\+|--|[+*/%^-]=|[\s\S])/.exec(rest)![0];
    i += token.length;
    if (token === "|") return "run";
    if (token === "print" || token === "printf") [printing, depth] = [true, 0];
    else if (token === ";" || token === "\n" || token === "}" || token === "{") printing = false;
    else if (token === "(") depth++;
    else if (token === ")") depth--;
    else if (printing && depth <= 0 && (token === ">" || token === ">>")) writes = true;
    before = token[0] === '"' ? '"' : token.length > 1 && token[0] === "/" ? ")" : token;
  }
  return writes ? "write" : "look";
}

export const awk: Rule = (c) => {
  const o = options(c, { first: true, ok: "F= v= S P sandbox posix re-interval field-separator= assign=", harm: { "f=": ["unclear", "Runs a program out of a file."], "file=": ["unclear", "Runs a program out of a file."], "i=": ["unclear", "Loads more code out of a file."] } });
  c.judge.mark(c, "look", "Works on text, and shows the result");
  if (o.has("f", "file")) return;
  const [program, ...files] = o.rest;
  const found = program?.text == null ? null : awkEffects(program.text);
  if (program && found === null) c.judge.mark(program, "unclear", "RunbookAI cannot read this awk program.");
  if (program && found === "run") c.judge.mark(program, "unclear", "This awk program starts other programs.");
  if (program && found === "write") c.judge.mark(program, "change", "This awk program writes files.", "no");
  if (program && found === "secret") c.judge.mark(program, "secret", "Reads the settings of the program, and those can have passwords in them.");
  for (const a of files) c.judge.reads(a);
};
