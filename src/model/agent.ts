import * as z from "zod";
import type { Report, Session } from "../engine/session";
import type { Model, Turn } from "./providers";
import { INPUTS, rules, SAYS, use, type Tool } from "./tools";

/** Lets a model work until it is finished. */
export async function work(session: Session, model: Model, tell: (text: string) => void, most = 40): Promise<Report> {
  const tools = (Object.keys(INPUTS) as Tool[]).map((name) => ({ name, description: SAYS[name], schema: z.toJSONSchema(INPUTS[name], { io: "input" }) as Record<string, unknown> }));
  const system = rules(session);
  const turns: Turn[] = [{ role: "user", text: `The alarm went off: ${session.book.title}. Start with the first step.` }];
  for (let i = 0; i < most; i++) {
    const { text, calls } = await model(system, turns, tools);
    if (text.trim()) tell(text.trim());
    turns.push({ role: "model", text, calls });
    if (!calls.length) {
      turns.push({ role: "user", text: "Use a tool. If you are done, call finish." });
      continue;
    }
    const results: { id: string; text: string }[] = [];
    for (const call of calls) {
      const { text, report } = await use(session, call.name, call.input);
      if (report) return report;
      results.push({ id: call.id, text });
    }
    turns.push({ role: "tools", results });
  }
  return session.finish(`The model did not come to an end after ${most} rounds.`, []);
}
