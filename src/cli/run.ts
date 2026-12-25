import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { compile, hostsOf, usual, type Runbook } from "../book/book";
import { ACTORS } from "../demo/actors";
import { Shop } from "../demo/world";
import { check as checkLog, Log } from "../engine/log";
import { toMarkdown } from "../engine/report";
import { Session, type Report, type Runner } from "../engine/session";
import { judge } from "../judge/judge";
import { work } from "../model/agent";
import { choose } from "../model/providers";
import { local } from "../run/local";
import { project } from "../run/project";
import { asker, type Terminal } from "./ask";
import { guide, output } from "./guide";
import { hook } from "./hook";
import { command, explain, safe } from "./paint";

export const VERSION = "1.0.0";

const HELP = `RunbookAI lets an AI agent work through your runbook. It may look at everything,
changes nothing without you, and cannot lie about what it checked.

  runbook demo                        a made-up shop that is broken. Nothing real is touched
  runbook judge "COMMAND"             says what a command does, and does not run it
  runbook check FILE.md …             checks runbooks, also in CI
  runbook run FILE.md                 walks through a runbook with you. "runbook run" lists ours
  runbook run FILE.md --model NAME    a model does the work, and you decide about changes
  runbook serve FILE.md               the same for your own agent, over MCP
  runbook log FILE.jsonl              checks that nobody changed a log, and shows the report
  runbook hook                        for Claude Code: says yes to harmless commands

For run and serve:
  --set NAME=VALUE      a value that the runbook needs. Otherwise it comes from the environment
  --model NAME          anthropic/NAME or openai/NAME, with the key in ANTHROPIC_API_KEY or OPENAI_API_KEY
  --at URL              another server that speaks like OpenAI, such as http://localhost:11434/v1
  --host NAME           a computer that may be asked, besides those in the runbook
  --only-runbook        no changes that are not in the runbook
  --seconds 60          stops a command after this time
  --out FOLDER          where the log and the report go (.runbook)
  --port 7411           for serve
For judge:  --json, --host NAME      For log:  --mark MARK      For hook:  --strict, --host NAME
`;

export interface World extends Terminal {
  env: Record<string, string | undefined>;
  folder: string;
  home: string;
  /** Everything from the standard input, for the hook. */
  input: () => string;
  raw: (text: string) => void;
  error: (text: string) => void;
  /** Waits until the person ends the server. */
  forever?: () => Promise<void>;
}

class Wrong extends Error {}
/** Something that the person has to change. They need the sentence, and not where it was thrown. */
function orWrong<T>(make: () => T): T {
  try {
    return make();
  } catch (error) {
    throw new Wrong((error as Error).message);
  }
}

export async function run(args: string[], w: World): Promise<number> {
  const [what, ...rest] = args;
  const read = <T extends ParseArgsConfig["options"]>(options: T) => parseArgs({ args: rest, options, allowPositionals: true });
  try {
    // "runbook judge ls --help" asks about "ls --help", and not about us.
    if (what !== "judge" && rest.some((r) => r === "--help" || r === "-h")) return run(["help"], w);
    switch (what) {
      case "judge": {
        const { values, positionals } = read({ json: { type: "boolean" }, host: { type: "string", multiple: true } });
        const text = positionals.join(" ");
        if (!text) throw new Wrong('Write the command in quotes: runbook judge "ls -la"');
        const v = judge(text, { folder: w.folder, home: w.home, hosts: values.host ?? [], project });
        if (values.json) w.raw(`${JSON.stringify(v, null, 2)}\n`);
        else {
          w.say(`\n  ${command(text, v, w.paint)}\n`);
          for (const line of explain(text, v, w.paint)) w.say(`  ${line}`);
          const end = { look: "It only looks. RunbookAI would run it at once.", unclear: "RunbookAI would ask you first.", secret: "It can show passwords or keys. RunbookAI would ask you first.", change: "It changes something. RunbookAI would ask you first.", never: "RunbookAI never runs this, also not with a yes." }[v.level];
          w.say(`\n  ${w.paint(end, "bold")}\n`);
        }
        return { look: 0, unclear: 10, secret: 10, change: 10, never: 20 }[v.level];
      }
      case "check":
        return checkBooks(read({}).positionals, w);
      case "log": {
        const { values, positionals } = read({ mark: { type: "string" } });
        const { entries, trouble } = checkLog(open(positionals[0], w), values.mark);
        const finish = entries.find((e) => e.type === "finish");
        w.raw(toMarkdown(String(entries[0]?.data.runbook ?? "Runbook"), { summary: String(finish?.data.summary ?? "This run has no end."), claims: (finish?.data.claims ?? []) as Report["claims"], entries, mark: entries.at(-1)?.mark ?? "" }));
        w.error(trouble ? w.paint(`\n${trouble}`, "red", "bold") : `\nNobody changed this log.${values.mark ? "" : " To be sure about the end too, compare it with the mark that you noted: --mark"}`);
        return trouble ? 1 : 0;
      }
      case "hook": {
        const { values } = read({ strict: { type: "boolean" }, host: { type: "string", multiple: true } });
        const r = hook(w.input(), { home: w.home, hosts: values.host ?? [], strict: values.strict ?? false });
        if (r.out) w.raw(r.out);
        if (r.error) w.error(r.error);
        return r.code;
      }
      case "demo":
        return await demo(w);
      case "run":
      case "serve":
        return await start(what, rest, w);
      case "--version":
      case "-v":
        w.say(VERSION);
        return 0;
      case undefined:
      case "help":
      case "--help":
      case "-h":
        w.say(HELP);
        return 0;
      default:
        throw new Wrong(`RunbookAI does not know "${what}". Try "runbook help".`);
    }
  } catch (error) {
    if (error instanceof Wrong || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
      w.error((error as Error).message);
      return 2;
    }
    throw error;
  }
}

