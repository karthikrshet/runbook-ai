import { sha256 } from "./sha256";

/** One line of the log. Each has the mark of the line before, so nobody can change or drop one without a trace. */
export interface Entry {
  n: number;
  at: string;
  type: string;
  data: Record<string, unknown>;
  before: string;
  mark: string;
}

export const NONE = "0".repeat(64);
const seal = (e: Omit<Entry, "mark">): string => sha256(JSON.stringify([e.n, e.at, e.type, e.data, e.before]));

export class Log {
  readonly entries: Entry[] = [];

  constructor(
    private readonly now: () => number,
    private readonly write: (line: string) => void = () => {},
  ) {}

  add(type: string, data: Record<string, unknown>): Entry {
    const last = this.entries.at(-1);
    // Undefined fields do not survive in a file, so they must not count for the mark.
    const rest = { n: this.entries.length + 1, at: new Date(this.now()).toISOString(), type, data: JSON.parse(JSON.stringify(data)) as Record<string, unknown>, before: last?.mark ?? NONE };
    const entry = { ...rest, mark: seal(rest) };
    this.entries.push(entry);
    this.write(`${JSON.stringify(entry)}\n`);
    return entry;
  }

  get mark(): string {
    return this.entries.at(-1)?.mark ?? NONE;
  }
}

/**
 * Reads a log file and checks every line. With `mark`, also the end: somebody who can write the file
 * could build a new chain, but not one that ends in the mark that you noted somewhere else.
 */
export function check(text: string, mark?: string): { entries: Entry[]; trouble: string | null } {
  const entries: Entry[] = [];
  let before = NONE;
  for (const [i, line] of text.split("\n").filter((l) => l.trim()).entries()) {
    let e: Entry;
    try {
      e = JSON.parse(line) as Entry;
    } catch {
      return { entries, trouble: `Line ${i + 1} cannot be read.` };
    }
    if (e.n !== i + 1) return { entries, trouble: `Line ${i + 1} has the number ${e.n}. Something is missing before it.` };
    if (e.before !== before) return { entries, trouble: `Line ${i + 1} does not fit to the line before it.` };
    if (seal(e) !== e.mark) return { entries, trouble: `Line ${i + 1} was changed later.` };
    before = e.mark;
    entries.push(e);
  }
  if (mark && before !== mark) return { entries, trouble: "The end is not the one that you noted. Lines are missing, or all of it was written anew." };
  return { entries, trouble: null };
}
