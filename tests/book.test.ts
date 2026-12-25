import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compile, usual } from "../src/book/book";
import built from "../src/demo/runbook";
import { BOOK } from "./helpers";

const troubles = (text: string) => compile(text).troubles.map((t) => `${t.line} ${t.level}: ${t.says}`);
const step = (blocks: string) => `# T\n\n## Look\n\n\`\`\`sh check\nls\n\`\`\`\n\n## Fix\n\n${blocks}`;
const block = (kind: string, code: string) => `\`\`\`sh ${kind}\n${code}\n\`\`\`\n`;

describe("reading a runbook", () => {
  it("finds the steps, the commands and the text", () => {
    const { book, troubles } = compile(BOOK);
    expect(troubles).toEqual([]);
    expect(book.title).toBe("The shop is slow");
    expect(book.steps.map((s) => [s.id, s.checks.length, s.fix?.code ?? null, s.final])).toEqual([["look", 1, null, null], ["restart-it", 0, "systemctl restart shop", null], ["clean-up", 0, "rm -rf /var/cache/shop/tmp", "the files are gone."]]);
  });

  it("reads settings", () => {
    const { book } = compile(`---\nowner: ops\nneeds:\n  URL: The address of the shop\n  NS: The area. Default: shop\nhosts: [a.internal, "*.b.internal"]\n---\n# T\n## 1. One\n${block("check", 'curl -s "$URL/x" https://a.internal/y https://x.b.internal; kubectl get pods -n "$NS"')}`, { URL: "https://shop.internal" });
    expect(book.needs).toEqual({ URL: "The address of the shop", NS: "The area. Default: shop" });
    expect(book.hosts).toEqual(["a.internal", "*.b.internal"]);
    expect(book.steps[0]).toMatchObject({ id: "one", title: "One" });
    expect(book.steps[0]!.checks[0]!.verdict.level).toBe("look");
    expect([usual("x. Default: shop"), usual("x")]).toEqual(["shop", null]);
  });

  it.each([
    ["a check that changes something", `# T\n## One\n${block("check", "ls\nsed -i s/a/b/ app.conf")}`, /^5 wrong: This check changes something: Writes the result into the file/],
    ["a fix without a way back", step(block("fix", "systemctl restart x") + block("prove", "ls")), /^12 wrong: How do you take this back/],
    ["a fix without a proof", step(block("fix", "systemctl restart x") + block("undo", "ls")), /^12 wrong: How do you know that it worked/],
    ["a fix that is never allowed", step(block("fix", "rm -rf /") + block("undo", "ls") + block("prove", "ls")), /^12 wrong: RunbookAI never runs this/],
    ["a proof that changes something", step(block("fix", "systemctl restart x") + block("undo", "ls") + block("prove", "rm x")), /^18 wrong: This proof changes something/],
    ["two fixes in one step", step(block("fix", "systemctl restart x") + block("fix", "systemctl restart y") + block("undo", "ls") + block("prove", "ls")), /two blocks with "fix"/],
    ["a proof without a fix", step(block("prove", "ls")), /no fix in this step/],
    ["a command before the first step", `# T\n${block("check", "ls")}`, /before the first step/],
    ["a block without an end", "# T\n## One\n```sh check\nls", /does not end/],
    ["an empty block", `# T\n## One\n${block("check", "")}`, /empty/],
    ["no steps", "# T\n", /no steps/],
    ["a host that is not one", "---\nhosts: [https://x/]\n---\n# T\n## One\n", /not the name of a computer/],
    ["settings without an end", "---\nneeds:\n", /do not end/],
    ["settings that cannot be read", "---\n??\n---\n# T\n## One\n", /cannot be read/],
  ])("says what is wrong: %s", (_, text, expected) => expect(troubles(text).join("\n")).toMatch(new RegExp(expected.source, "m")));

  it("warns, but goes on", () => {
    expect(troubles(`## One\n\`\`\`sh\nls\n\`\`\`\n${block("check", 'mystery "$NAME"')}`).join("\n")).toMatch(/title is missing[\s\S]*Nobody will run this[\s\S]*does not know the program "mystery"[\s\S]*\$NAME is not set/);
    expect(troubles(`# T\n## One\n${block("check", 'for x in a b; do echo "$x"; done; read -r y < f; echo "$y" \'$z\'')}`)).toEqual([]);
  });

  it.each(readdirSync("runbooks").filter((f) => f.endsWith(".md")))("our own runbook is fine: %s", (file) => expect(troubles(readFileSync(`runbooks/${file}`, "utf8"))).toEqual([]));
  it("the demo has the newest runbook", () => expect(built).toBe(readFileSync("runbooks/checkout-errors.md", "utf8").replace(/\r\n/g, "\n")));
});
