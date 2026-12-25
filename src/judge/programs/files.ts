import type { Call } from "../judge";
import { literal, show, start, unknown, type Arg } from "../words";
import { awk } from "./awk";
import { changes, looks, names, options, type Known, type Rule } from "./options";
import { sed } from "./sed";

const ANY: Known = { any: true };
const shows = looks("Shows a file", ANY, "all");
const text = looks("Works on text, and shows the result", ANY, "all");

const grep: Rule = looks("Searches in text", { any: true, ok: "e= f= r R i v n c l L o q s h H w x E F P a A= B= C= m= d= D= b Z z U u T recursive dereference-recursive regexp= file= include= exclude= exclude-dir= color=? colour=? max-count= context= after-context= before-context= label= binary-files= ignore-case invert-match count line-number", numbers: true }, "none", (c, o) => {
  for (const a of o.values("f", "file")) c.judge.reads(a);
  const files = o.has("e", "f", "regexp", "file") ? o.rest : o.rest.slice(1);
  for (const a of files) c.judge.reads(a, o.has("r", "R", "recursive", "dereference-recursive"));
});

/** Everything that would be lost with a whole system. */
const PRECIOUS = /^\/(|\x01\*\x02|bin|boot|dev|etc|home|lib|lib64|media|mnt|opt|proc|root|run|sbin|srv|sys|usr|var|var\/lib|usr\/(bin|lib|local|share)|home\/[^/]+)(\/\x01\*\x02)?$/; // eslint-disable-line no-control-regex

const rm: Rule = (c) => {
  const o = options(c, { ok: "r R f i I v d recursive force verbose interactive=? one-file-system preserve-root dir", harm: { "no-preserve-root": ["never", "Takes away the protection of the whole system."] } });
  const deep = o.has("r", "R", "recursive");
  for (const a of o.rest) {
    const path = c.judge.path(a) ?? (a.shape.startsWith("/") ? a.shape.replace(/\/{2,}/g, "/").replace(/(?<=.)\/$/, "") : null);
    const home = c.judge.around.home;
    // eslint-disable-next-line no-control-regex
    if (/^\0\/?(\x01\*\x02)?$/.test(a.shape) && a.shape.length > 1 && deep) c.judge.mark(a, "never", `If the variable in ${show(a)} is empty, this deletes the whole system.`);
    else if (deep && path !== null && (PRECIOUS.test(path) || path === home || path === `${home}/\x01*\x02`)) c.judge.mark(a, "never", `Deletes ${show(a)}, and with it the system or everything of a person.`);
    else c.judge.mark(o.rest.length === 1 ? c : a, "change", `Deletes ${show(a)}${deep ? " with everything in it" : ""}`, "no");
  }
  if (!o.rest.length) c.judge.mark(c, "change", "Deletes files", "no");
};

