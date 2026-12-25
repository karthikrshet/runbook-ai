import type { Call } from "../judge";
import { show, start } from "../words";
import { changes, isHelp, looks, names, options, type Known, type Rule } from "./options";

const ANY: Known = { any: true };
const nothing: Rule = (c) => c.judge.mark(c, "look", "Changes nothing");
const NAME = /^[A-Za-z_]\w*$/;

const setter: Rule = (c) => {
  if (!c.args.length || c.args.some((a) => /^-[a-z]*p/.test(a.text ?? ""))) return c.judge.mark(c, "secret", "Shows variables, and those can have passwords in them.");
  c.judge.mark(c, "look", "Sets variables");
  for (const a of c.args) {
    if (/^-[xr]$/.test(a.text ?? "")) continue;
    const text = start(a);
    const [name] = text.split("=", 1);
    if (a.loose || !NAME.test(name!)) {
      c.judge.mark(a, "unclear", `RunbookAI does not read ${c.name} ${show(a)}.`);
      continue;
    }
    c.judge.special(a, name!);
    const value = a.text !== null && text.includes("=") ? a.text.slice(name!.length + 1) : null;
    c.judge.set(name!, { text: value, tame: value !== null && /^[^\s*?[\\-][^\s*?[\\]*$/.test(value) });
  }
};

/** Programs that only start another one. `values` are options with a value, before the other program. */
const starts =
  (k: Known, skip = 0, says?: string): Rule =>
  (c) => {
    const o = options(c, { ...k, first: true });
    if (says) c.judge.mark(c.head, "look", says);
    c.judge.run(o.rest.slice(skip), { from: o.rest[skip]?.from ?? c.from, to: c.to }, c.input);
  };

const env: Rule = (c) => {
  const o = options(c, { first: true, ok: "i 0 u= ignore-environment null unset=", harm: { "S=": ["unclear", "Takes a text apart into a new command."], "split-string=": ["unclear", "Takes a text apart into a new command."], "C=": ["unclear", "Goes to another folder first."] } });
  let i = 0;
  for (; i < o.rest.length && /^[^=\0\x01]+=/.test(o.rest[i]!.shape); i++) { // eslint-disable-line no-control-regex
    const name = start(o.rest[i]!).split("=", 1)[0]!;
    if (!/^(LC_[A-Z]+|LANG|TZ|NO_COLOR|TERM|COLUMNS)$/.test(name)) c.judge.mark(o.rest[i]!, "unclear", `The setting ${name} can change what the program does.`);
  }
  if (i < o.rest.length) c.judge.run(o.rest.slice(i), { from: o.rest[i]!.from, to: c.to }, c.input);
  else if (!o.has("i")) c.judge.mark(c, "secret", "Shows all settings, and those often have passwords in them.");
};

const printenv: Rule = (c) => {
  const names = c.args.filter((a) => !a.shape.startsWith("-"));
  const plain = names.length > 0 && names.every((a) => /^(PATH|HOME|USER|PWD|LANG|TERM|SHELL|HOSTNAME|TZ|LC_[A-Z]+)$/.test(a.text ?? ""));
  if (plain) c.judge.mark(c, "look", `Shows the setting ${names.map(show).join(", ")}`);
  else c.judge.mark(c, "secret", "Shows settings, and those often have passwords in them.");
};

const sudo: Rule = (c) => {
  const o = options(c, { first: true, ok: "n S u= g= H E k non-interactive user= group= set-home preserve-env=?", harm: { i: ["unclear", "Opens a shell with all rights."], s: ["unclear", "Opens a shell with all rights."] } });
  let i = 0;
  while (i < o.rest.length && /^[A-Za-z_]\w*=/.test(o.rest[i]!.shape)) c.judge.mark(o.rest[i]!, "unclear", `The setting ${start(o.rest[i++]!).split("=", 1)[0]} can change what the program does.`);
  if (o.rest[i]) c.judge.run(o.rest.slice(i), { from: o.rest[i]!.from, to: c.to }, c.input);
  else c.judge.mark(c, "unclear", "Opens a shell with all rights.");
};

/** sh, bash and so on */
const shell: Rule = (c) => {
  const [first, second] = c.args;
  if (/^-[eux]*c$/.test(first?.text ?? "") && second) {
    c.judge.mark(c.head, "look", "Runs the text after it as a command");
    if (second.text === null && [...c.judge.programs].some((p) => /^(curl|wget)$/.test(p))) return c.judge.mark(c, "never", "Runs what it downloads, before anybody could read it.");
    return c.judge.nested(second);
  }
  if (first?.text === "-n" && c.args.length === 2) return c.judge.mark(c, "look", "Checks a script for typing errors, and does not run it");
  if (first?.shape === "\0" && [...c.judge.programs].some((p) => /^(curl|wget)$/.test(p))) return c.judge.mark(c, "never", "Runs what it downloads, before anybody could read it.");
  if (c.input.kind === "text" && c.args.every((a) => /^-[eux]+$|^-s$/.test(a.text ?? ""))) return c.judge.nested({ text: c.input.text, shape: c.input.text, loose: false, from: c.from, to: c.to });
  const script = c.args.find((a) => !a.shape.startsWith("-"));
  c.judge.mark(c, "unclear", script ? `Runs the script ${show(script)}. RunbookAI does not see what is in it.` : "Opens a shell.");
};

const code =
  (language: string): Rule =>
  (c) => {
    if (isHelp(c) || /^-(V|v)$/.test(c.args[0]?.text ?? "")) return c.judge.mark(c, "look", "Shows the version");
    if (language === "Python" && c.args[0]?.text === "-m" && c.args[1]?.text === "json.tool" && c.args.length <= 3 && !c.args[2]?.shape.startsWith("-")) {
      if (c.args[2]) c.judge.reads(c.args[2]);
      return c.judge.mark(c, "look", "Reads JSON");
    }
    c.judge.mark(c, "unclear", `Runs a ${language} program, and that can do anything.`);
  };

const ssh: Rule = (c) => {
  const o = options(c, { first: true, ok: "p= l= i= 4 6 q T t v C n x a", harm: { "o=": ["look", "Sets something for the connection"], "F=": ["unclear", "Takes the settings from another file."], "J=": ["unclear", "Goes over another computer."] } });
  for (const a of o.values("o")) if (!/^(BatchMode|ConnectTimeout|ServerAliveInterval|ServerAliveCountMax|LogLevel|RequestTTY)=\w+$/.test(a.text ?? "")) c.judge.mark(a, "unclear", `The setting ${show(a)} can start a program or switch off a check.`);
  const [where, ...command] = o.rest;
  if (!where) return c.judge.mark(c, "unclear", "It does not say where to.");
  c.judge.contact(where, where.text === null ? where : where.text.replace(/^.*@/, ""), false);
  if (!command.length) return c.judge.mark(c, "unclear", "Opens a shell on another computer.");
  if (command.some((a) => a.text === null)) return c.judge.mark(c, "unclear", "What it runs on the other computer is not known before.");
  const one = command[0]!;
  c.judge.mark({ from: c.from, to: where.to }, "look", `Goes to ${show(where)}`);
  // The other side puts all words together with spaces, and reads them again.
  c.judge.nested(command.length === 1 ? one : { ...one, text: command.map((a) => a.text).join(" "), to: command.at(-1)!.to }, true);
};

export const SHELL: Record<string, Rule> = {
  ":": nothing, true: nothing, false: nothing, exit: nothing, return: nothing, break: nothing, continue: nothing, wait: (c) => (c.args.every((a) => /^(-n|-f|%[\w+-]*|\d+)$/.test(a.text ?? "") || (a.text === null && !a.loose)) ? nothing(c) : c.judge.mark(c, "unclear", "This can set a variable.")), sleep: looks("Waits", ANY),
  echo: looks("Shows a text", ANY), pwd: looks("Shows the folder", ANY), type: looks("Shows where a program is", ANY), which: looks("Shows where a program is", ANY), whereis: looks("Shows where a program is", ANY),
  printf: (c) => (c.args[0]?.shape.startsWith("-v") || c.args[0]?.loose ? c.judge.mark(c, "unclear", "This can set a variable.") : c.judge.mark(c, "look", "Shows a text")),
  seq: looks("Counts", ANY), expr: looks("Calculates", ANY), factor: looks("Calculates", ANY), bc: looks("Calculates", { ok: "l q s mathlib quiet scale=" }, "all"),
  test: (c) => (c.args.some((a) => a.text === "-v" || a.text === "-R" || (a.loose && a.shape === "\0")) && c.args.some((a) => a.text === "-v" || a.text === "-R") ? c.judge.mark(c, "unclear", "This can start a program.") : c.judge.mark(c, "look", "Compares")),
  cd: (c) => {
    const to = c.args.filter((a) => a.text !== "--")[0];
    c.judge.mark(c, "look", `Goes to the folder ${to ? show(to) : "of the person"}`);
    c.judge.folder = to ? c.judge.path(to) : c.judge.around.home;
  },
  read: (c) => {
    const o = options(c, { ok: "r s d= n= N= t= p= u=" });
    c.judge.mark(c, "look", "Reads a line");
    for (const a of o.rest) if (!NAME.test(a.text ?? "")) c.judge.mark(a, "unclear", `RunbookAI does not read ${c.name} ${show(a)}.`);
    for (const a of o.rest) if (a.text) {
      c.judge.special(a, a.text);
      c.judge.set(a.text, { text: null, tame: false });
    }
  },
  set: (c) => (c.args.every((a) => /^[-+](e|u|x|o|eu|ex|ux|eux|euo|euxo|f|pipefail)$|^(pipefail|errexit|nounset|noglob|xtrace)$/.test(a.text ?? "")) && c.args.length ? c.judge.mark(c, "look", "Sets how the shell treats errors") : c.args.length ? c.judge.mark(c, "unclear", "This changes how the shell works.") : c.judge.mark(c, "secret", "Shows all variables, and those can have passwords in them.")),
  export: setter, local: setter, readonly: setter, declare: setter, typeset: setter,
  unset: (c) => c.args.forEach((a) => (NAME.test(a.text ?? "") ? (c.judge.special(a, a.text!), c.judge.set(a.text!, { text: null, tame: false })) : c.judge.mark(a, "unclear", `RunbookAI does not read unset ${show(a)}.`))),
  command: (c) => (/^-[vV]$/.test(c.args[0]?.text ?? "") ? c.judge.mark(c, "look", "Shows where a program is") : c.args[0]?.shape.startsWith("-") ? c.judge.mark(c, "unclear", "RunbookAI does not know this option.") : c.judge.run(c.args, c, c.input)),
  builtin: (c) => c.judge.run(c.args, c, c.input),
  exec: (c) => (c.args[0]?.shape.startsWith("-") ? c.judge.mark(c, "unclear", "RunbookAI does not know this option.") : c.judge.run(c.args, c, c.input)),
  eval: (c) => {
    if (c.args.every((a) => a.text !== null) && c.args.length) return c.judge.nested({ ...c.args[0]!, text: c.args.map((a) => a.text).join(" "), to: c.args.at(-1)!.to });
    if ([...c.judge.programs].some((p) => /^(curl|wget)$/.test(p))) return c.judge.mark(c, "never", "Runs what it downloads, before anybody could read it.");
    c.judge.mark(c, "unclear", "Runs a text that is not known before.");
  },
  env, printenv, sudo, doas: sudo, sh: shell, bash: shell, dash: shell, zsh: shell, ksh: shell, ash: shell, ssh,
  timeout: starts({ ok: "k= s= v foreground preserve-status kill-after= signal= verbose" }, 1, "Stops after some time"),
  nice: starts({ ok: "n= adjustment=", numbers: true }, 0), ionice: starts({ ok: "c= n= t" }, 0), stdbuf: starts({ ok: "i= o= e= input= output= error=" }, 0), setsid: starts({ ok: "w wait" }, 0), nohup: (c) => (c.judge.mark(c, "unclear", "This goes on running after the command has ended."), c.judge.run(c.args, c, c.input)),
  watch: (c) => {
    const o = options(c, { first: true, ok: "n= d t c g e interval= differences no-title color exec x errexit chgexit" });
    c.judge.mark(c.head, "look", "Repeats a command");
    if (o.has("x", "exec")) return c.judge.run(o.rest, c);
    if (o.rest.some((a) => a.text === null)) return c.judge.mark(c, "unclear", "Runs a text that is not known before.");
    if (o.rest[0]) c.judge.nested(o.rest.length === 1 ? o.rest[0] : { ...o.rest[0], text: o.rest.map((a) => a.text).join(" "), to: o.rest.at(-1)!.to });
  },
  python: code("Python"), python3: code("Python"), node: code("JavaScript"), perl: code("Perl"), ruby: code("Ruby"), php: code("PHP"), deno: code("JavaScript"), bun: code("JavaScript"), lua: code("Lua"), java: code("Java"), go: (c) => c.judge.mark(c, "unclear", "go can run programs that the project names."),
  kill: (c) => (c.args[0]?.text === "-0" || c.args[0]?.text === "-l" ? c.judge.mark(c, "look", "Checks if a program is running") : c.judge.mark(c, "change", `Stops the program ${names(c.args)}`, "no")),
  pkill: changes((c) => `Stops every program with the name ${names(c.args)}`, "no"), killall: changes((c) => `Stops every program with the name ${names(c.args)}`, "no"),
  history: (c) => (c.args.length ? c.judge.mark(c, "change", "Changes the list of old commands", "no") : c.judge.mark(c, "secret", "Shows old commands, and those can have passwords in them.")),
};
SHELL["["] = (c: Call) => (c.args.at(-1)?.text === "]" ? SHELL["test"]!({ ...c, args: c.args.slice(0, -1) }) : c.judge.mark(c, "unclear", 'The "]" is missing.'));
