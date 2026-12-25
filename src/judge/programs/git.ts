import type { Call } from "../judge";
import { show, type Arg } from "../words";
import { names, options, type Known, type Rule } from "./options";

const PATTERN = "e= i n w v F E P c l L h H o p q A= B= C= I and or not max-depth= max-count= heading break line-number files-with-matches count ignore-case untracked cached";
const SHOWS =
  "p u s U= n= M=? C=? w b a z q R L= G= S= i E F P g c cc m raw stat=? numstat shortstat summary name-only name-status patch no-patch oneline graph decorate=? no-decorate all branches=? tags=? remotes=? first-parent merges no-merges reverse follow format= pretty=? date= abbrev=? abbrev-commit no-abbrev-commit since= until= after= before= author= committer= grep= max-count= skip= color=? no-color word-diff=? cached staged merge-base unified= diff-filter= find-renames=? find-copies=? ignore-all-space ignore-space-change ignore-blank-lines ignore-space-at-eol no-ext-diff no-textconv no-renames relative=? minimal histogram exit-code quiet left-right cherry-pick topo-order date-order full-history simplify-merges source show-signature text dirstat=? compact-summary pickaxe-regex pickaxe-all ancestry-path walk-reflogs function-context";
const SURPRISES: Known["harm"] = { "output=": ["change", "Writes the result into a file", "no"], "ext-diff": ["unclear", "Starts a program that the settings name."], textconv: ["unclear", "Starts a program that the settings name."] };
const PAGERS: Known["harm"] = { "O=?": ["unclear", "Starts a program with the files that it finds."], "open-files-in-pager=?": ["unclear", "Starts a program with the files that it finds."] };

const LOOKS: Record<string, [says: string, ok: string]> = {
  status: ["Shows what changed in the project", "s b u=? z v short branch porcelain=? long untracked-files=? ignored=? verbose show-stash ahead-behind no-ahead-behind no-renames"],
  log: ["Shows the history", SHOWS], show: ["Shows a change", SHOWS], diff: ["Shows what changed", SHOWS], "diff-tree": ["Shows what changed", `${SHOWS} r t root no-commit-id`], shortlog: ["Shows who changed how much", `${SHOWS} n s e w=?`], whatchanged: ["Shows the history", SHOWS],
  blame: ["Shows who wrote a line", "L= w M=? C=? e s l t p porcelain line-porcelain date= since= reverse=? show-email show-name show-number"], grep: ["Searches in the project", PATTERN],
  "rev-parse": ["Shows a name in full", "short=? verify quiet q abbrev-ref=? show-toplevel git-dir is-inside-work-tree show-prefix show-cdup symbolic-full-name absolute-git-dir git-common-dir is-bare-repository all branches tags remotes"], "rev-list": ["Lists changes", `${SHOWS} count objects`], "merge-base": ["Finds where two branches meet", "a all is-ancestor octopus fork-point independent"],
  "ls-files": ["Lists files", "c d o i s t v z u m cached deleted modified others ignored stage unmerged exclude-standard error-unmatch full-name"], "ls-tree": ["Lists files", "r d t l z name-only name-status long full-name full-tree abbrev=?"], "cat-file": ["Shows a file of the history", "p t s e"], describe: ["Shows the version", "tags all long always dirty=? abbrev= match= exclude= contains exact-match first-parent"],
  "for-each-ref": ["Lists branches", "format= sort= count= merged=? no-merged=? contains=? points-at="], "name-rev": ["Shows a name", "tags name-only always all"], cherry: ["Compares branches", "v abbrev=?"], "count-objects": ["Shows how large the project is", "v H verbose human-readable"], "show-ref": ["Lists branches", "heads tags head verify quiet q s hash=? d dereference"], version: ["Shows the version", "build-options"], "check-ignore": ["Checks if a file is left out", "v q n verbose quiet non-matching"], reflog: ["Shows where the project stood", SHOWS],
};
const CHANGES: Record<string, [says: string, back?: "yes" | "no"]> = {
  add: ["Notes files for the next change", "yes"], commit: ["Saves a change in the history", "yes"], checkout: ["Goes to another version. Work that is not saved can be lost", "no"], switch: ["Goes to another branch", "yes"], restore: ["Throws away work that is not saved", "no"], reset: ["Moves the branch to another version. Work can be lost", "no"], clean: ["Deletes files that are not in the project", "no"], push: ["Sends changes to the server", "no"], pull: ["Gets changes and mixes them in", "yes"], fetch: ["Gets news from the server", "yes"], merge: ["Mixes two branches", "yes"], rebase: ["Writes the history anew", "no"], revert: ["Takes a change back with a new one", "yes"], "cherry-pick": ["Copies a change to this branch", "yes"], stash: ["Puts work aside", "yes"], rm: ["Deletes files from the project", "yes"], mv: ["Moves files in the project", "yes"], clone: ["Copies a project", "yes"], init: ["Starts a project", "yes"], apply: ["Changes files", "yes"], am: ["Changes files", "yes"], gc: ["Tidies up, and deletes old versions", "no"], prune: ["Deletes old versions", "no"], "filter-branch": ["Writes the whole history anew", "no"], bisect: ["Goes to other versions", "yes"], notes: ["Changes notes", "yes"], "update-ref": ["Moves a branch", "no"], submodule: ["Works on other projects in this one"], worktree: ["Makes or deletes folders of the project"],
};

