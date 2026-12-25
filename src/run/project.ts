import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** Settings of git that name a program. "git status" alone starts the one in core.fsmonitor. */
const STARTS = /^(core\.(fsmonitor|hookspath|pager|editor|sshcommand|gitproxy|askpass|alternaterefscommand)|diff\.(external|.*\.(textconv|command))|filter\..*|pager\..*|alias\..*|include\.path|includeif\..*|gpg\..*program|credential\..*helper|interactive\.difffilter|merge\..*\.driver|mergetool\..*|difftool\..*|sequence\.editor|uploadpack\..*|browser\..*|man\..*)$/;

/** Reads the names and values out of a git config file. */
function settings(text: string): [name: string, value: string][] {
  let section = "";
  const out: [string, string][] = [];
  for (const raw of text.replace(/\\\r?\n/g, "").split(/\r?\n/)) {
    let line = raw.trim();
    const head = /^\[\s*([\w.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/.exec(line);
    if (head) {
      section = head[2] === undefined ? head[1]!.toLowerCase() : `${head[1]!.toLowerCase()}.${head[2].toLowerCase()}`;
      line = line.slice(head[0].length).trim();
    }
    const pair = /^([\w-]+)\s*(?:=\s*(.*))?$/.exec(line);
    if (pair) out.push([`${section}.${pair[1]!.toLowerCase()}`, pair[2] ?? "true"]);
  }
  return out;
}

/** What is wrong with the git project that this folder belongs to. Somebody else may have written its settings. */
export function project(folder: string): string | null {
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    const git = path.join(at, ".git");
    // A folder can be a project without ".git", if it looks like the inside of one.
    const inside = existsSync(git) ? git : existsSync(path.join(at, "HEAD")) && existsSync(path.join(at, "objects")) ? at : null;
    if (inside) {
      try {
        const place = statSync(inside).isFile() ? path.resolve(at, /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(inside, "utf8"))![1]!) : inside;
        const common = existsSync(path.join(place, "commondir")) ? path.resolve(place, readFileSync(path.join(place, "commondir"), "utf8").trim()) : place;
        for (const file of [path.join(common, "config"), path.join(place, "config.worktree")]) {
          if (!existsSync(file)) continue;
          for (const [name, value] of settings(readFileSync(file, "utf8"))) if (STARTS.test(name) && !/^(false|cat|true|\d*|store|cache|osxkeychain|manager|libsecret)$/i.test(value)) return `The settings of this project start a program: ${name} = ${value.slice(0, 80)}`;
        }
        return null;
      } catch {
        return "The settings of this project cannot be read.";
      }
    }
    if (path.dirname(at) === at) return null;
  }
}
