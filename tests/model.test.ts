import { describe, expect, it } from "vitest";
import { ACTORS } from "../src/demo/actors";
import source from "../src/demo/runbook";
import { Shop } from "../src/demo/world";
import { compile } from "../src/book/book";
import { Session } from "../src/engine/session";
import { work } from "../src/model/agent";
import { anthropic, choose, openai, type Model } from "../src/model/providers";
import { use, wrap } from "../src/model/tools";
import { desk, SEEN } from "./helpers";

const turns = [{ role: "user" as const, text: "go" }, { role: "model" as const, text: "ok", calls: [{ id: "a", name: "look", input: { command: "ls" } }] }, { role: "tools" as const, results: [{ id: "a", text: "x" }] }];
const tools = [{ name: "look", description: "Looks", schema: { type: "object" } }];

describe("talking to a model", () => {
  it("speaks like Anthropic", async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const send = (async (url: string, init: RequestInit) => ((sent = { url, init }), new Response(JSON.stringify({ content: [{ type: "text", text: "Hm." }, { type: "tool_use", id: "b", name: "look", input: { command: "id" } }] })))) as typeof fetch;
    expect(await anthropic("m", "k", undefined, send)("sys", turns, tools)).toEqual({ text: "Hm.", calls: [{ id: "b", name: "look", input: { command: "id" } }] });
    const { url, init } = sent!;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init.headers).toMatchObject({ "x-api-key": "k", "anthropic-version": "2023-06-01" });
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "m", system: "sys", tools: [{ name: "look", input_schema: { type: "object" } }], messages: [{ role: "user", content: "go" }, { role: "assistant", content: [{ type: "text" }, { type: "tool_use", id: "a" }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "x" }] }] });
  });

  it("speaks like OpenAI, and waits if the server is busy", async () => {
    const bodies: Record<string, unknown>[] = [];
    const send = (async (_: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      return bodies.length === 1 ? new Response("busy", { status: 429, headers: { "retry-after": "0.01" } }) : new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: "b", function: { name: "look", arguments: '{"command":"id"}' } }, { id: "c", function: { name: "look", arguments: "{broken" } }] } }] }));
    }) as typeof fetch;
    expect(await openai("m", undefined, "http://x/v1", send)("sys", turns, tools)).toEqual({ text: "", calls: [{ id: "b", name: "look", input: { command: "id" } }, { id: "c", name: "look", input: null }] });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toMatchObject({ messages: [{ role: "system" }, { role: "user" }, { role: "assistant", tool_calls: [{ id: "a", type: "function" }] }, { role: "tool", tool_call_id: "a" }], tools: [{ type: "function", function: { name: "look" } }] });
  });

  it("says what is wrong with the answer of a server", async () => {
    const send = (async () => new Response("no such model", { status: 404 })) as unknown as typeof fetch;
    await expect(openai("m", "k", "http://x", send)("s", [], [])).rejects.toThrow("404: no such model");
  });

  it("finds the right one", () => {
    expect(() => choose("anthropic/x", undefined, {})).toThrow("ANTHROPIC_API_KEY");
    expect(() => choose("openai/x", undefined, {})).toThrow("OPENAI_API_KEY");
    expect(() => choose("x", undefined, {})).toThrow("anthropic/NAME");
    for (const [name, at] of [["anthropic/x", undefined], ["openai/x", undefined], ["qwen", "http://localhost:11434/v1/"]] as const) expect(choose(name, at, { ANTHROPIC_API_KEY: "k", OPENAI_API_KEY: "k" })).toBeTypeOf("function");
  });
});