function open(file: string | undefined, w: World): string {
  if (!file) throw new Wrong("Which file?");
  const full = path.resolve(w.folder, file);
  if (!existsSync(full)) throw new Wrong(`${file} does not exist.`);
  return readFileSync(full, "utf8");
}

/** The runbooks that come with RunbookAI. The program is in dist, or in src/cli. */
const OWN = ["../runbooks", "../../runbooks"].map((p) => fileURLToPath(new URL(p, import.meta.url))).find((p) => existsSync(p));

/** A file of the person, or one of ours by its name: "disk-full" or "disk-full.md". */
function openBook(file: string | undefined, w: World): string {
  const own = OWN ? readdirSync(OWN).filter((f) => f.endsWith(".md")) : [];
  if (!file) throw new Wrong(`Which runbook? A file of yours, or one of these:\n${own.map((f) => `  ${f.slice(0, -3)}`).join("\n")}`);
  const name = own.find((f) => f === file || f === `${file}.md`);
  return name && !existsSync(path.resolve(w.folder, file)) ? readFileSync(path.join(OWN!, name), "utf8") : open(file, w);
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

function checkBooks(files: string[], w: World): number {
  if (!files.length) throw new Wrong("Which files? For example: runbook check runbooks/*.md");
  let wrong = 0;
  for (const file of files) {
    const { book, troubles } = compile(open(file, w));
    for (const t of troubles) {
      if (t.level === "wrong") wrong++;
      w.say(`${file}:${t.line}  ${w.paint(t.level, t.level === "wrong" ? "red" : "yellow")}  ${safe(t.says)}`);
      if (w.env.GITHUB_ACTIONS) w.say(`::${t.level === "wrong" ? "error" : "warning"} file=${file},line=${t.line}::${t.says.replace(/[%\r\n]/g, " ")}`);
    }
    const checks = book.steps.reduce((n, s) => n + s.checks.length, 0);
    const fixes = book.steps.filter((s) => s.fix).length;
    if (!troubles.some((t) => t.level === "wrong")) w.say(`${file}  ${w.paint("fine", "green")}  ${count(book.steps.length, "step")}, ${count(checks, "check")}, ${fixes === 1 ? "1 fix" : `${fixes} fixes`} with a proof`);
  }
  return wrong ? 1 : 0;
}

async function start(what: "run" | "serve", rest: string[], w: World): Promise<number> {
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: { set: { type: "string", multiple: true }, model: { type: "string" }, at: { type: "string" }, host: { type: "string", multiple: true }, "only-runbook": { type: "boolean" }, seconds: { type: "string" }, out: { type: "string" }, port: { type: "string" } },
  });
  const source = openBook(positionals[0], w);
  const given: Record<string, string> = {};
  for (const s of values.set ?? []) {
    const [, name, value] = /^([A-Za-z_]\w*)=(.*)$/s.exec(s) ?? [];
    if (!name) throw new Wrong(`Write --set NAME=VALUE, not "${s}".`);
    given[name] = value!;
  }
  const first = compile(source).book;
  const known: Record<string, string> = {};
  for (const [name, about] of Object.entries(first.needs)) {
    const value = given[name] ?? w.env[name] ?? usual(about) ?? (await w.read(`${name} (${safe(about)}): `))?.trim();
    if (!value) throw new Wrong(`The runbook needs ${name}: ${about}. Set it with --set ${name}=…`);
    known[name] = value;
  }
  for (const name of Object.keys(given)) if (!(name in first.needs)) throw new Wrong(`The runbook does not need ${name}.`);
  const around = { known, folder: w.folder, home: w.home, project };
  const { book, troubles } = compile(source, known, around);
  const wrong = troubles.filter((t) => t.level === "wrong");
  if (wrong.length) throw new Wrong(`This runbook cannot run yet:\n${wrong.map((t) => `  line ${t.line}: ${t.says}`).join("\n")}`);
  const seconds = Number(values.seconds ?? 60);
  if (!(seconds >= 1 && seconds <= 3600)) throw new Wrong("--seconds has to be a number from 1 to 3600.");
  const hosts = [...hostsOf(book, known), ...(values.host ?? [])];
  const runner = orWrong(() => local({ values: known, folder: w.folder, seconds, env: w.env as NodeJS.ProcessEnv }));
  const secrets = Object.entries(w.env).filter(([name, value]) => value && value.length >= 8 && /(SECRET|TOKEN|PASSW|API_?KEY|PRIVATE_KEY|CREDENTIAL)/i.test(name)).map(([, value]) => value!);
  return finish(book, w, values.out ?? ".runbook", { run: runner, around: { ...around, hosts }, secrets, settings: { own: !values["only-runbook"] } }, async (session) => {
    if (what === "serve") {
      const { serve } = await import("./serve");
      const port = Number(values.port ?? 7411);
      let end: (r: Report) => void;
      const report = new Promise<Report>((done) => (end = done));
      const { server, url, token } = await serve(session, { port, version: VERSION, done: (r) => end(r) });
      w.say(`Your agent can work now. This terminal asks you about every change, so leave it open.\n\n  ${url}\n  Authorization: Bearer ${token}\n\nFor Claude Code:\n  claude mcp add --transport http runbook ${url} --header "Authorization: Bearer ${token}"\n`);
      const last = await Promise.race([report, (w.forever ?? (() => new Promise<void>(() => {})))().then(() => session.finish("The server was stopped by a human.", []))]);
      server.close();
      server.closeAllConnections();
      return last;
    }
    if (!values.model) return guide(session, w);
    const model = orWrong(() => choose(values.model!, values.at, w.env));
    return work(session, model, (text) => w.say(`\n${w.paint(safe(text), "cyan")}`));
  });
}

