import { judge } from "../judge/judge";
import { reasons } from "../engine/session";
import { project } from "../run/project";

/**
 * A hook for Claude Code (PreToolUse). It says yes to commands that surely change nothing, and no
 * to those that should never run. About everything else it says nothing, so your own rules decide.
 * With `strict`, it asks you about everything else.
 */
export function hook(input: string, options: { home: string; hosts: string[]; strict: boolean }): { out: string; code: number; error?: string } {
  const say = (decision: "allow" | "deny" | "ask", why: string) => ({ code: 0, out: JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: `RunbookAI: ${why}` } }) });
  try {
    const call = JSON.parse(input) as { tool_name?: string; tool_input?: { command?: unknown }; cwd?: string };
    if (call.tool_name !== "Bash") return { out: "", code: 0 };
    if (typeof call.tool_input?.command !== "string") throw new Error("there is no command in it");
    const verdict = judge(call.tool_input.command, { folder: call.cwd ?? "/unknown", home: options.home, hosts: options.hosts, project });
    if (verdict.level === "look") return say("allow", "this changes nothing.");
    if (verdict.level === "never") return say("deny", reasons(verdict));
    return options.strict ? say("ask", reasons(verdict)) : { out: "", code: 0 };
  } catch (error) {
    // Exit code 2 blocks the command. With any other error, Claude Code would go on.
    return { out: "", code: 2, error: `RunbookAI could not read this: ${(error as Error).message}` };
  }
}