const find: Rule = (c) => {
  const plain = /^-(maxdepth|mindepth|name|iname|path|ipath|wholename|iwholename|regex|iregex|regextype|type|xtype|size|mtime|mmin|atime|amin|ctime|cmin|newer|anewer|cnewer|newer[aBcmt][aBcmt]|user|group|uid|gid|perm|links|inum|samefile|lname|ilname|fstype|used|printf|context)$/;
  const alone = /^(-(print|print0|ls|prune|quit|depth|d|mount|xdev|empty|readable|writable|executable|true|false|nouser|nogroup|daystart|follow|noleaf|and|a|or|o|not|warn|nowarn|ignore_readdir_race|H|L|P|O\d)|!|\(|\)|,)$/;
  const from: Arg[] = [];
  c.judge.mark(c, "look", "Looks for files");
  let i = 0;
  while (i < c.args.length && !/^(-(?![HLPO]\d?$)|!|\()/.test(c.args[i]!.shape)) from.push(c.args[i++]!);
  for (const a of from) if (a.loose) c.judge.mark(a, "unclear", `${show(a)} is not known before, and could turn into an option for find.`);
  for (; i < c.args.length; i++) {
    const a = c.args[i]!;
    const option = a.text ?? "";
    if (a.loose || a.text === null) c.judge.mark(a, "unclear", `${show(a)} is not known before, and could turn into an option for find.`);
    else if (alone.test(option)) continue;
    else if (plain.test(option)) i++;
    else if (option === "-delete") c.judge.mark(a, "change", "Deletes every file that it finds", "no");
    else if (/^-(fprint|fprint0|fls|fprintf)$/.test(option)) {
      const file = c.args[++i];
      if (file) c.judge.writes(file);
    } else if (/^-(exec|execdir|ok|okdir)$/.test(option)) {
      const end = c.args.findIndex((x, n) => n > i && (x.text === ";" || (x.text === "+" && c.args[n - 1]!.text === "{}")));
      if (end < 0) return c.judge.mark(a, "unclear", 'The end of this command (";") is missing.');
      // What find puts in starts with the folder, so it is an option only if the folder is one.
      const file = (x: Arg): Arg => (x.text?.includes("{}") ? { ...x, text: null, shape: x.text.replaceAll("{}", from[0]?.text ? `${from[0].text}/\0` : "./\0"), loose: false } : x);
      c.judge.run(c.args.slice(i + 1, end).map(file), { from: a.from, to: c.args[end]!.to });
      i = end;
    } else c.judge.mark(a, "unclear", `RunbookAI does not know what find does with ${option}.`);
  }
};

const xargs: Rule = (c) => {
  const o = options(c, { first: true, ok: "0 r t x n= P= L= l=? I= i=? d= s= a= E= null no-run-if-empty max-args= max-procs= max-lines= replace=? delimiter= arg-file= verbose exit", harm: { p: ["unclear", "Waits for an answer"] } });
  const place = o.value("I")?.text ?? (o.has("i", "replace") ? (o.value("i", "replace")?.text ?? "{}") : null);
  const file = o.value("a", "arg-file");
  if (file) c.judge.reads(file);
  const tail = place === null ? [...o.rest, unknown(c)] : o.rest.map((a) => (a.text?.includes(place) ? { ...a, text: null, shape: a.text.replaceAll(place, "\0"), loose: a.text.startsWith(place) } : a));
  if (o.rest.length) c.judge.run(tail, c);
  else c.judge.mark(c, "look", "Shows its input as words");
};

/** Programs that write into the second file that they get. */
const second = (says: string, k: Known, reads = true): Rule =>
  looks(says, k, "none", (c, o) => {
    if (reads && o.rest[0]) c.judge.reads(o.rest[0]);
    if (o.rest[1]) c.judge.writes(o.rest[1]);
  });

const dd: Rule = (c) => {
  c.judge.mark(c, "look", "Copies bytes");
  for (const a of c.args) {
    const [key] = start(a).split("=", 1);
    const value: Arg = { ...a, shape: a.shape.slice(key!.length + 1), text: a.text?.slice(key!.length + 1) ?? null };
    if (key === "of") c.judge.writes(value);
    else if (key === "if") c.judge.reads(value);
    else if (!/^(bs|ibs|obs|count|skip|seek|status|iflag|oflag|conv|iseek|oseek)$/.test(key!) || !a.shape.includes("=")) c.judge.mark(a, "unclear", `RunbookAI does not know what dd does with ${show(a)}.`);
  }
};

const move =
  (says: string): Rule =>
  (c) => {
    // scp -i takes a key to log in with. It does not copy it.
    const files = c.args.filter((a, i) => !a.shape.startsWith("-") && !(c.name === "scp" && /^-[iPFlocJ]$/.test(c.args[i - 1]?.text ?? "")));
    for (const a of files.slice(0, -1)) c.judge.reads(a);
    c.judge.mark(c, "change", `${says} ${names(files.slice(0, -1))} to ${files.length > 1 ? show(files.at(-1)!) : "…"}`, "no");
  };

const jqFiles = (c: Call, o: ReturnType<typeof options>) => {
  const program = o.has("f", "from-file") ? undefined : o.rest[0];
  if (program && /\$ENV|\benv\b|\bget_search_list\b/.test(program.shape)) c.judge.mark(program, "secret", "Reads the settings of the program, and those can have passwords in them.");
  if (!o.has("n", "null-input")) for (const a of program ? o.rest.slice(1) : o.rest) c.judge.reads(a);
};

/** less +!command starts a program. */
const plus = (c: Call, o: ReturnType<typeof options>) => {
  for (const a of o.rest) if (/^\+(?!\d*[gGF]?$)/.test(a.shape)) c.judge.mark(a, "unclear", `${show(a)} is a command for ${c.name}, and those can start programs.`);
};

export const FILES: Record<string, Rule> = {
  cat: shows, head: shows, tail: shows, tac: shows, nl: shows, wc: looks("Counts lines", ANY, "all"), rev: shows, strings: shows, od: shows, hexdump: shows, zcat: shows,
  cut: text, tr: looks("Works on text, and shows the result", ANY), paste: text, comm: text, join: text, fold: text, fmt: text, expand: text, unexpand: text, column: text, numfmt: looks("Works on text, and shows the result", ANY),
  base64: text, base32: text, md5sum: text, sha1sum: text, sha256sum: text, sha512sum: text, cksum: text, b2sum: text,
  ls: looks("Lists files", ANY), stat: looks("Shows facts about files", ANY), du: looks("Shows how much space files take", ANY), df: looks("Shows how full the disks are", ANY),
  basename: looks("Takes a path apart", ANY), dirname: looks("Takes a path apart", ANY), realpath: looks("Shows where a path leads", ANY), readlink: looks("Shows where a path leads", ANY),
  grep, egrep: grep, fgrep: grep, zgrep: grep,
  diff: looks("Compares files", { ok: "u U= c C= y q r N a b B w i s W= I= x= p t E Z L= brief unified=? context=? side-by-side recursive new-file ignore-all-space ignore-space-change ignore-blank-lines ignore-case color=? width= suppress-common-lines report-identical-files strip-trailing-cr label= exclude=" }, "all"),
  cmp: looks("Compares files", { ok: "s l b n= i= silent quiet verbose print-bytes bytes= ignore-initial=" }, "all"),
  rg: looks("Searches in text", { ok: "i v n N c l L o q s S w x F P U u uu uuu a H I e= f= g= t= T= A= B= C= m= M= j= r= d= E= ignore-case invert-match line-number no-line-number count count-matches files files-with-matches files-without-match only-matching quiet smart-case word-regexp fixed-strings pcre2 multiline hidden no-ignore no-ignore-vcs no-messages no-heading heading no-filename with-filename json column color= colors= stats sort= sortr= vimgrep trim type= type-not= glob= iglob= max-count= max-depth= max-columns= context= after-context= before-context= regexp= threads= text", harm: { "pre=": ["unclear", "Starts a program for every file."] } }, "none", (c, o) => {
    for (const a of o.has("e", "regexp", "files") ? o.rest : o.rest.slice(1)) c.judge.reads(a, o.has("hidden", "uu", "u"));
  }),
  fd: looks("Looks for files", { ok: "H I u s i g F a l L p 0 1 q hidden no-ignore unrestricted case-sensitive ignore-case glob fixed-strings absolute-path list-details follow full-path print0 quiet d= t= e= E= S= c= max-depth= min-depth= type= extension= exclude= size= changed-within= changed-before= owner= color= max-results=", harm: { "x=": ["unclear", "Starts a program for every file."], "X=": ["unclear", "Starts a program with all files."], "exec=": ["unclear", "Starts a program for every file."], "exec-batch=": ["unclear", "Starts a program with all files."] } }),
  sort: looks("Sorts lines", { ok: "b d f g h i M n R r V c C s u z m k= t= S= numeric-sort human-numeric-sort general-numeric-sort version-sort reverse unique key= field-separator= ignore-case check=? stable zero-terminated buffer-size= parallel= month-sort ignore-leading-blanks o= output=" }, "all", (c, o) => {
    for (const a of o.values("o", "output")) c.judge.writes(a);
  }),
  uniq: second("Leaves out repeated lines", { ok: "c d D i u z f= s= w= count repeated unique ignore-case skip-fields= skip-chars= check-chars= zero-terminated all-repeated=? group=?" }),
  xxd: second("Shows bytes", { ok: "a b C c= e E g= h i l= n= o= p ps r s= u v" }),
  file: looks("Says what kind of file it is", { ok: "b i L h k N z s F= brief mime mime-type mime-encoding dereference no-dereference keep-going separator= uncompress raw r" }),
  tree: looks("Lists files", { ok: "a d f i l x s h u g p D C n N q r t v Q S A J X F L= P= I= noreport dirsfirst du si prune ignore-case charset= filelimit= sort= gitignore" }),
  less: looks("Shows a file", { ok: "R S F X N n i I r E e M m q Q RAW-CONTROL-CHARS chop-long-lines quit-if-one-screen no-init LINE-NUMBERS" }, "all", plus),
  more: looks("Shows a file", { ok: "d l f p c s u" }, "all", plus),
  jq: looks("Reads JSON", { ok: "r j a s n c C M S e R tab seq stream slurp raw-output raw-input null-input compact-output color-output monochrome-output sort-keys exit-status ascii-output join-output raw-output0 arg= argjson= f= from-file= indent= args jsonargs unbuffered" }, "none", jqFiles),
  yq: looks("Reads YAML", { ok: "r P N C M e n j o= p= I= prettyPrint no-doc colors no-colors exit-status null-input tojson output-format= input-format= indent= unwrapScalar=? raw-output", harm: { i: ["change", "Writes the result into the file", "no"], inplace: ["change", "Writes the result into the file", "no"], "s=": ["change", "Writes the result into several files", "no"], "from-file=": ["unclear", "Runs a program out of a file."] } }, "but first", (c, o) => {
    const program = o.rest[0];
    if (program && /\benv\b|\bstrenv\b|\benvsubst\b|\bload/.test(program.shape)) c.judge.mark(program, "secret", "Reads settings or other files, and those can have passwords in them.");
  }),
  sed, awk, gawk: awk, mawk: awk, nawk: awk,
  find, xargs, dd, rm,
  tee: (c) => {
    const o = options(c, { ok: "a i p append ignore-interrupts output-error=?" });
    c.judge.mark(c, "look", "Shows its input");
    for (const a of o.rest) c.judge.writes(a);
  },
  cp: move("Copies"), mv: move("Moves"), install: move("Copies"), rsync: move("Copies"), scp: (c) => {
    for (const a of c.args) if (/^(-o|-S|-F|-J)/.test(a.shape)) c.judge.mark(a, "unclear", "This setting can start a program or go over another computer.");
    for (const a of c.args) if (/^[^/]*:/.test(a.shape) && !a.shape.startsWith("-")) c.judge.contact(a, literal(start(a).replace(/^.*@/, "").replace(/:.*$/s, ""), a), true);
    move("Copies")(c);
  },
  rmdir: changes((c) => `Deletes the empty folder ${names(c.args)}`, "yes"), mkdir: changes((c) => `Makes the folder ${names(c.args)}`, "yes"), touch: changes((c) => `Makes the file ${names(c.args)}, or changes its date`, "yes"),
  ln: changes((c) => `Makes a link to ${names(c.args, 1)}`, "yes"), chmod: changes((c) => `Changes who may use ${names(c.args.slice(1))}`), chown: changes((c) => `Changes who owns ${names(c.args.slice(1))}`), chgrp: changes((c) => `Changes who owns ${names(c.args.slice(1))}`),
  truncate: changes((c) => `Cuts off what is in ${names(c.args.filter((a) => !/^[+<>%/]?\d+[KMGT]?B?$/.test(a.text ?? "")))}`, "no"),
  shred: changes((c) => `Destroys ${names(c.args)}`, "no"), gzip: changes("Packs files, and deletes the originals", "yes"), gunzip: changes("Unpacks files, and deletes the packed ones", "yes"), tar: (c) => {
    const o = c.args[0]?.text ?? "";
    // --to-command, --checkpoint-action and -I start programs, so only the short form is read.
    if (/^-?t[vzjJf]*f?$/.test(o) && c.args.length === 2 && !c.args[1]!.shape.startsWith("-")) c.judge.mark(c, "look", "Lists what is in an archive");
    else c.judge.mark(c, "change", "Packs or unpacks files", "no");
  },
  unzip: (c) => (c.args[0]?.text === "-l" && c.args.length === 2 ? c.judge.mark(c, "look", "Lists what is in an archive") : c.judge.mark(c, "change", "Unpacks files", "no")),
  mkfs: changes("Formats a disk", "no"), wipefs: changes("Formats a disk", "no"), fdisk: (c) => (c.args[0]?.text === "-l" ? c.judge.mark(c, "look", "Lists the disks") : c.judge.mark(c, "never", "Changes how a disk is divided.")),
};
for (const name of ["mkfs", "mkfs.ext4", "mkfs.xfs", "mkfs.btrfs", "wipefs", "parted", "sgdisk"]) FILES[name] = (c) => c.judge.mark(c, "never", `Formats or divides the disk ${names(c.args)}. Everything on it is lost.`);
