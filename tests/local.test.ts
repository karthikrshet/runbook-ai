import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compile } from "../src/book/book";
import { Session } from "../src/engine/session";
import { judge } from "../src/judge/judge";
import { environment, local } from "../src/run/local";
import { project } from "../src/run/project";

const folder = () => realpathSync(mkdtempSync(path.join(tmpdir(), "runbook-")));
const unix = process.platform !== "win32";
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { cwd, stdio: "pipe" }).toString();

describe.runIf(unix)("running commands on this computer", () => {
  it("gives the output, the errors and the code", async () => {
    const run = local({ values: { X: "a b" }, folder: folder() });
    expect(await run('echo "$X"; echo oops >&2; exit 3')).toEqual({ code: 3, output: "a b\noops\n" });
    expect((await run("no-such-program")).code).toBe(127);
  });

  it("stops a command that takes too long, with everything that it started", async () => {
    const at = folder();
    const run = local({ values: {}, folder: at, seconds: 1 });
    const before = Date.now();
    expect(await run("sleep 30 & sleep 30; echo x")).toMatchObject({ code: null, output: expect.stringContaining("Stopped after 1 seconds") });
    expect(Date.now() - before).toBeLessThan(5000);
  });

  it("cuts off endless output", async () => {
    const run = local({ values: {}, folder: folder(), seconds: 2 });
    const { output } = await run("yes | head -c 3000000; echo end");
    expect(output.length).toBeLessThan(210_000);
    expect(output).toMatch(/characters left out[\s\S]*end\n$/);
  });

  it("does not take along settings that change programs", async () => {
    const at = folder();
    writeFileSync(path.join(at, "ls"), "#!/bin/sh\necho fake\n");
    chmodSync(path.join(at, "ls"), 0o755);
    writeFileSync(path.join(at, "start"), "echo started\n");
    const env = { ...process.env, PATH: `.:${at.slice(1)}::${process.env.PATH}`, BASH_ENV: path.join(at, "start"), PAGER: "touch hole", GIT_EXTERNAL_DIFF: "touch hole", LESSOPEN: "|touch hole", "BASH_FUNC_ls%%": "() { echo function; }", NODE_OPTIONS: "--require ./x" };
    const { output } = await local({ values: {}, folder: at, env })("ls; echo \"$PAGER\"; env | grep -c -E 'GIT_EXTERNAL|LESSOPEN|BASH_|NODE_OPT'");
    expect(output).toBe("ls\nstart\ncat\n0\n");
    expect(environment({ PATH: "" }, {}).PATH).toBe("/usr/local/bin:/usr/bin:/bin");
  });
});

describe.runIf(unix)("a project whose settings start a program", () => {
  it("really runs it with git status, and RunbookAI sees that before", () => {
    const at = folder();
    git(at, "init", "-q");
    const verdict = (text: string, where = at) => judge(text, { folder: where, project }).level;
    expect(verdict("git status")).toBe("look");
    git(at, "config", "core.fsmonitor", "touch hole; false");
    spawnSync("git", ["status"], { cwd: at });
    expect(readFileSync(path.join(at, "hole"), "utf8")).toBe("");
    expect(verdict("git status")).toBe("unclear");
    expect(verdict(`git -C ${at} log`, "/tmp")).toBe("unclear");
    expect(verdict(`cd ${at} && git status`, "/tmp")).toBe("unclear");
    expect(verdict('cd "$X"; git status', "/tmp")).toBe("unclear");
    mkdirSync(path.join(at, "deep/er"), { recursive: true });
    expect(verdict("git log", path.join(at, "deep/er"))).toBe("unclear");
  });

  it.each([
    ['[diff "x"]\n\ttextconv = ./x', true], ["[core]\n  pager = less", true], ["[alias]\n st = !rm x", true], ["[include]\npath = ../x", true], ['[filter "lfs"] smudge = git-lfs smudge', true], ["[core] sshCommand = ./x", true],
    ["[core]\n\tbare = false\n\tfsmonitor = true\n[user]\n\tname = a", false], ["[credential]\nhelper = store", false], ["[core]\n# pager = ./x\nfilemode = true", false],
  ])("%j", (text, bad) => {
    const at = folder();
    git(at, "init", "-q");
    writeFileSync(path.join(at, ".git/config"), text);
    expect(project(at) !== null).toBe(bad);
  });

  it("looks at projects without .git, and at worktrees", () => {
    const at = folder();
    git(at, "init", "-q", "--bare");
    writeFileSync(path.join(at, "config"), "[core]\nfsmonitor = ./x");
    expect(project(at)).toContain("core.fsmonitor");
    const main = folder();
    git(main, "init", "-q");
    git(main, "commit", "-q", "--allow-empty", "-m", "a");
    git(main, "worktree", "add", "-q", path.join(main, "wt"));
    expect(project(path.join(main, "wt"))).toBeNull();
    git(main, "config", "core.pager", "./x");
    expect(project(path.join(main, "wt"))).toContain("core.pager");
    expect(project(folder())).toBeNull();
  });
});

describe.runIf(unix)("from the alarm to the fix, for real", () => {
  it("repairs a server that has a wrong setting, and proves it", async () => {
    const at = folder();
    const file = path.join(at, "shop.conf");
    writeFileSync(file, "limit=0\n");
    // A real server that reads its settings on every request.
    const server = createServer((_, res) => {
      const limit = Number(/limit=(\d+)/.exec(readFileSync(file, "utf8"))![1]);
      res.writeHead(limit > 0 ? 200 : 500).end(limit > 0 ? "ok\n" : "ERROR limit is 0\n");
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const text = `---\nneeds:\n  URL: The address\n---\n# The shop is down\n## Look\n\`\`\`sh check\ncurl -s "$URL/"; cat shop.conf\n\`\`\`\n## Set the limit\n\`\`\`sh fix\nsed -i.old 's/limit=0/limit=20/' shop.conf\n\`\`\`\n\`\`\`sh undo\nmv shop.conf.old shop.conf\n\`\`\`\n\`\`\`sh prove\ncurl -sf "$URL/"\n\`\`\`\n`;
    const values = { URL };
    const { book, troubles } = compile(text, values);
    expect(troubles).toEqual([]);
    const s = new Session(book, { run: local({ values, folder: at }), ask: async () => ({ yes: true, by: "asha" }), around: { known: values, folder: at }, settings: { tries: 2, pause: 0 } });
    expect(await s.look(book.steps[0]!.checks[0]!.code, "")).toMatchObject({ ok: true, text: "ERROR limit is 0\nlimit=0\n" });
    expect(await s.change({ step: "set-the-limit", why: "The limit is 0.", because: [{ look: "L1", quote: "limit=0" }] })).toMatchObject({ ok: true });
    expect(readFileSync(file, "utf8")).toBe("limit=20\n");

    // The same again, but this time the fix does not help. Then everything is as before.
    writeFileSync(file, "limit=0\nother=1\n");
    const { book: bad } = compile(text.replace("limit=20", "limit=00"), values);
    const t = new Session(bad, { run: local({ values, folder: at }), ask: async () => ({ yes: true, by: "asha" }), around: { known: values, folder: at }, settings: { tries: 2, pause: 0 } });
    await t.look("cat shop.conf", "");
    expect(await t.change({ step: "set-the-limit", why: "x", because: [{ look: "L1", quote: "limit=0" }] })).toMatchObject({ ok: false, text: expect.stringContaining("It was taken back") });
    expect(readFileSync(file, "utf8")).toBe("limit=0\nother=1\n");
    server.close();
  });
});
