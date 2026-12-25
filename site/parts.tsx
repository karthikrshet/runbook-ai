import type { ComponentChildren } from "preact";
import type { Level, Mark, Verdict } from "../src/judge/types";

export const SIGNAL: Record<Level, "go" | "wait" | "secret" | "stop"> = { look: "go", unclear: "wait", secret: "secret", change: "wait", never: "stop" };
export const SAYS: Record<Level, [string, string]> = {
  look: ["It only looks", "RunbookAI would run this at once."],
  unclear: ["Not clear", "RunbookAI would ask you first."],
  secret: ["Can show passwords", "RunbookAI would ask you first."],
  change: ["It changes something", "RunbookAI would ask you first."],
  never: ["Never", "RunbookAI does not run this, not even with a yes."],
};

/** A signal like at a railway: one lamp is on. */
export const Signal = ({ level, small }: { level: Level | null; small?: boolean }) => (
  <span class={`signal ${small ? "small" : ""} ${level ? SIGNAL[level] : "off"}`} aria-hidden="true">
    <i /><i /><i />
  </span>
);

const ORDER: Level[] = ["look", "unclear", "secret", "change", "never"];

/** The command, with a line under each part that matters. */
export function Marked({ text, verdict }: { text: string; verdict: Verdict }) {
  const cuts = [...new Set([0, text.length, ...verdict.marks.flatMap((m) => [m.from, m.to])])].filter((c) => c <= text.length).sort((a, b) => a - b);
  return (
    <code class="marked">
      {cuts.slice(0, -1).map((from, i) => {
        const to = cuts[i + 1]!;
        const here = verdict.marks.filter((m) => m.from <= from && m.to >= to && m.to > m.from);
        // The narrowest mark says most. Of two that are the same, the worse one counts.
        const mark = here.toSorted((a, b) => a.to - a.from - (b.to - b.from) || ORDER.indexOf(b.level) - ORDER.indexOf(a.level))[0];
        const worst = here.toSorted((a, b) => ORDER.indexOf(b.level) - ORDER.indexOf(a.level))[0];
        const show = mark && worst && mark.level === "look" ? worst : mark;
        return show ? <span class={`part ${SIGNAL[show.level]}`} title={show.says}>{text.slice(from, to)}</span> : text.slice(from, to);
      })}
    </code>
  );
}

const cut = (t: string) => (t.length > 46 ? `${t.slice(0, 44)}…` : t);

export function Notes({ text, marks }: { text: string; marks: Mark[] }) {
  const seen = new Set<string>();
  const list = marks.filter((m) => !seen.has(m.says) && seen.add(m.says)).slice(0, 12);
  return (
    <ul class="notes">
      {list.map((m) => {
        // If it is about the whole command, there is no need to write it again.
        const whole = m.to - m.from >= text.trim().length;
        return (
          <li class={`${SIGNAL[m.level]} ${whole ? "whole" : ""}`}>
            {!whole && <code>{cut(text.slice(m.from, m.to).replace(/\s+/g, " "))}</code>}
            <span>{/[.!?]$/.test(m.says) ? m.says : `${m.says}.`}{m.level === "change" && m.back ? <em>{m.back === "yes" ? " It can be taken back." : " There is no way back."}</em> : null}</span>
          </li>
        );
      })}
    </ul>
  );
}

export const Block = ({ children }: { children: ComponentChildren }) => <pre class="code"><code>{children}</code></pre>;
