import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { Report, Session } from "../engine/session";
import { INPUTS, rules, SAYS, use, type Tool } from "../model/tools";

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/**
 * Gives the gate to another agent over MCP. The agent only gets the address and a token. The
 * commands, the logins and the yes of the human stay in the terminal that started this.
 */
export async function serve(session: Session, options: { port: number; version: string; done: (report: Report) => void }): Promise<{ server: Server; url: string; token: string }> {
  const token = randomBytes(24).toString("base64url");
  const handler = createMcpHandler(() => {
    const mcp = new McpServer({ name: "runbook-ai", version: options.version }, { instructions: rules(session) });
    mcp.registerTool("runbook", { description: "Shows the runbook, and the rules for working with it. Call this first.", inputSchema: z.object({}), annotations: { readOnlyHint: true } }, async () => ({ content: [{ type: "text", text: rules(session) }] }));
    for (const name of Object.keys(INPUTS) as Tool[])
      mcp.registerTool(name, { description: SAYS[name], inputSchema: INPUTS[name], annotations: { readOnlyHint: name === "look", destructiveHint: name === "change" } }, async (input: unknown) => {
        const { text, report } = await use(session, name, input);
        if (report) options.done(report);
        return { content: [{ type: "text" as const, text }], ...(/^(Did not run|Not done|This cannot be read)/.test(text) && { isError: true }) };
      });
    return mcp;
  });
  const answer = toNodeHandler(handler);
  const [host, origin] = [localhostHostValidation(), localhostOriginValidation()];
  const server = createServer((req, res) => {
    if (!host(req, res) || !origin(req, res)) return;
    if (!same(req.headers.authorization ?? "", `Bearer ${token}`)) return void res.writeHead(401, { "content-type": "text/plain" }).end("The token is wrong or missing.\n");
    if (new URL(req.url ?? "/", "http://x").pathname !== "/mcp") return void res.writeHead(404).end();
    void answer(req, res);
  });
  // A human may think for a long time.
  server.requestTimeout = 0;
  await new Promise<void>((ready, fail) => server.once("error", fail).listen(options.port, "127.0.0.1", ready));
  const address = server.address();
  return { server, url: `http://127.0.0.1:${typeof address === "object" ? address!.port : options.port}/mcp`, token };
}
