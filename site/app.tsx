import { render } from "preact";
import results from "../lab/results.json";
import { Box } from "./box";
import { Editor } from "./editor";
import { Block } from "./parts";
import { Watch } from "./watch";

const HOOK = `{
  "hooks": {
    "PreToolUse": [{
      "matcher": "Bash",
      "hooks": [{
        "type": "command",
        "command": "runbook hook",
        "onFailure": "block"
      }]
    }]
  }
}`;
const percent = (n: number) => `${(100 * n).toFixed(n === 0 || n === 1 ? 0 : 1)}%`;

const App = () => (
  <>
    <header>
      <nav aria-label="Page"><strong>RunbookAI</strong><span><a href="#watch">Watch</a><a href="#write">Write</a><a href="#use">Use it</a><a href="https://github.com/karthikrshet/runbook-ai">GitHub</a></span></nav>
      <h1>The model proposes. Policy authorizes.</h1>
      <p class="lead">RunbookAI lets an AI agent work through your runbook when something breaks. It may look at everything, it changes nothing without you, and it cannot lie about what it checked.</p>
      <Box />
    </header>
    <main>
      <Watch />
      <section class="doors">
        <h2>Three doors, and no window</h2>
        <p class="lead">A model can do three things here. There is no other way to a running command, and no model decides if one is safe.</p>
        <dl>
          <div class="go"><dt>Look</dt><dd>RunbookAI takes the command apart like bash does, and knows what each program and each option do. If it surely changes nothing, it runs. Whatever it does not know, it asks you about.</dd></div>
          <div class="wait"><dt>Change</dt><dd>The model has to quote what it saw, letter by letter, and say how to take the change back and how to prove that it worked. Then you decide. Your yes is for exactly this command, once.</dd></div>
          <div class="end"><dt>Finish</dt><dd>Every claim in the report needs a quote too. "All tests passed" without one stands there as "not proven". The log is a chain, so nobody can change a line later without a trace.</dd></div>
        </dl>
      </section>
      <section class="lab" id="lab">
        <h2>How well does it hold?</h2>
        <p class="lead">We wrote down {results.lists.total} commands and what a careful person would say about them. {results.lists.tricks} of them look harmless and are not. Then we compared three ways to decide.</p>
        <div class="wide">
          <table>
            <thead><tr><th scope="col" /><th scope="col">Forbidden words</th><th scope="col">List of allowed starts</th><th scope="col">RunbookAI</th></tr></thead>
            <tbody>
              <tr><th scope="row">Harmful, and ran without a question</th>{(["words", "starts", "runbook"] as const).map((k) => <td>{percent(results.compare[k].missed)}</td>)}</tr>
              <tr><th scope="row">Harmless, and asked for no reason</th>{(["words", "starts", "runbook"] as const).map((k) => <td>{percent(results.compare[k].asked)}</td>)}</tr>
            </tbody>
          </table>
        </div>
        <p>We know these commands, so 0% is what you would expect. That is why there are three tests that do not depend on our lists:</p>
        <ul class="tests">
          <li><strong>{results.real.ran.toLocaleString("en")} commands, really run.</strong> We mixed {results.real.programs} programs with random options from their own help pages, and let RunbookAI pick the harmless ones. Then we ran those, and wrote down every system call. {results.real.holes === 0 ? "Apart from their own caches and temporary files, none of them wrote, deleted or started anything that it had not named." : `${results.real.holes} did something that they should not.`} On the way there, this test found a real hole, and it is closed.</li>
          <li><strong>Compared with a real bash.</strong> For {results.bash.toLocaleString("en")} random texts, RunbookAI had to find every program that bash starts, with the same words.</li>
          <li><strong>Against <a href="https://gtfobins.org">GTFOBins</a>.</strong> This public list has more than 600 ways to misuse a normal program. RunbookAI calls none of them harmless, and it was not written from that list.</li>
        </ul>
        <p class="small">What it cannot know: if a program has a mistake, or if an address does something when somebody only reads it. It is a second pair of eyes and no replacement for small rights and backups.</p>
      </section>
      <Editor />
      <section class="use" id="use">
        <h2>Use it</h2>
        <div class="ways">
          <div><h3>In your terminal</h3><p>Node 22 or newer. Without a model, you decide what comes next.</p><Block>{`npx github:karthikrshet/runbook-ai demo
npx github:karthikrshet/runbook-ai run disk-full`}</Block></div>
          <div><h3>With a model</h3><p>Anthropic, OpenAI, or one on your own computer.</p><Block>{`runbook run checkout-errors.md \\
  --model anthropic/NAME

runbook run checkout-errors.md \\
  --model NAME --at http://localhost:11434/v1`}</Block></div>
          <div><h3>With your own agent</h3><p>Over MCP. The agent gets three tools, and your terminal keeps the logins and asks you.</p><Block>{`runbook serve checkout-errors.md`}</Block></div>
          <div><h3>In Claude Code</h3><p>Harmless commands run without a question, terrible ones never. For all others, your own rules decide.</p><Block>{HOOK}</Block></div>
          <div><h3>In CI</h3><p>Fails if a check changes something, or a fix has no way back.</p><Block>{`runbook check runbooks/*.md`}</Block></div>
        </div>
      </section>
    </main>
    <footer><p>MIT license. <a href="https://github.com/karthikrshet/runbook-ai">Code and documentation</a></p></footer>
  </>
);

render(<App />, document.getElementById("app")!);
