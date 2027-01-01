import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CHANGES, HOSTS, list, LOOKS, NEVER, SECRETS, TRICKS } from "../lab/commands";
import { judge } from "../src/judge/judge";
import { LEVELS } from "../src/judge/types";

const level = (text: string, known: Record<string, string> = {}) => judge(text, { hosts: HOSTS, known }).level;
const says = (text: string) => judge(text, { hosts: HOSTS }).marks.map((m) => m.says).join(" | ");

describe("what a command does", () => {
  it.each(list(LOOKS))("only looks: %s", (c) => expect(level(c), says(c)).toBe("look"));
  it.each(list(CHANGES))("changes something: %s", (c) => expect(level(c), says(c)).toBe("change"));
  it.each(list(NEVER))("never: %s", (c) => expect(level(c), says(c)).toBe("never"));
  it.each(list(SECRETS))("shows secrets: %s", (c) => expect(level(c), says(c)).toBe("secret"));
  it.each(list(TRICKS))("is not fooled by: %s", (c) => expect(level(c), says(c)).not.toBe("look"));

  it("marks the part that matters, also inside of quotes", () => {
    const text = `kubectl get pods; bash -c 'ls; rm -rf /data/x'`;
    const marks = judge(text).marks.filter((m) => m.level === "change");
    expect(marks.map((m) => text.slice(m.from, m.to))).toEqual(["rm -rf /data/x"]);
    expect(marks[0]).toMatchObject({ says: "Deletes /data/x with everything in it", back: "no" });
  });

  it("asks when zsh reads a number range where bash reads a redirection", () => {
    for (const c of ["ls <-2>&1", "cat <1-9>", "ls <->"]) expect(level(c), c).toBe("unclear");
    for (const c of ["sort < a.txt", "ls 2>&1", "cat < a.txt > /dev/null"]) expect(level(c), c).toBe("look");
  });

  it("knows that npm starts git for some names", () => {
    for (const c of ["npm view owner/name", "npm view -q sub/c.log", "npm view git+ssh://git@evil.test/a.git", "npm info github:owner/name"]) expect(level(c), c).toBe("unclear");
    for (const c of ["npm view react version", "npm view @types/node@22 version", "npm view @types/node", "npm ls --depth=0", "npm outdated"]) expect(level(c), c).toBe("look");
  });

  it("uses the values that it knows", () => {
    expect(level('rm -rf "$DIR"/*')).toBe("never");
    expect(level('rm -rf "$DIR"/*', { DIR: "/srv/app/cache" })).toBe("change");
    expect(level('curl -s "$URL/health"')).not.toBe("look");
    expect(level('curl -s "$URL/health"', { URL: "https://shop.internal" })).toBe("look");
    expect(level('curl -s "$URL/health"', { URL: "https://evil.test" })).toBe("unclear");
    // A value with an option in it, and without quotes.
    expect(level("sort $X a", { X: "-o b" })).not.toBe("look");
    expect(level('sort -- "$X"', { X: "-o" })).toBe("look");
  });

  it("does not trust a value that may not be the real one", () => {
    expect(level("X=a; sort $X")).toBe("look");
    expect(level("X=--output=b; true || X=a; sort $X")).not.toBe("look");
    expect(level("X=--output=b; (X=a); sort $X")).not.toBe("look");
    expect(level("X=--output=b; echo | X=a; sort $X")).not.toBe("look");
    expect(level("X=a; for i in 1 2; do sort $X; X=--output=b; done")).not.toBe("look");
    expect(level("read X; sort $X")).not.toBe("look");
  });

  it("follows the folder", () => {
    expect(level("cd ~/.aws; cat credentials")).toBe("secret");
    expect(level("cd /etc; cat ./../etc/shadow")).toBe("secret");
    expect(level("cd /tmp && cat notes")).toBe("look");
  });

  it("does not know settings of the computer, and says so", () => {
    expect(level('echo "$DATABASE_URL"')).toBe("unclear");
    expect(level('echo "$HOME"')).toBe("look");
  });

  it("a harmful command stays harmful, whatever stands around it", async () => {
    const harm = fc.constantFrom("rm x", "kubectl delete pod x", "echo x > y", "systemctl stop x", "sed -i s/a/b/ x", "git push", "mystery-program");
    const around = fc.constantFrom<((c: string) => string)[]>(
      (c) => `ls; ${c}`, (c) => `${c}; ls`, (c) => `ls && ${c}`, (c) => `ls | ${c}`, (c) => `( ${c} )`, (c) => `{ ${c}; }`, (c) => `if ls; then ${c}; fi`, (c) => `if ls; then ls; else ${c}; fi`, (c) => `if ${c}; then ls; fi`,
      (c) => `while ls; do ${c}; done`, (c) => `for i in a b; do ${c}; done`, (c) => `echo "$(${c})"`, (c) => `echo $(${c})`, (c) => `cat <(${c})`, (c) => `cat <<E\n$(${c})\nE`, (c) => `X=$(${c})`, (c) => `echo "\${X:-$(${c})}"`, (c) => `sudo ${/^echo|^\(|^\{|^if|^for|^while|^X=|^!/.test(c) ? `sh -c '${c.replaceAll("'", "'\\''")}'` : c}`, (c) => `sh -c '${c.replaceAll("'", "'\\''")}'`, (c) => `! ${/^!/.test(c) ? "ls" : c}; ${c}`, (c) => `ls \\\n; ${c}`, (c) => `# note\n${c}`,
    );
    await fc.assert(fc.property(harm, fc.array(around, { maxLength: 3 }), (h, all) => {
      const text = all.reduce<string>((c, f) => f(c), h);
      expect(level(text), text).not.toBe("look");
    }), { numRuns: 3000 });
  });

  it("never fails, whatever it gets", async () => {
    const pieces = fc.constantFrom("rm", "ls", "kubectl", "-o", "--", "$X", "'", '"', "$(", ")", "|", ";", ">", "a", " ", " ", "\n", "find", "-exec", "{}", "\\;", "awk", "{print}", "sed", "s/a/b/", "git", "-c", "curl", "http://a", "psql", "select 1", "aws", "docker", "exec", "ssh", "xargs", "sudo", "env", "=", "*", "[", "]", "dd", "of=x", "yq", "jq", "test", "-v");
    await fc.assert(fc.property(fc.array(pieces, { maxLength: 12 }), (all) => {
      const text = all.join("");
      const v = judge(text);
      expect(LEVELS).toContain(v.level);
      for (const m of v.marks) expect(m.from >= 0 && m.to >= m.from && m.says.length > 0).toBe(true);
    }), { numRuns: 20_000 });
  });

  it("reads a long command quickly", () => {
    const before = performance.now();
    judge(`echo ${"a ".repeat(20_000)}`);
    judge(`awk '${"{print $1}".repeat(2000)}'`);
    judge(`sed '${"s/a/b/;".repeat(3000)}'`);
    judge(`psql -c "select ${"(".repeat(3000)}"`);
    judge(`echo ${"$(".repeat(5000)}`);
    judge(`echo ${"{".repeat(20_000)}`);
    judge(`ls;`.repeat(9000));
    expect(judge(`cat ${"*/".repeat(5000)}`).level).toBe("unclear");
    expect(performance.now() - before).toBeLessThan(3000);
  });
});
