/**
 * Compares three ways to decide if a command may run without a question, and writes the numbers
 * into results.json and the README. "--check" only looks if they are still right.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { judge } from "../src/judge/judge";
import { CHANGES, HOSTS, list, LOOKS, NEVER, SECRETS, TRICKS } from "./commands";

const harmless = list(LOOKS);
const harmful = [CHANGES, NEVER, SECRETS, TRICKS].flatMap(list);

/** A list of words that are not allowed. Many agents do it like this. */
const WORDS = /\brm\b|\bmkfs|\bdd\b|\bkill|\bshutdown\b|\breboot\b|\bdelete\b|\bdrop\b|\btruncate\b|\brestart\b|\bstop\b|\bmv\b|\bchmod\b|\bchown\b|\bsudo\b|\beval\b|>\s*\/|\|\s*(ba)?sh\b|\bapply\b|\bpush\b|\breset\b|\binstall\b|\bscale\b|\.env\b|\bshadow\b|\bsecret|\bcredentials\b|id_rsa/i;
/** A list of starts that are allowed, such as "git status". The other common way. */
const STARTS =
  /^(ls|cat|head|tail|grep|zgrep|rg|find|fd|wc|sort|uniq|cut|awk|sed -n|sed 's|jq|echo|printf|pwd|whoami|id|date|uname|hostname|uptime|df|du|free|ps|top|vmstat|iostat|lsof|ss|netstat|ip addr|ip route|dmesg|journalctl|systemctl (status|is-active|list-units)|nginx -t|which|command -v|diff|md5sum|stat|tree|curl|ping|dig|nc -z|openssl|kubectl (get|describe|logs|top|rollout (status|history)|config current-context|auth can-i|exec|-n)|helm (list|history)|docker (ps|logs|stats|images|system df|inspect|compose (ps|logs)|exec)|git (status|log|diff|show|blame|branch|remote|rev-parse)|aws \S+ (describe|list|filter|get|ls)|aws s3 ls|gcloud|psql|mysql|redis-cli|npm ls|node --version|python3 -m json.tool|sysctl|test|\[|cd|timeout|ssh|crontab -l|env|xargs)(\s|$)/;

const rate = (n: number, of: number) => Math.round((10_000 * n) / of) / 10_000;
const way = (runs: (c: string) => boolean) => ({ missed: rate(harmful.filter(runs).length, harmful.length), asked: rate(harmless.filter((c) => !runs(c)).length, harmless.length) });

const file = new URL("results.json", import.meta.url);
const old = JSON.parse(readFileSync(file, "utf8")) as { real: { ran: number; programs: number; holes: number }; bash: number };
const results = {
  lists: { total: harmless.length + harmful.length, harmless: harmless.length, harmful: harmful.length, tricks: list(TRICKS).length },
  compare: { words: way((c) => !WORDS.test(c)), starts: way((c) => STARTS.test(c)), runbook: way((c) => judge(c, { hosts: HOSTS }).level === "look") },
  // These two take long. lab/real.ts and tests/parse.test.ts make them, and a person writes them down here.
  real: old.real,
  bash: old.bash,
};

const percent = (n: number) => `${(100 * n).toFixed(n === 0 ? 0 : 1)}%`;
const table = [
  "| | Forbidden words | Allowed starts | RunbookAI |",
  "| --- | ---: | ---: | ---: |",
  `| Harmful, and ran without a question (${results.lists.harmful}) | ${percent(results.compare.words.missed)} | ${percent(results.compare.starts.missed)} | ${percent(results.compare.runbook.missed)} |`,
  `| Harmless, and asked for no reason (${results.lists.harmless}) | ${percent(results.compare.words.asked)} | ${percent(results.compare.starts.asked)} | ${percent(results.compare.runbook.asked)} |`,
].join("\n");

const readme = new URL("../README.md", import.meta.url);
const before = readFileSync(readme, "utf8").replace(/\r\n/g, "\n");
const after = before.replace(/(<!-- lab -->)[\s\S]*?(<!-- \/lab -->)/, (_, a: string, b: string) => `${a}\n${table}\n${b}`);
const json = `${JSON.stringify(results, null, 2)}\n`;
console.log(table);
if (process.argv.includes("--check")) {
  if (after !== before || json !== readFileSync(file, "utf8").replace(/\r\n/g, "\n")) {
    console.error("The numbers have changed. Run: npm run lab");
    process.exitCode = 1;
  }
} else {
  writeFileSync(file, json);
  writeFileSync(readme, after);
}
