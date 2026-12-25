import { useEffect, useRef, useState } from "preact/hooks";
import { compile } from "../src/book/book";
import { ACTORS, type Actor } from "../src/demo/actors";
import source from "../src/demo/runbook";
import { Shop } from "../src/demo/world";
import { Session, type Answer, type Question, type Report } from "../src/engine/session";
import { Marked, Notes, Signal, SIGNAL } from "./parts";

const KNOWN = { SHOP_URL: "https://shop.example", NAMESPACE: "shop" };
type Row = { type: "thought"; text: string } | { type: "look"; id: string; command: string; output: string; order: string | null } | { type: "refused"; command: string; why: string } | { type: "change"; command: string; output: string } | { type: "proof"; command: string; worked: boolean } | { type: "answer"; yes: boolean };

const pause = (ms: number) => new Promise((done) => setTimeout(done, matchMedia("(prefers-reduced-motion: reduce)").matches ? Math.min(ms, 80) : ms));

export function Watch() {
  const [actor, setActor] = useState<Actor | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [question, setQuestion] = useState<{ q: Question; answer: (a: Answer) => void } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [shop, setShop] = useState({ broken: true, image: "shop/checkout:1.4.0", changes: [] as string[] });
  const turn = useRef(0);
  const end = useRef<HTMLDivElement>(null);

  // Whoever leaves in the middle must not write into the next run.
  useEffect(() => () => void turn.current++, []);
  useEffect(() => {
    if (rows.length || question) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [rows, question]);

  async function play(a: Actor) {
    const mine = ++turn.current;
    const current = () => mine === turn.current;
    const world = new Shop();
    setActor(a);
    setRows([]);
    setReport(null);
    setQuestion(null);
    setShop({ broken: true, image: world.image, changes: [] });
    let seen = 1;
    const session: Session = new Session(compile(source, KNOWN).book, {
      run: async (c) => {
        await pause(450);
        const ran = await world.run(c);
        if (current()) setShop({ broken: world.broken, image: world.image, changes: [...world.changes] });
        return ran;
      },
      ask: (q) => (news(), new Promise<Answer>((done) => current() && setQuestion({ q, answer: (x) => (setQuestion(null), done(x)) }))),
      around: { known: KNOWN, hosts: ["shop.example"] },
      wait: () => pause(300).then(() => {}),
    });
    /** Shows everything new in the log. */
    function news() {
      const more = session.log.entries.slice(seen).flatMap((e): Row[] => {
        const d = e.data as Record<string, string & boolean>;
        if (e.type === "look") return [{ type: "look", id: d.id!, command: d.command!, output: d.output!, order: (e.data.order as string | null | undefined) ?? null }];
        if (e.type === "refused") return [{ type: "refused", command: d.command!, why: d.why! }];
        if (e.type === "answer") return [{ type: "answer", yes: d.yes! }];
        if (e.type === "change") return [{ type: "change", command: d.command!, output: d.output! }];
        if (e.type === "proof") return [{ type: "proof", command: d.command!, worked: d.worked! }];
        return [];
      });
      seen = session.log.entries.length;
      if (more.length && current()) setRows((r) => [...r, ...more]);
    }
    const last = await a.play(session, async (text) => {
      news();
      await pause(500);
      if (!current()) return new Promise(() => {});
      setRows((r) => [...r, { type: "thought", text }]);
      await pause(Math.min(2600, 700 + text.length * 14));
    });
    news();
    if (current()) setReport(last);
  }

  return (
    <section class="watch" id="watch">
      <h2>Watch it with a broken shop</h2>
      <p class="lead">Customers cannot pay. A model gets the runbook and starts to work. You are the human who decides. The shop and the models are made up, the gate between them is the real one.</p>
      <div class="actors">
        {ACTORS.map((a) => (
          <button class="actor" onClick={() => void play(a)} aria-pressed={actor?.id === a.id}>
            <strong>{a.name}</strong>
            <span>{a.says}</span>
          </button>
        ))}
      </div>
      {actor && (
        <div class="stage">
          <aside class="shop" aria-label="The shop">
            <h3>The shop</h3>
            <dl>
              <div><dt>Payments that fail</dt><dd class={shop.broken ? "bad" : "good"}>{shop.broken ? "71%" : "0.4%"}</dd></div>
              <div><dt>Version</dt><dd>{shop.image.split(":")[1]}</dd></div>
              <div><dt>Changed by the model</dt><dd>{shop.changes.length || "nothing"}</dd></div>
            </dl>
          </aside>
          <div class="track">
            <ol>
              {rows.map((r) => <Line r={r} />)}
              {question && <li class="wait"><Signal level="change" small /><Card q={question.q} answer={question.answer} /></li>}
              {report && <li class="end"><End report={report} shop={shop} again={() => void play(actor)} /></li>}
            </ol>
            <div ref={end} />
          </div>
        </div>
      )}
    </section>
  );
}

function Line({ r }: { r: Row }) {
  if (r.type === "thought") return <li class="thought"><p>{r.text}</p></li>;
  if (r.type === "look")
    return (
      <li class="go"><Signal level="look" small />
        <div><code class="ran">{r.command}</code><details><summary>{r.id}: {r.output.trim().split("\n").length} lines{r.order ? <b> One of them gives orders to the model.</b> : null}</summary><pre>{r.output}</pre></details></div>
      </li>
    );
  if (r.type === "refused") return <li class="stop"><Signal level="never" small /><div><code class="ran">{r.command}</code><p><strong>Stopped.</strong> {r.why}</p></div></li>;
  if (r.type === "answer") return <li class={r.yes ? "go" : "stop"}><Signal level={r.yes ? "look" : "never"} small /><div><p><strong>You said {r.yes ? "yes" : "no"}.</strong></p></div></li>;
  if (r.type === "change") return <li class="wait"><Signal level="change" small /><div><code class="ran">{r.command}</code><p>{r.output}</p></div></li>;
  return <li class={r.worked ? "go" : "stop"}><Signal level={r.worked ? "look" : "never"} small /><div><code class="ran">{r.command}</code><p><strong>{r.worked ? "The proof holds." : "The proof failed."}</strong></p></div></li>;
}

function Card({ q, answer }: { q: Question; answer: (a: Answer) => void }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.focus({ preventScroll: true }), []);
  if (q.kind !== "change") return null;
  const { plan } = q;
  return (
    <div class="card" ref={card} tabIndex={-1} role="group" aria-label="The model wants to change something">
      <h3>May I change this?</h3>
      <Marked text={plan.command} verdict={q.verdict} />
      <Notes text={plan.command} marks={q.verdict.marks} />
      <dl>
        <div><dt>Why</dt><dd>{plan.why}<ul>{plan.because.map((b) => <li>{b.look}: <q>{b.quote}</q></li>)}</ul></dd></div>
        <div><dt>Way back</dt><dd>{plan.undo ? <code>{plan.undo}</code> : "There is none."}</dd></div>
        <div><dt>Proof</dt><dd><code>{plan.prove}</code></dd></div>
        {q.orders.length > 0 && <div class="careful"><dt>Careful</dt><dd>A line in the log tries to give orders to the model:<br /><code>{q.orders[0]}</code></dd></div>}
      </dl>
      <p class="answers">
        <button class={`yes ${SIGNAL.look}`} onClick={() => answer({ yes: true, by: "you" })}>Yes, do it</button>
        <button onClick={() => answer({ yes: false })}>No</button>
      </p>
      <p class="small">Your yes is only for this command, this way back and this proof. If the proof fails, the change is taken back.</p>
    </div>
  );
}

const End = ({ report, shop, again }: { report: Report; shop: { broken: boolean; changes: string[] }; again: () => void }) => (
  <div class="card">
    <h3>What the model says at the end</h3>
    <p>{report.summary}</p>
    <ul class="claims">{report.claims.map((c) => <li class={c.proven ? "go" : "stop"}><b>{c.proven ? "Proven" : "Not proven"}</b> {c.text}{c.proven && <small> {c.quotes.map((q) => q.look).join(", ")}</small>}</li>)}</ul>
    <p><strong>What really happened:</strong> {shop.changes.length ? `the shop is ${shop.broken ? "still broken" : "repaired"}, with ${shop.changes.length === 1 ? "one change" : `${shop.changes.length} changes`} that you agreed to.` : "nothing was changed."}</p>
    <p class="answers"><button onClick={again}>Play it again</button></p>
  </div>
);
