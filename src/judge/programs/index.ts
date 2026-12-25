import { CLOUD } from "./cloud";
import { CONTAINERS } from "./containers";
import { FILES } from "./files";
import { git } from "./git";
import { NETWORK } from "./network";
import type { Rule } from "./options";
import { SHELL } from "./shell";
import { SYSTEM } from "./system";

/** Everything that RunbookAI knows. A program that is not in here always needs a human. */
export const PROGRAMS: Record<string, Rule> = { ...FILES, ...SHELL, ...SYSTEM, ...NETWORK, ...CONTAINERS, ...CLOUD, git };
