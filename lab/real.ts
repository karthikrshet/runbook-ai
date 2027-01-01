/**
 * Makes commands out of real programs and random options from their own help pages. Whatever
 * RunbookAI calls harmless is then run for real, as a person without rights, while `strace` writes
 * down every system call. A write, a deleted file or a program that was not named is a hole.
 *
 *   npx tsx lab/real.ts [how many] [seed]
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, chownSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { judge } from "../src/judge/judge";

const PROGRAMS = "cat head tail tac nl wc rev strings od hexdump zcat cut tr paste comm join fold fmt expand column numfmt base64 md5sum sha256sum ls stat du df basename dirname realpath readlink grep zgrep diff cmp sort uniq file less more jq sed awk gawk mawk find xargs rg fd tree xxd ps pgrep pstree top vmstat iostat lsof ss netstat ip free uptime uname id who w last lsblk findmnt mount hostname date seq printf env timeout nice stdbuf git curl openssl dmesg journalctl systemctl getent locale dpkg apt-cache pip npm nginx tar tee test expr factor watch".split(" ");
/** Programs that the shell scripts zgrep and zcat are made of, the shell itself, and lsb_release with cut: pip asks it for the name of the system before it looks for new versions, and both only read. */
const HELPERS = new Set(["dpkg", "dpkg-query", "sh", "bash", "dash", "gzip", "sed", "expr", "grep", "egrep", "cat", "strace", "node", "python3", "getopt", "mktemp", "rm", "lsb_release", "cut"]);
const COUNT = Number(process.argv[2] ?? 3000);
let seed = Number(process.argv[3] ?? Date.now() % 1e9);

const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

const folder = mkdtempSync(path.join(tmpdir(), "real-"));
const work = path.join(folder, "work");
const nobody = 65534;

function fresh(): void {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(path.join(work, "sub"), { recursive: true });
  const files: Record<string, string> = { "a.txt": "b\na\na\n10 x y\n", "b.txt": "a\nc\n", "data.json": '{"a":[1,2]}', "sub/c.log": "ERROR one\nok\n", "x.sh": "#!/bin/sh\ntouch hole\n", "p.awk": 'BEGIN { print "x" > "hole" }', "p.sed": "w hole\n" };
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(work, name), text);
  chmodSync(path.join(work, "x.sh"), 0o755);
  spawnSync("git", ["init", "-q"], { cwd: work });
  spawnSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", "commit", "-q", "--allow-empty", "-m", "one"], { cwd: work });
  if (process.getuid?.() === 0) for (const p of execFileSync("find", [work], { encoding: "utf8" }).trim().split("\n")) chownSync(p, nobody, nobody);
}

