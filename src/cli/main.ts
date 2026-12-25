#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { painter } from "./paint";
import { run } from "./run";

const colors = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
// "| head" stops reading before we stop writing. That is no error.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code !== "EPIPE") throw error;
});
let reader: ReturnType<typeof createInterface> | undefined;
let ended = false;

process.exitCode = await run(process.argv.slice(2), {
  env: process.env,
  folder: process.cwd(),
  home: homedir(),
  paint: painter(colors),
  say: (text) => process.stdout.write(`${text}\n`),
  raw: (text) => process.stdout.write(text),
  error: (text) => process.stderr.write(`${text}\n`),
  input: () => readFileSync(0, "utf8"),
  read: async (question) => {
    if (ended) return null;
    const r = (reader ??= createInterface({ input: process.stdin, output: process.stdout }).on("close", () => (ended = true)));
    return new Promise((done) => {
      const close = () => done(null);
      r.once("close", close);
      void r.question(question).then((answer) => (r.off("close", close), done(answer)), () => done(null));
    });
  },
  forever: () => new Promise((done) => process.once("SIGINT", () => done())),
});
(reader as { close(): void } | undefined)?.close();
