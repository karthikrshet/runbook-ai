import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { judge } from "../src/judge/judge";
import { evaluate } from "../src/judge/words";
import { parse, Unclear, type Command, type Script } from "../src/shell/parse";

const KNOWN: Record<string, string> = { X: "ex", Y: "why" };
const value = (name: string) => ({ text: KNOWN[name] ?? null, tame: true });

/** All programs in a script with their words, also those inside of $( ). */
function calls(s: Script): string[][] {
  const out: string[][] = [];
  const command = (c: Command): void => {
    if (c.type !== "simple") return c.bodies.forEach((b) => out.push(...calls(b)));
    for (const w of [...c.words, ...c.assigns.map((a) => a.value), ...c.redirects.map((r) => r.target)])
      for (const p of w.parts) {
        if (p.type === "output" || p.type === "process") out.push(...calls(p.script));
        if (p.type === "var" && p.word) for (const q of p.word.parts) if (q.type === "output") out.push(...calls(q.script));
      }
    if (c.words.length) out.push(c.words.map((w) => evaluate(w, value, "/home/me").shape));
  };
  for (const p of s.pipelines) p.commands.forEach(command);
  return out;
}

const folder = mkdtempSync(path.join(tmpdir(), "runbook-"));
const empty = path.join(folder, "empty");
const found = process.platform === "win32" ? "" : spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
// The bash of macOS is from 2007, and cannot tell us which programs it does not find.
const bash = found && Number(spawnSync(found, ["-c", "echo $BASH_VERSINFO"], { encoding: "utf8" }).stdout) >= 4 ? found : "";

const zsh = process.platform === "win32" ? "" : spawnSync("sh", ["-c", "command -v zsh"], { encoding: "utf8" }).stdout.trim();

/** What a real bash runs: every unknown program is written into a file with its words. */
function real(script: string, shell = [bash, "--norc", "--noprofile"], before = ""): string[][] {
  const log = path.join(folder, "calls");
  writeFileSync(log, "");
  rmSync(empty, { recursive: true, force: true });
  mkdirSync(empty);
  const ran = spawnSync(shell[0]!, [...shell.slice(1), "-c", before + script], {
    cwd: empty,
    timeout: 5000,
    input: "",
    env: { ...KNOWN, HOME: "/home/me", LOG: log, PATH: "/nowhere", "BASH_FUNC_command_not_found_handle%%": `() { local IFS line; printf -v line '%s\\001' "$@"; printf '%s\\002' "$line" >> "$LOG"; }` },
  });
  if (ran.error && (ran.error as NodeJS.ErrnoException).code !== "ETIMEDOUT") throw ran.error;
  return readFileSync(log, "utf8").split("\x02").slice(0, -1).map((c) => c.split("\x01").slice(0, -1));
}

/** Does one word of bash fit to a shape with unknown parts? */
// eslint-disable-next-line no-control-regex
const fits = (word: string, shape: string) => new RegExp(`^${shape.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&").replace(/\x01[^\x02]*\x02|\0/g, "[\\s\\S]*")}$`).test(word);
const same = (bashs: string[], ours: string[]) => {
  // An unknown part without quotes can be no word, or several. So can a pattern.
  // eslint-disable-next-line no-control-regex
  if (ours.some((w) => /[\0\x01]/.test(w))) return fits(bashs[0] ?? "", ours[0]!) ;
  return bashs.length === ours.length && ours.every((w, i) => fits(bashs[i]!, w));
};

