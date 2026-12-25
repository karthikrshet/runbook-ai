/** For other programs: say what a command does, read a runbook, or put the gate in front of your own agent. */
export { judge } from "./judge/judge";
export { LEVELS, type Level, type Mark, type Surroundings, type Verdict } from "./judge/types";
export { compile, hostsOf, type Block, type Runbook, type Step, type Trouble } from "./book/book";
export { reasons, Session, SETTINGS, type Answer, type Claim, type Look, type Parts, type Plan, type Question, type Quote, type Ran, type Report, type Result, type Runner, type Settings } from "./engine/session";
export { check, Log, type Entry } from "./engine/log";
export { clean, order } from "./engine/clean";
export { toMarkdown } from "./engine/report";
export { local } from "./run/local";
export { project } from "./run/project";
