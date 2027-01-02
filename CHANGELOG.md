# Changelog

## 1.0.1

Three gaps that the random tests against real programs found. Please update.

- `npm view owner/name`, and other npm commands with a name like that or a Git address, start git. They were called a look. Now RunbookAI is not sure, and asks.
- bash reads `~` as the home folder in `of=~/file`, also after the name of a program, and zsh does not. Now RunbookAI is not sure, and asks.
- zsh reads `<-2>` and `<1-9>` as a range of numbers in file names, where bash reads a redirection. Now RunbookAI is not sure, and asks.

## 1.0.0

Written anew. The first version was made in one day at a hackathon. Its idea was right: the model proposes, policy authorizes. But most of it was not there. What we found:

- **There was no agent and no gate.** The README marked "Runbook Compiler", "Evidence Gate" and "Audit Timeline" as real. The repository had none of them, and nothing in it could run or stop a command. It showed one recorded incident in a dashboard. For everything else, it needed a server from another company.
- The rules for tools were a list of 28 names. They were shown next to the recording, and decided nothing.
- The write-up named functions that did not exist (`evaluateActionPolicy`, `analyzeUntrustedContent`), and tests for them.
- Passwords in JSON were not hidden: `"password": "…"` went through as it was.
- `npm audit` found 16 holes, 2 of them critical. There was no CI.

### New

- Reads shell commands like bash does, and compares itself with a real one in the tests
- Knows about 280 programs and their options, with readers for `sed`, `awk`, `find` and SQL
- The gate: look, change, finish. With quotes that are checked, a way back, a proof, and a yes for exactly one command
- Runbooks in Markdown, with a check for CI, and six to start with
- `runbook run` with a person or a model, `runbook serve` for any agent over MCP, and a hook for Claude Code
- A log in which no line can be changed without a trace, and a report in Markdown
- A page where everybody can try to trick it
- A lab that runs harmless commands for real and watches every system call

### Gone

- The dashboard, and the connection to TrueForge. The old version is still in the history: `git checkout f89cea2`
