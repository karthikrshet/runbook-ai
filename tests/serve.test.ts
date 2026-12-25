import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { serve } from "../src/cli/serve";
import type { Report } from "../src/engine/session";
import { desk } from "./helpers";

const open: (() => void)[] = [];
afterEach(() => open.splice(0).forEach((f) => f()));

async function started() {
  const d = desk();
  const reports: Report[] = [];
  const s = await serve(d.session, { port: 0, version: "1.0.0", done: (r) => reports.push(r) });
  open.push(() => (s.server.close(), s.server.closeAllConnections()));
  return { ...d, ...s, reports };
}
const status = (url: string, headers: Record<string, string>) => new Promise<number>((done) => request(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers } }, (r) => (r.resume(), done(r.statusCode!))).end('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'));

describe("the gate over MCP", () => {
  it("works with a real client", async () => {
    const s = await started();
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { authorization: `Bearer ${s.token}` } } }));
    open.push(() => void client.close());
    const text = async (name: string, args: Record<string, unknown> = {}) => {
      const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
      return { text: r.content[0]!.text, wrong: r.isError ?? false };
    };
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(["change", "finish", "look", "runbook"]);
    expect((await text("runbook")).text).toContain("# The shop is slow");
    expect((await text("look", { command: "cat status", why: "x" })).text).toContain("slow since 14:02");
    expect(await text("look", { command: "rm status" })).toMatchObject({ wrong: true, text: expect.stringContaining("Did not run") });
    expect(await text("change", { step: "restart-it", why: "slow", because: [{ look: "L1", quote: "invented" }] })).toMatchObject({ wrong: true });
    expect((await text("change", { step: "restart-it", why: "slow", because: [{ look: "L1", quote: "slow since 14:02" }] })).text).toContain("the proof holds");
    expect((await text("finish", { summary: "Done.", claims: [] })).text).toContain("Finished");
    expect(s.ran).toEqual(["cat status", "systemctl restart shop", "grep -q ok status"]);
    expect(s.reports).toHaveLength(1);
  });

  it("lets nobody in without the token, from another page, or under another name", async () => {
    const s = await started();
    const yes = { authorization: `Bearer ${s.token}` };
    expect(await status(s.url, {})).toBe(401);
    expect(await status(s.url, { authorization: "Bearer x" })).toBe(401);
    expect(await status(s.url, { ...yes, origin: "https://evil.test" })).toBe(403);
    expect(await status(s.url, { ...yes, host: "evil.test" })).toBe(403);
    expect(await status(s.url.replace("/mcp", "/other"), yes)).toBe(404);
    expect(s.ran).toEqual([]);
    expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:/);
  });
});