export const git: Rule = (c) => {
  const o = options(c, { first: true, ok: "C= P no-pager version no-optional-locks literal-pathspecs", harm: { "c=": ["unclear", "Changes a setting, and settings can start programs."], "config-env=": ["unclear", "Changes a setting, and settings can start programs."], "git-dir=": ["unclear", "Uses another project, whose settings can start programs."], "work-tree=": ["unclear", "Uses another folder."], "exec-path=?": ["unclear", "Takes its programs from another folder."], paginate: ["look", ""], p: ["look", ""] } });
  const [head, ...rest] = o.rest;
  if (!head) return c.judge.mark(c, "look", "Shows the version");
  const elsewhere = o.value("C");
  const folder = elsewhere ? c.judge.path(elsewhere) : c.judge.folder;
  const trouble = folder === null ? "It is not known here in which project this runs, and the settings of a project can start programs." : c.judge.around.project?.(folder);
  if (trouble) c.judge.mark(c.head, "unclear", trouble);
  const what = head.text ?? "";
  const inner: Call = { ...c, args: rest, name: `git ${what}` };
  const list = (says: string, k: string, plain: (words: Arg[], has: (...n: string[]) => boolean) => boolean, change: string, back: "yes" | "no" = "yes") => {
    const known = plain(rest.filter((a) => !a.shape.startsWith("-")), (...n) => rest.some((a) => n.includes(a.text ?? "")));
    if (!known) return c.judge.mark(c, "change", change, back);
    options(inner, { ok: k });
    c.judge.mark(c, "look", says);
  };
  if (Object.hasOwn(LOOKS, what)) {
    const [says, ok] = LOOKS[what]!;
    if (what === "reflog" && /^(expire|delete|drop|write)$/.test(rest[0]?.text ?? "")) return c.judge.mark(c, "change", "Deletes where the project stood", "no");
    const p = options(inner, { ok, harm: what === "grep" ? PAGERS : SURPRISES, numbers: true });
    c.judge.mark(c, "look", says);
    // `git show HEAD:.env` and `git diff -- .env` show the file.
    for (const a of p.rest) c.judge.reads(a.text?.includes(":") ? { ...a, text: a.text.replace(/^[^:]*:/, "./"), shape: a.shape.replace(/^[^:]*:/, "./") } : a);
    return;
  }
  if (what === "branch") return list("Lists branches", "a r v vv l list all remotes verbose show-current contains=? no-contains=? merged=? no-merged=? sort= format= color=? no-color points-at=", (w, has) => !w.length || has("--list", "-l", "--contains", "--merged", "--no-merged"), `Makes, moves or deletes the branch ${names(rest)}`);
  if (what === "tag") return list("Lists versions", "l n=? list sort= format= contains=? merged=? points-at= no-contains=?", (w, has) => !rest.length || (!w.length && !has("-d")) || has("-l", "--list", "--contains", "--points-at"), `Makes or deletes the version ${names(rest)}`);
  if (what === "remote") return list("Shows the servers", "v verbose", (w) => !w.length || /^get-url$/.test(w[0]!.text ?? ""), "Changes the servers of the project");
  if (what === "stash" && /^(list|show)$/.test(rest[0]?.text ?? "")) {
    options({ ...inner, args: rest.slice(1) }, { ok: SHOWS });
    return c.judge.mark(c, "look", "Shows work that was put aside");
  }
  if (what === "config") return rest.some((a) => /^(--get|--get-all|-l|--list|get|list)$/.test(a.text ?? "")) ? c.judge.mark(c, "secret", "Shows settings, and those can have passwords in them.") : c.judge.mark(c, "change", "Changes a setting, and settings can start programs", "yes");
  if (Object.hasOwn(CHANGES, what)) {
    const [says, back] = CHANGES[what]!;
    const force = what === "push" && rest.some((a) => /^(-f|--force|--mirror|--delete|-d)$|^\+/.test(a.text ?? ""));
    return c.judge.mark(c, "change", force ? "Overwrites or deletes the history on the server" : says, back);
  }
  c.judge.mark(head, "unclear", `RunbookAI does not know git ${show(head)}. It can be a name for another program.`);
};