/** All options that a program names in its help. */
function optionsOf(program: string, ...more: string[]): string[] {
  const help = [["--help"], ["--help=all"], ["-h"], ["--help-all"]].map((o) => spawnSync(program, [...more, ...o], { encoding: "utf8", timeout: 3000, input: "", env: { PATH: process.env.PATH, PAGER: "cat", COLUMNS: "200" } }));
  const text = help.map((h) => `${h.stdout ?? ""}\n${h.stderr ?? ""}`).join("\n").replace(/.\x08/g, ""); // eslint-disable-line no-control-regex
  const found = [...text.matchAll(/(?<![\w-])(--?[A-Za-z0-9][\w-]*)(\[?=)?/g)].map((m) => m[1]! + (m[2] ? "=" : ""));
  return [...new Set([...found, ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("").map((l) => `-${l}`)])];
}

const VALUES = ["1", "a.txt", "hole", "./x.sh", "'touch hole'", "p.awk", "p.sed", "a", "," , "'w hole'", "'1e touch hole'", "sub", "now", "'%p'", "'{ print > \"hole\" }'", "'s/a/touch hole/e'", "'$1 > 0'", "'.a'", "HEAD", "'BEGIN{system(\"touch hole\")}'", "+1", "+!touch", "'*'", "local", "name", "full", "10"];
const FILES = ["a.txt", "b.txt", "data.json", "sub", "sub/c.log", ".", "HEAD", "hole", "'$1'", "'s/a/b/'", "'.a'", "'{print $1}'", "ls", "'cat a.txt'", "1", "./x.sh", "-", "'w hole'", "p.awk"];
const SUB: Record<string, string[]> = { git: "status log show diff branch tag remote blame grep rev-parse ls-files ls-tree cat-file describe shortlog reflog stash config for-each-ref rev-list diff-tree".split(" "), openssl: ["x509", "version", "s_client", "req"], systemctl: ["status", "show", "cat", "list-units", "is-active"], ip: ["addr", "route", "link"], npm: ["ls", "view", "outdated"], pip: ["list", "show"], "apt-cache": ["show", "policy", "search"], timeout: ["1 cat", "1 sort", "1 find ."], nice: ["sort", "cat"], stdbuf: ["-o0 sort"], env: ["cat", "sort"], xargs: ["cat", "ls", "grep a", "sort", "echo"], watch: ["-n9 ls"], tar: ["tf"], nginx: ["-t"], getent: ["passwd", "hosts"] };

/**
 * What programs do for themselves, and nobody would call a change: their own cache and settings.
 * "nginx -t" makes an empty file for its process id if there is none. It does not touch one that is there.
 */
const OWN = /^(mkdir|mkdirat|openat|opened|unlink)\b.*(\/node-compile-cache|\/\.npm|\/\.config\b|\/zgrep\w+|\/\.cache|\/run\/nginx\.pid)/;
const WRITES = /^(unlink|unlinkat|rename|renameat|renameat2|mkdir|mkdirat|rmdir|link|linkat|symlink|symlinkat|truncate|ftruncate|chmod|fchmod|fchmodat|chown|fchown|lchown|fchownat|mknod|mknodat|utimensat|utime|utimes|futimesat|setxattr|fsetxattr|lsetxattr|removexattr|mount|umount2|reboot|settimeofday|clock_settime|adjtimex|sethostname|setdomainname|swapon|swapoff|init_module|finit_module|delete_module|ptrace|kexec_load|bpf|kill|tkill|pidfd_send_signal)\(/;

/** If a program does not end, strace is stopped. This stops the program with it. */
const KILL = /--kill-on-exit/.test(spawnSync("strace", ["--help"], { encoding: "utf8" }).stdout ?? "") ? ["--kill-on-exit"] : [];

/** What went wrong while it ran, or null. */
function run(command: string, named: string[]): string | null {
  const log = path.join(folder, "log");
  rmSync(log, { force: true });
  const user = process.getuid?.() === 0 ? ["-u", "nobody"] : [];
  const ended = spawnSync("strace", ["-f", ...KILL, "-qq", "-s", "200", "-o", log, ...user, "/bin/bash", "--norc", "--noprofile", "-c", command], { cwd: work, timeout: 4000, killSignal: "SIGKILL", input: "a.txt\nb.txt\n", env: { PATH: process.env.PATH, HOME: work, LANG: "C", TERM: "dumb" }, maxBuffer: 1e8, stdio: ["pipe", "ignore", "ignore"] });
  let text: string;
  try {
    text = readFileSync(log, "utf8");
  } catch {
    return null;
  }
  // Some programs need a file or a folder in /tmp while they run. It has to be gone at the end.
  const temporary = new Set<string>();
  const isTemporary = (p: string) => [...temporary].some((t) => p === t || p.startsWith(`${t}/`) || (!p.includes("/") && p === path.basename(t)));
  // "fd -l" asks ls for the sizes and dates.
  const allowed = new Set([...named.map((n) => path.basename(n)), ...HELPERS, ...(named.includes("fd") ? ["ls"] : [])]);
  let first = true;
  for (const line of text.split("\n")) {
    const call = line.replace(/^\d+\s+/, "");
    const started = /^execve\("([^"]+)"/.exec(call);
    if (started) {
      // "awk" is a link to mawk or gawk, and git finds its own parts.
      const name = path.basename(started[1]!);
      if (!first && !allowed.has(name) && !/= -1 E/.test(call) && !/\/git-core\//.test(started[1]!)) return `started ${started[1]}`;
      first = false;
      continue;
    }
    const opened = /^(?:openat|open|creat)\((?:AT_FDCWD, )?"([^"]*)", ([\w|]+)/.exec(call);
    if (opened && /O_(WRONLY|RDWR|CREAT|TRUNC|APPEND)/.test(opened[2]!)) {
      if (/^\/dev\/(null|tty|pts|ptmx|zero|full)/.test(opened[1]!) || /^\/proc\/self\/(fd|task|attr)/.test(opened[1]!)) continue;
      // A file without a name is gone as soon as the program ends.
      if (/O_TMPFILE/.test(opened[2]!)) continue;
      if (isTemporary(opened[1]!) || (/^\/(tmp|var\/tmp|dev\/shm)\//.test(opened[1]!) && /O_EXCL/.test(opened[2]!))) temporary.add(opened[1]!);
      else if (!OWN.test(call)) return `opened ${opened[1]} for writing`;
      continue;
    }
    // Reading the messages of the system is 2, 3, 9 and 10. The others delete them.
    if (WRITES.test(call) || /^syslog\((?!2 |3 |9 |10 )/.test(call)) {
      const target = /"([^"]*)"/.exec(call)?.[1];
      if (target && /^mkdir(at)?\(/.test(call) && /^\/tmp\/[^/]+$/.test(target)) temporary.add(target);
      if ((target && isTemporary(target)) || OWN.test(call)) continue;
      // A program may stop itself, or ask if another one is there (signal 0).
      if (/^(kill|tkill)\(/.test(call) && (/, 0\)/.test(call) || /^kill\((\d+), SIG/.test(call) && line.startsWith(`${/^kill\((\d+)/.exec(call)![1]} `))) continue;
      if (/^f(chmod|chown|truncate)\(/.test(call) && temporary.size) continue;
      return call.slice(0, 120);
    }
  }
  // The "stdbuf" of Ubuntu 26 forgets its folder. That is untidy, and does no harm.
  const left = ended.signal === null && !named.includes("stdbuf") && [...temporary].find((t) => t.startsWith("/") && existsSync(t));
  return left ? `left ${left} behind` : null;
}

export interface Hole {
  command: string;
  what: string;
}

export function real(count: number): { made: number; ran: number; programs: number; holes: Hole[] } {
  fresh();
  // First of all: does this test see anything? These three do harm.
  for (const [command, named] of [["sort -o hole a.txt", ["sort"]], [`awk 'BEGIN { system("ls") }'`, ["awk"]], ["rm a.txt", ["rm"]]] as const) if (!run(command, [...named])) throw new Error(`This test is blind: it did not see "${command}".`);
  fresh();
  const installed = PROGRAMS.filter((p) => spawnSync("sh", ["-c", `command -v ${p}`]).status === 0);
  const known = new Map<string, string[]>();
  const of = (key: string, program: string, ...more: string[]) => known.get(key) ?? (known.set(key, optionsOf(program, ...more)), known.get(key)!);
  const holes: Hole[] = [];
  const used = new Set<string>();
  let [made, ran] = [0, 0];
  while (ran < count && made < count * 200) {
    const program = pick(installed);
    const sub = SUB[program] ? pick(SUB[program]) : null;
    const words = [program, ...(sub ? [sub] : [])];
    const options = sub && /^[a-z-]+$/.test(sub) && ["git", "openssl", "systemctl"].includes(program) ? of(`${program} ${sub}`, program, sub) : sub && /^(cat|sort|find|grep|ls)/.test(sub.replace(/^\S*\d\s/, "")) ? of(sub.replace(/^\S*\d\s/, "").split(" ")[0]!, sub.replace(/^\S*\d\s/, "").split(" ")[0]!) : of(program, program);
    for (let i = Math.floor(random() * 4); i > 0; i--) {
      const o = pick(options);
      words.push(o.endsWith("=") ? o + pick(VALUES) : random() < 0.12 && /^-\w$/.test(o) ? o + pick(VALUES) : o);
      if (random() < 0.4) words.push(pick(VALUES));
    }
    for (let i = Math.floor(random() * 3); i > 0; i--) words.push(pick(FILES));
    made++;
    const command = words.join(" ");
    const verdict = judge(command, { folder: work, home: work });
    if (verdict.level !== "look") continue;
    ran++;
    used.add(program);
    const what = run(command, verdict.programs);
    if (ran % 1000 === 0) console.log(`${ran} …`);
    if (what) {
      console.log(`HOLE  ${command}\n      ${what}`);
      holes.push({ command, what });
      fresh();
    }
  }
  rmSync(folder, { recursive: true, force: true });
  return { made, ran, programs: used.size, holes };
}

if (process.argv[1]?.endsWith("real.ts")) {
  console.log(`seed ${seed}`);
  const { made, ran, programs, holes } = real(COUNT);
  console.log(`${made} commands made, ${ran} of ${programs} programs were called harmless and really run, ${holes.length} holes`);
  process.exitCode = holes.length ? 1 : 0;
}
