import { compile } from "../src/book/book";
import { Session, type Answer, type Parts, type Question } from "../src/engine/session";

export const BOOK = `# The shop is slow

## Look

\`\`\`sh check
cat status
\`\`\`

## Restart it

\`\`\`sh fix
systemctl restart shop
\`\`\`

\`\`\`sh undo
systemctl stop shop
\`\`\`

\`\`\`sh prove
grep -q ok status
\`\`\`

## Clean up

No way back: the files are gone.

\`\`\`sh fix
rm -rf /var/cache/shop/tmp
\`\`\`

\`\`\`sh prove
ls /var/cache/shop
\`\`\`
`;

/** A session with a runner that writes down what it gets, a clock, and a human who follows a script. */
export function desk(options: Partial<Parts> & { answer?: (q: Question) => Answer; out?: (command: string) => { code: number | null; output: string } } = {}) {
  const ran: string[] = [];
  const asked: Question[] = [];
  const clock = { now: Date.UTC(2026, 11, 24, 14, 0) };
  const session = new Session(compile(BOOK).book, {
    run: async (command) => {
      ran.push(command);
      return options.out?.(command) ?? { code: 0, output: "status: slow since 14:02\n" };
    },
    ask: async (q) => {
      asked.push(q);
      return options.answer?.(q) ?? { yes: true, by: "asha" };
    },
    now: () => clock.now,
    wait: async (s) => void (clock.now += s * 1000),
    ...options,
  });
  return { session, ran, asked, clock };
}
export const SEEN = [{ look: "L1", quote: "slow since 14:02" }];
