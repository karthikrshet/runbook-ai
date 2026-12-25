import type { Level, Verdict } from "../judge/types";

const CODES = { bold: 1, dim: 2, red: 31, green: 32, yellow: 33, blue: 34, magenta: 35, cyan: 36 } as const;
export type Paint = (text: string, ...how: (keyof typeof CODES)[]) => string;
export const painter = (colors: boolean): Paint => (text, ...how) => (colors ? `\x1b[${how.map((h) => CODES[h]).join(";")}m${text}\x1b[0m` : text);

const COLOR: Record<Level, keyof typeof CODES> = { look: "green", unclear: "yellow", secret: "magenta", change: "yellow", never: "red" };
export const NAMES: Record<Level, string> = { look: "only looks", unclear: "not clear", secret: "shows secrets", change: "changes something", never: "never runs" };

/** Text from outside can have control characters in it, that would clear the screen or fake a question. */
// eslint-disable-next-line no-control-regex
export const safe = (text: string): string => text.replace(/[\0-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);

/** The command with its worst parts in color. */
export function command(text: string, v: Verdict, paint: Paint): string {
  const marks = v.marks.filter((m) => m.level === v.level && m.level !== "look");
  let out = "";
  let at = 0;
  for (const m of marks) {
    if (m.from < at) continue;
    out += safe(text.slice(at, m.from)) + paint(safe(text.slice(m.from, m.to)), COLOR[m.level], "bold");
    at = m.to;
  }
  return (out + safe(text.slice(at))).split("\n").join("\n    ");
}

/** What each part does, one line each. */
export function explain(text: string, v: Verdict, paint: Paint, all = true): string[] {
  const seen = new Set<string>();
  return v.marks
    .filter((m) => (all || m.level === v.level) && !seen.has(m.says) && seen.add(m.says))
    .map((m) => {
      const part = safe(text.slice(m.from, m.to).replace(/\s+/g, " "));
      const back = m.level === "change" ? (m.back === "yes" ? " (can be taken back)" : m.back === "no" ? " (no way back)" : "") : "";
      return `${paint("●", COLOR[m.level])} ${paint(part.length > 60 ? `${part.slice(0, 59)}…` : part, "dim")}  ${safe(m.says)}${back}`;
    });
}
