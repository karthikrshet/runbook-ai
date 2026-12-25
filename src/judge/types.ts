import type { Place } from "../shell/parse";

/** From harmless to forbidden. The worst part of a command counts. */
export const LEVELS = ["look", "unclear", "secret", "change", "never"] as const;
export type Level = (typeof LEVELS)[number];

export interface Mark extends Place {
  level: Level;
  /** In plain words, what this part does. */
  says: string;
  /** For a change: can it be undone? */
  back?: "yes" | "no";
}

export interface Verdict {
  level: Level;
  /** The parts that matter, in the order of the text. The worst one comes from `level`. */
  marks: Mark[];
  /** Every program that this may start, as far as it can be read. */
  programs: string[];
}

/** What RunbookAI knows about the place where the command will run. */
export interface Surroundings {
  /** Variables that are set outside of the command, with their values. */
  known: Record<string, string>;
  /** Computers that may be asked, such as "shop.internal" or "*.shop.internal". This computer is always fine. */
  hosts: string[];
  /** The folder in which it runs. */
  folder: string;
  /** The home folder of the person. */
  home: string;
  /** What is wrong with the git project in a folder: its settings can start programs. Null if nothing is. */
  project?: (folder: string) => string | null;
}

export const NOWHERE: Surroundings = { known: {}, hosts: [], folder: "/work", home: "/home/you" };

export const worst = (levels: Iterable<Level>): Level => LEVELS[Math.max(0, ...[...levels].map((l) => LEVELS.indexOf(l)))]!;