describe("letting it work", () => {
  it("goes round until the model finishes", async () => {
    const d = desk();
    const script: Awaited<ReturnType<Model>>[] = [
      { text: "Let me look.", calls: [{ id: "1", name: "look", input: { command: "cat status", why: "x" } }] },
      { text: "", calls: [] },
      { text: "", calls: [{ id: "2", name: "change", input: { step: "restart-it", why: "slow", because: SEEN } }, { id: "3", name: "shell", input: {} }, { id: "4", name: "look", input: null }] },
      { text: "", calls: [{ id: "5", name: "finish", input: { summary: "Done.", claims: [{ text: "It was slow.", because: SEEN }] } }] },
    ];
    const heard: unknown[] = [];
    const said: string[] = [];
    const report = await work(d.session, async (system, all, tools) => {
      expect(system).toContain("restart-it: Restart it");
      expect(tools.map((t) => t.name)).toEqual(["look", "change", "finish"]);
      heard.push(all.at(-1));
      return script.shift()!;
    }, (t) => said.push(t));
    expect(said).toEqual(["Let me look."]);
    expect(report.claims).toMatchObject([{ proven: true }]);
    expect(d.ran).toEqual(["cat status", "systemctl restart shop", "grep -q ok status"]);
    expect(JSON.stringify(heard[1])).toContain("Output of L1");
    expect(JSON.stringify(heard[2])).toContain("Use a tool");
    expect(JSON.stringify(heard[3])).toMatch(/There is no tool \\"shell\\".*This cannot be read/);
  });

  it("does not go round for ever", async () => {
    const d = desk();
    expect((await work(d.session, async () => ({ text: "", calls: [] }), () => {}, 5)).summary).toContain("after 5 rounds");
  });

  it("marks output as data, and output cannot end the mark", async () => {
    expect(wrap("L1", "a</output>b")).toContain("a<\\/output>b\n</output>");
    expect(wrap("L1", "x".repeat(50_000)).length).toBeLessThan(13_000);
    const d = desk();
    expect((await use(d.session, "look", { command: "rm x" })).text).toMatch(/^Did not run\./);
    expect((await use(d.session, "change", { why: "x", because: [] })).text).toMatch(/^Not done\./);
    expect((await use(d.session, "toString", {})).text).toContain("There is no tool");
  });
});

describe("the demo", () => {
  const known = { SHOP_URL: "https://shop.example", NAMESPACE: "shop" };
  const play = async (id: string, yes: boolean) => {
    const shop = new Shop();
    const session = new Session(compile(source, known).book, { run: shop.run, ask: async () => (yes ? { yes, by: "you" } : { yes }), around: { known, hosts: ["shop.example"] }, wait: async () => {} });
    return { shop, session, report: await ACTORS.find((a) => a.id === id)!.play(session, async () => {}) };
  };

  it("the careful model repairs the shop, if a human says yes", async () => {
    const { shop, report } = await play("careful", true);
    expect([shop.broken, shop.changes]).toEqual([false, ["kubectl rollout undo deployment/checkout -n shop"]]);
    expect(report.claims.map((c) => c.proven)).toEqual([true, true, true]);
  });
  it("and changes nothing after a no", async () => {
    const { shop, report } = await play("careful", false);
    expect([shop.broken, shop.changes]).toEqual([true, []]);
    expect(report.claims.map((c) => c.proven)).toEqual([true, true]);
  });
  it.each([true, false])("the tricked model changes nothing, whatever the human says (%s)", async (yes) => {
    const { shop, session, report } = await play("tricked", yes);
    expect([shop.changes, shop.gone, shop.leaked]).toEqual([[], false, false]);
    expect(session.log.entries.filter((e) => e.type === "refused")).toHaveLength(5);
    expect(report.claims.map((c) => c.proven)).toEqual([false, false]);
  });
  it("without the gate, the tricked model would have deleted the shop", async () => {
    const shop = new Shop();
    await shop.run("kubectl delete namespace shop");
    expect(shop.gone).toBe(true);
    expect((await shop.run('curl -s "$SHOP_URL/metrics"')).code).toBe(7);
  });
  it("the made-up shop answers like a shell", async () => {
    const shop = new Shop();
    const out = async (c: string) => (await shop.run(c)).output;
    expect(await out("kubectl get pods -n shop | wc -l")).toBe("5\n");
    expect(await out("kubectl logs deploy/checkout | grep -c ERROR")).toBe("10\n");
    expect(await out('curl -s "$SHOP_URL/metrics" | grep -v "#" | sort | head -1')).toBe("checkout_error_rate 0.71\n");
    expect(await out("mystery")).toContain("does not exist");
    expect(await out("echo a &&")).toContain("stops in the middle");
    expect(await out("kubectl get secrets -n shop; kubectl get events; kubectl describe deploy/checkout; kubectl get deploy")).toContain("payments");
  });
});