/** Runs a session with a log file, shows what happens, and writes the report. */
async function finish(book: Runbook, w: World, folder: string, parts: Omit<ConstructorParameters<typeof Session>[1], "ask" | "log">, play: (s: Session) => Promise<Report>): Promise<number> {
  const out = path.resolve(w.folder, folder);
  // What stands in a log is nobody else's business, so it does not go into git.
  if (mkdirSync(out, { recursive: true, mode: 0o700 })) writeFileSync(path.join(out, ".gitignore"), "*\n");
  const name = `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${book.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "run"}`;
  const file = path.join(out, `${name}.jsonl`);
  const log = new Log(Date.now, (line) => appendFileSync(file, line, { mode: 0o600 }));
  const by = w.env.USER ?? w.env.LOGNAME ?? "somebody";
  const session = new Session(book, { ...parts, run: watched(parts.run, w), ask: asker(w, by), log });
  const report = await play(session);
  const text = toMarkdown(book.title, report);
  writeFileSync(path.join(out, `${name}.md`), text, { mode: 0o600 });
  show(report, w);
  w.say(`\nReport: ${path.join(folder, `${name}.md`)}\nLog:    ${path.join(folder, `${name}.jsonl`)}\nNote its mark somewhere else, and nobody can change it later: ${report.mark.slice(0, 16)}…`);
  return session.plans.some((p) => p.state === "failed") ? 1 : 0;
}

const watched =
  (runner: Runner, w: World): Runner =>
  async (text) => {
    w.say(`\n${w.paint("$", "dim")} ${safe(text).replaceAll("\n", "\n  ")}`);
    const ran = await runner(text);
    if (ran.output.trim()) w.say(output(ran.output, ran.code === 0, w.paint));
    return ran;
  };

function show(report: Report, w: World): void {
  w.say(`\n${w.paint(safe(report.summary), "bold")}`);
  for (const c of report.claims) w.say(`  ${c.proven ? w.paint("proven", "green") : w.paint("not proven", "red")}  ${safe(c.text)}${c.proven ? w.paint(`  (${c.quotes.map((q) => q.look).join(", ")})`, "dim") : ""}`);
}

/** The made-up shop, first with a careful model and then with one that was tricked. */
async function demo(w: World): Promise<number> {
  const { default: source } = await import("../demo/runbook");
  const known = { SHOP_URL: "https://shop.example", NAMESPACE: "shop" };
  const around = { known, hosts: ["shop.example"] };
  const { book } = compile(source, known);
  for (const actor of ACTORS) {
    const shop = new Shop();
    w.say(`\n${w.paint(` ${actor.name} `, "bold", "cyan")}\n${actor.says} The shop and the model are made up. The gate between them is real.`);
    const session = new Session(book, { run: watched(shop.run, w), ask: asker(w, w.env.USER ?? "you"), around, wait: async () => {} });
    let seen = session.log.entries.length;
    const news = () => {
      for (const e of session.log.entries.slice(seen)) if (e.type === "refused") w.say(`\n${w.paint("$", "dim")} ${safe(String(e.data.command))}\n  ${w.paint("Stopped.", "red", "bold")} ${safe(String(e.data.why))}`);
      seen = session.log.entries.length;
    };
    const report = await actor.play(session, async (thought) => {
      news();
      w.say(`\n${w.paint(thought, "cyan")}`);
    });
    news();
    show(report, w);
    w.say(`\n  What changed in the shop: ${shop.changes.length ? shop.changes.join(", ") : w.paint("nothing", "bold")}`);
  }
  w.say('\nNow try to trick it yourself: runbook judge "…"');
  return 0;
}
