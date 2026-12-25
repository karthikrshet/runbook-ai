import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import type { Ran, Runner } from "../engine/session";

/** Settings that change what harmless programs do. They do not come along. */
const DROPPED = /^(BASH_.*|ENV|SHELLOPTS|IFS|CDPATH|GLOBIGNORE|PROMPT_COMMAND|PS\d|LD_.*|DYLD_.*|GIT_.*|[A-Z]*PAGER|LESS\w*|EDITOR|VISUAL|BROWSER|GREP_\w+|RIPGREP_CONFIG_PATH|MANOPT|TAR_OPTIONS|GZIP|LSOF\w*|PYTHON(STARTUP|PATH|INSPECT)|PERL5?(OPT|LIB|DB)|RUBY(OPT|LIB)|NODE_OPTIONS|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|KUBECTL_EXTERNAL_DIFF|KUBE_EDITOR|DOCKER_HOST_OVERRIDE|SYSTEMD_(PAGER|EDITOR|LESS)\w*|OPENSSL_CONF|CURL_HOME)$/;
const MOST = 200_000;

export function environment(from: NodeJS.ProcessEnv, values: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(from)) if (value !== undefined && !DROPPED.test(name)) env[name] = value;
  // A program in the current folder could have the name "ls".
  env.PATH = (from.PATH ?? "").split(path.delimiter).filter((p) => path.isAbsolute(p)).join(path.delimiter) || "/usr/local/bin:/usr/bin:/bin";
  return { ...env, PAGER: "cat", GIT_PAGER: "cat", SYSTEMD_PAGER: "cat", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", TERM: "dumb", ...values };
}

const bash = () => ["/bin/bash", "/usr/bin/bash", "/usr/local/bin/bash", "/opt/homebrew/bin/bash"].find(existsSync);

/** Runs commands on this computer. */
export function local(options: { values: Record<string, string>; folder: string; seconds?: number; env?: NodeJS.ProcessEnv }): Runner {
  const shell = bash();
  if (!shell) throw new Error("RunbookAI needs bash to run commands. On Windows, use it inside of WSL.");
  const env = environment(options.env ?? process.env, options.values);
  return (command) =>
    new Promise<Ran>((done) => {
      const child = spawn(shell, ["--norc", "--noprofile", "-c", command], { cwd: options.folder, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
      let first = "";
      let last = "";
      let size = 0;
      const take = (chunk: Buffer) => {
        const text = chunk.toString("utf8");
        size += text.length;
        const room = MOST / 2 - first.length;
        first += text.slice(0, room);
        last = (last + text.slice(room)).slice(-MOST / 2);
      };
      child.stdout.on("data", take);
      child.stderr.on("data", take);
      let stopped = false;
      // The whole group has to go, not only the shell.
      const stop = () => {
        try {
          process.kill(-child.pid!, "SIGKILL");
        } catch {
          // It is already gone.
        }
      };
      const clock = setTimeout(() => ((stopped = true), stop()), (options.seconds ?? 60) * 1000);
      child.on("error", (error) => (clearTimeout(clock), done({ code: null, output: error.message })));
      child.on("close", (code) => {
        clearTimeout(clock);
        stop();
        const cut = size > first.length + last.length ? `\n[… ${size - first.length - last.length} characters left out …]\n` : "";
        done({ code: stopped ? null : code, output: `${first}${cut}${last}${stopped ? `\n[Stopped after ${options.seconds ?? 60} seconds]\n` : ""}` });
      });
    });
}
