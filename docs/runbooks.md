# Writing a runbook

A runbook is a Markdown file. `#` is the title, and every `##` is a step. The text between is for people and for the model.

## Commands

A command stands in a block of code. The word after `sh` says what it is:

| Block | What it is | What `runbook check` looks for |
| --- | --- | --- |
| `sh check` | Looks at something. A step can have several | It must not change anything |
| `sh fix` | Changes something. One for each step | It is not on the list of things that never run |
| `sh undo` | Takes the fix back | Every fix has one, or a line "No way back:" with the reason |
| `sh prove` | Shows that the fix worked, with exit code 0 | Every fix has one, and it only looks |

RunbookAI tries the proof six times with ten seconds between, because many fixes need a moment. If it never holds, the undo runs, unless the human said to keep the change.

Blocks without such a word are for reading. Nobody runs them.

## Settings

They stand at the top, between two lines with `---`:

```yaml
---
needs:
  SHOP_URL: The address of the shop
  NAMESPACE: The area in the cluster. Default: shop
hosts: [status.example.com, "*.internal.example.com"]
---
```

- **needs** are variables that the commands use. They come from `--set NAME=VALUE`, from the environment, from "Default:", or RunbookAI asks for them.
- **hosts** are computers that a check may ask. An address in a web request can carry data out, so RunbookAI asks a human about every other one. Names and addresses that you give as a setting are known too, and this computer always is.

Write variables in quotes: `"$NAMESPACE"`. Without them, a value with a space turns into two words, and RunbookAI will not call the command harmless.

## Good to know

- Write what the numbers mean: "Below 0.01 it is fine". A model needs that as much as a new colleague.
- Say when a step does not fit. That keeps people and models from doing it anyway.
- Do not put passwords into a runbook. Let the programs read them from their usual files.
- If RunbookAI does not know a program, `runbook check` says so and goes on. A human is asked when it runs.
- Commands that nobody can read at a glance do not belong into a runbook. Put them into a script in your project, and call that as a fix.

`runbook run FILE.md` without a model walks through the file with you. That is the best way to try a new one.
