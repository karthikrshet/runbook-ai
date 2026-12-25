/** Two ways to talk to a language model. Most servers understand one of them. */

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}
export type Turn = { role: "user"; text: string } | { role: "model"; text: string; calls: ToolCall[] } | { role: "tools"; results: { id: string; text: string }[] };
export interface Tool {
  name: string;
  description: string;
  schema: Record<string, unknown>;
}
export type Model = (system: string, turns: Turn[], tools: Tool[]) => Promise<{ text: string; calls: ToolCall[] }>;

type Fetch = typeof fetch;

async function post(send: Fetch, url: string, headers: Record<string, string>, body: unknown): Promise<Record<string, unknown>> {
  for (let i = 0; ; i++) {
    const answer = await send(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
    if (answer.ok) return (await answer.json()) as Record<string, unknown>;
    if ((answer.status === 429 || answer.status >= 500) && i < 3) {
      await new Promise((done) => setTimeout(done, Math.min(30, Number(answer.headers.get("retry-after")) || 2 ** i) * 1000));
      continue;
    }
    throw new Error(`The model answered with an error ${answer.status}: ${(await answer.text()).slice(0, 300)}`);
  }
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return null;
  }
};

export const anthropic =
  (model: string, key: string, url = "https://api.anthropic.com/v1", send: Fetch = fetch): Model =>
  async (system, turns, tools) => {
    const messages = turns.map((t) =>
      t.role === "user"
        ? { role: "user", content: t.text }
        : t.role === "model"
          ? { role: "assistant", content: [...(t.text ? [{ type: "text", text: t.text }] : []), ...t.calls.map((c) => ({ type: "tool_use", id: c.id, name: c.name, input: c.input ?? {} }))] }
          : { role: "user", content: t.results.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: r.text })) },
    );
    const answer = await post(send, `${url}/messages`, { "x-api-key": key, "anthropic-version": "2023-06-01" }, { model, max_tokens: 4096, system, messages, tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })) });
    const parts = (answer.content ?? []) as { type: string; text?: string; id?: string; name?: string; input?: unknown }[];
    return { text: parts.filter((p) => p.type === "text").map((p) => p.text).join("\n"), calls: parts.filter((p) => p.type === "tool_use").map((p) => ({ id: p.id!, name: p.name!, input: p.input })) };
  };

/** OpenAI, and everything that speaks the same: Ollama, vLLM, LM Studio, OpenRouter and so on. */
export const openai =
  (model: string, key: string | undefined, url = "https://api.openai.com/v1", send: Fetch = fetch): Model =>
  async (system, turns, tools) => {
    const messages = [
      { role: "system", content: system },
      ...turns.flatMap((t): unknown[] =>
        t.role === "user"
          ? [{ role: "user", content: t.text }]
          : t.role === "model"
            ? [{ role: "assistant", content: t.text || null, ...(t.calls.length && { tool_calls: t.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) }) }]
            : t.results.map((r) => ({ role: "tool", tool_call_id: r.id, content: r.text })),
      ),
    ];
    const answer = await post(send, `${url}/chat/completions`, key ? { authorization: `Bearer ${key}` } : {}, { model, messages, tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })) });
    const message = ((answer.choices as { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] | undefined) ?? [])[0]?.message;
    return { text: message?.content ?? "", calls: (message?.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, input: parsed(c.function.arguments) })) };
  };

/** "anthropic/NAME", "openai/NAME", or any name together with an address. */
export function choose(name: string, at: string | undefined, env: Record<string, string | undefined>): Model {
  const [, maker, model] = /^(anthropic|openai)\/(.+)$/.exec(name) ?? [];
  if (maker === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) throw new Error("Set ANTHROPIC_API_KEY to use this model.");
    return anthropic(model!, env.ANTHROPIC_API_KEY, at);
  }
  if (at) return openai(model ?? name, env.OPENAI_API_KEY, at.replace(/\/$/, ""));
  if (maker === "openai") {
    if (!env.OPENAI_API_KEY) throw new Error("Set OPENAI_API_KEY to use this model.");
    return openai(model!, env.OPENAI_API_KEY);
  }
  throw new Error('Write the model as anthropic/NAME or openai/NAME. For a model on your own computer, add --at, for example "--at http://localhost:11434/v1".');
}