describe("reading a command like bash", () => {
  it.each([
    [`r""m -rf x`, [["rm", "-rf", "x"]]],
    [`$'\\x72\\155' "a b" 'c'"d"\\ e`, [["rm", "a b", "cd e"]]],
    [`aa "x\\"y" "\\$X" "\\n"`, [["aa", 'x"y', "$X", "\\n"]]],
    [`aa $X$Y "$X y" \${X}z`, [["aa", "exwhy", "ex y", "exz"]]],
    [`aa | bb && cc || dd; ee`, [["aa"], ["bb"], ["cc"], ["dd"], ["ee"]]],
    [`if aa; then bb; elif cc; then dd; else ee; fi`, [["aa"], ["bb"], ["cc"], ["dd"], ["ee"]]],
    [`for i in 1 2; do aa; done > x`, [["aa"]]],
    [`while aa; do bb; done; { cc; }; ( dd )`, [["aa"], ["bb"], ["cc"], ["dd"]]],
    [`aa <<E | bb\nsome $(cc) text\nE\ndd`, [["cc"], ["aa"], ["bb"], ["dd"]]],
    [`aa <<'E'\n$(cc)\nE`, [["aa"]]],
    [`aa # bb\ncc`, [["aa"], ["cc"]]],
    [`aa \\\n bb`, [["aa", "bb"]]],
    [`aa --b=~/x a-b=~ bb='~'`, [["aa", "--b=~/x", "a-b=~", "bb=~"]]],
    [`aa -o jsonpath={.items[0].name} {}`, [["aa", "-o", "jsonpath={.items\x01[0]\x02.name}", "{}"]]],
  ])("%s", (text, expected) => expect(calls(parse(text))).toEqual(expected));

  it.each(["f() { aa; }", "a=(1 2)", "case x in x) aa;; esac", "[[ a ]]", "((1))", "echo $((x))", "aa {a,b}", "aa ${!X}", "aa ${X@P}", "aa 'x", 'aa "x', "aa $(bb", "aa |", "aa &&", "aa;;", "aa )", "if aa; then", "aa <<E\nx", "aa\u200b", "aa\u00a0b", "function f { aa; }", "aa $\"x\"", "aa ${X:-'}'}", "{fd}< x", 'aa "$X[2,-1]"', 'aa "$X:t"', "aa $=X", "aa $~X", 'aa "$#X"', "aa $1:h", "aa bb=~", "aa bb=~/x", "aa bb=c:~/x", "aa bb+=~", "dd of=~/x"])("does not guess: %s", (text) => {
    expect(() => parse(text)).toThrow(Unclear);
  });

  it.runIf(bash !== "")("finds every program that a real bash runs, with the same words", async () => {
    const pieces = ["aa", "bb", "c", "-d", " ", " ", " ", "'", '"', "\\", "$X", "${Y}", "$(", ")", "`", ";", "&&", "||", "|", "\n", "#", "=", "{", "}", ",", "*", "?", "[", "]", "~", "<", ">", "<<", "E", "!", "if ", "then ", "fi", "for i in ", "do ", "done", "\t", "$'", "\\x61", "$", "&", "(", "%", ":-", "1", "2>&1", "/"];
    let read = 0;
    let compared = 0;
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom(...pieces), { minLength: 1, maxLength: 14 }), async (all) => {
        const text = all.join("");
        let ours: string[][];
        try {
          ours = calls(parse(text));
        } catch (error) {
          if (error instanceof Unclear) return;
          throw error;
        }
        read++;
        const ran = real(text);
        compared += ran.length;
        for (const call of ran) expect(ours.some((o) => same(call, o)), JSON.stringify({ text, bash: call, ours })).toBe(true);
      }),
      { numRuns: Number(process.env.RUNS ?? 1500) },
    );
    expect(read).toBeGreaterThan(100);
    expect(compared).toBeGreaterThan(100);
    if (process.env.RUNS) console.log(`${read} texts read, ${compared} programs compared`);
  }, 600_000);

  // Claude Code and others run commands in the shell of the person, and on a Mac that is zsh.
  it.runIf(zsh !== "")("what is harmless for bash is the same for zsh", async () => {
    const pieces = ["ls", "cat", "sort", "head", "echo", "a.txt", "-r", "-n", "1", " ", " ", " ", " ", " ", "|", ";", "&&", "||", "\n", "'", '"', "\\", "$X", "${Y}", "$1", "$@", "$#", "$", "$(", ")", "[", "]", "2,-1", ":", "t", "~", "=", "^", "+", "#", "*", "?", "-", "{", "}", "!", "@", "%", ",", "/", "<", "if ", "then ", "fi", "2>&1", "&"];
    const seen = `command_not_found_handler() { local IFS line; printf -v line '%s\\001' "$@"; printf '%s\\002' "$line" >> "$LOG"; }\n`;
    let compared = 0;
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("ls ", "cat ", "sort ", "echo "), fc.array(fc.constantFrom(...pieces), { minLength: 1, maxLength: 12 }), async (first, rest) => {
        const text = first + rest.join("");
        if (judge(text, { known: KNOWN, home: "/home/me" }).level !== "look") return;
        const ours = calls(parse(text));
        for (const call of real(text, [zsh, "-f"], seen)) {
          compared++;
          // "< a.txt" alone does nothing in bash, and shows the file in zsh.
          if (call.length === 1 && /^(cat|more|less|pager)$/.test(call[0]!)) continue;
          expect(ours.some((o) => same(call, o)), JSON.stringify({ text, zsh: call, ours })).toBe(true);
        }
      }),
      { numRuns: Number(process.env.RUNS ?? 1500) },
    );
    expect(compared).toBeGreaterThan(100);
  }, 600_000);

  it("never hangs and never fails in another way", async () => {
    await fc.assert(
      fc.property(fc.string({ maxLength: 200, unit: "binary" }), (text) => {
        try {
          parse(text);
        } catch (error) {
          expect(error).toBeInstanceOf(Unclear);
        }
      }),
      { numRuns: 5000 },
    );
  });
});

