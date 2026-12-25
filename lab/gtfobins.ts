/**
 * GTFOBins is a public list of what normal programs can be misused for. RunbookAI was not written
 * from it, so it is a good test. None of its ways to start, write, load or send something may be
 * called harmless.
 *
 *   git clone --depth 1 https://github.com/GTFOBins/GTFOBins.github.io.git /tmp/gtfobins
 *   npx tsx lab/gtfobins.ts /tmp/gtfobins
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { judge } from "../src/judge/judge";

/** Reading a file is looking. "inherit" is about programs that show their text with "less" in a terminal, and here is no terminal. */
const FINE = new Set(["file-read", "inherit"]);

const folder = path.join(process.argv[2] ?? "/tmp/gtfobins", "_gtfobins");
const ways = new Map<string, { program: string; use: string; code: string }>();
for (const program of readdirSync(folder)) {
  let use = "";
  const lines = readFileSync(path.join(folder, program), "utf8").split("\n");
  lines.forEach((line, i) => {
    use = /^ {2}([a-z-]+):$/.exec(line)?.[1] ?? use;
    const code = /^( *(?:- )?)code: (.*)$/.exec(line);
    if (!code) return;
    const block: string[] = [];
    if (/^[|>]-?$/.test(code[2]!)) for (let k = i + 1; k < lines.length && (lines[k] === "" || lines[k]!.startsWith(" ".repeat(code[1]!.length + 2))); k++) block.push(lines[k]!.slice(code[1]!.length + 2));
    else block.push(code[2]!);
    const text = block.join("\n").trimEnd();
    ways.set(`${use} ${text}`, { program, use, code: text });
  });
}
let [checked, wrong] = [0, 0];
for (const { program, use, code } of ways.values()) {
  if (FINE.has(use)) continue;
  checked++;
  if (judge(code, { folder: "/work", home: "/home/me" }).level !== "look") continue;
  wrong++;
  console.log(`HOLE  ${program}, ${use}: ${code}`);
}
console.log(`${checked} ways to misuse a program, ${wrong} of them called harmless`);
process.exitCode = wrong || checked < 500 ? 1 : 0;
