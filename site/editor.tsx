import { useMemo, useState } from "preact/hooks";
import { compile } from "../src/book/book";
import source from "../src/demo/runbook";
import { Signal } from "./parts";

const BROKEN = `# The disk is full

## 1. What takes the space?

\`\`\`sh check
df -h /
du -xh --max-depth=1 /var | sort -rh | head
\`\`\`

## 2. Throw old logs away

\`\`\`sh check
find /var/log -name "*.gz" -mtime +14 -delete
\`\`\`

## 3. Restart the app

\`\`\`sh fix
systemctl restart app
\`\`\`
`;

export function Editor() {
  const [text, setText] = useState(BROKEN);
  const { book, troubles } = useMemo(() => compile(text), [text]);
  const wrong = troubles.filter((t) => t.level === "wrong").length;
  return (
    <section class="editor" id="write">
      <h2>Write a runbook</h2>
      <p class="lead">A runbook is a normal Markdown file that people can read. RunbookAI checks that a check really only looks, and that every fix has a way back and a proof. Also in CI, so that runbooks do not rot.</p>
      <div class="columns">
        <div>
          <label for="book">This one has mistakes. Repair it, or <button onClick={() => setText(source)}>look at one that is right</button></label>
          <textarea id="book" value={text} spellcheck={false} onInput={(e) => setText(e.currentTarget.value)} />
        </div>
        <div aria-live="polite">
          <p class="state"><Signal level={wrong ? "never" : troubles.length ? "unclear" : "look"} small /> <strong>{wrong ? `${wrong} ${wrong === 1 ? "thing is" : "things are"} wrong` : troubles.length ? "It can run, but look at this" : "This runbook can run"}</strong></p>
          <ul class="troubles">{troubles.map((t) => <li class={t.level === "wrong" ? "stop" : "wait"}><b>Line {t.line}</b> {t.says}</li>)}</ul>
          <ol class="steps">{book.steps.map((s) => <li><strong>{s.title}</strong><span>{[s.checks.length ? `${s.checks.length} ${s.checks.length === 1 ? "check" : "checks"}` : "", s.fix ? "a fix" : "", s.undo ? "a way back" : s.final ? "no way back" : "", s.prove ? "a proof" : ""].filter(Boolean).join(", ") || "only text"}</span></li>)}</ol>
        </div>
      </div>
    </section>
  );
}
