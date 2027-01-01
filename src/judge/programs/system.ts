import type { Call } from "../judge";
import { show } from "../words";
import { changes, isHelp, looks, names, options, type Known, type Rule } from "./options";

const ANY: Known = { any: true };
const who = looks("Shows who is logged in", ANY);

const UNIT_LOOKS = /^(status|show|cat|is-active|is-failed|is-enabled|is-system-running|list-units|list-unit-files|list-timers|list-sockets|list-dependencies|list-jobs|get-default|help)$/;
const UNIT_SAYS: Record<string, [string, ("yes" | "no")?]> = {
  start: ["Starts", "yes"], stop: ["Stops", "yes"], restart: ["Restarts"], reload: ["Loads the settings again for"], "try-restart": ["Restarts"], "reload-or-restart": ["Restarts"], enable: ["Starts from now on with the computer:", "yes"], disable: ["Does not start with the computer any more:", "yes"],
  mask: ["Blocks", "yes"], unmask: ["Allows again", "yes"], kill: ["Stops by force", "no"], "daemon-reload": ["Reads all service files again"], "reset-failed": ["Forgets the errors of"], reboot: ["Restarts the whole computer", "no"], poweroff: ["Switches the computer off", "no"], halt: ["Switches the computer off", "no"], isolate: ["Stops everything except for", "no"],
};
const systemctl: Rule = (c) => {
  const o = options(c, { ok: "l a q n= o= t= p= H= M= no-pager all quiet full failed lines= output= type= state= property= user system plain no-legend value now no-block f force", harm: { "root=": ["unclear", "Works on another system."] } });
  const [what, ...units] = o.rest;
  const text = what?.text ?? (what ? "" : "list-units");
  if (o.has("H", "M")) c.judge.mark(c, "unclear", "Works on another computer.");
  if (UNIT_LOOKS.test(text)) return c.judge.mark(c, "look", units.length ? `Shows the state of ${names(units)}` : "Shows the state of the services");
  const [says, back] = Object.hasOwn(UNIT_SAYS, text) ? UNIT_SAYS[text]! : [];
  if (says) c.judge.mark(c, "change", `${says} ${names(units)}`.trim(), back);
  else c.judge.mark(what ?? c, "unclear", `RunbookAI does not know systemctl ${what ? show(what) : ""}.`);
};

const service: Rule = (c) => {
  const [unit, what] = c.args;
  if (what?.text === "status" && c.args.length === 2) c.judge.mark(c, "look", `Shows the state of ${show(unit!)}`);
  else if (/^(start|stop|restart|reload)$/.test(what?.text ?? "")) c.judge.mark(c, "change", `${{ start: "Starts", stop: "Stops", restart: "Restarts", reload: "Loads the settings again for" }[what!.text!]} ${show(unit!)}`);
  else c.judge.mark(c, "unclear", "RunbookAI does not know what this does.");
};

const ip: Rule = (c) => {
  const o = options(c, { ok: "4 6 br brief c s d o j p json pretty stats details color=? family=", single: true });
  const [thing, what] = o.rest;
  const things = /^(a|addr|address|l|link|r|route|n|neigh|neighbour|ru|rule|maddr|tunnel)$/;
  if (things.test(thing?.text ?? "") && (!what || /^(show|list|ls|s|get)$/.test(what.text ?? ""))) c.judge.mark(c, "look", "Shows the network");
  else c.judge.mark(c, "change", "Changes the network", "no");
};

/** Options of package managers that only change what is shown. */
const SHOWN = /^(-(a|g|l|n|q|s|v|i|u|A|N)|--(all|global|long|json|parseable|depth|depth=\w+|prod|production|dev|installed|upgradable|upgradeable|outdated|uptodate|names-only|quiet|verbose|versions|available|formula|cask|format=\w+|files|omit=\w+|include=\w+|no-pager|user|local))$/;
const packages =
  (looksFor: RegExp): Rule =>
  (c) => {
    const what = c.args.find((a) => !a.shape.startsWith("-"));
    if (isHelp(c)) return c.judge.mark(c, "look", "Shows the version");
    if (!what || !looksFor.test(what.text ?? "")) return c.judge.mark(c, "change", `${what?.text === "install" || what?.text === "add" ? "Installs" : "Changes"} programs${what?.text === "install" ? `: ${names(c.args.filter((a) => a !== what))}` : ""}`);
    for (const a of c.args) if (a.loose || (a.shape.startsWith("-") && !SHOWN.test(a.text ?? ""))) c.judge.mark(a, "unclear", `RunbookAI does not know what ${c.name} does with ${show(a)}.`);
    c.judge.mark(c, "look", "Shows what is installed");
  };

/** "npm view owner/name" and "npm view git+ssh://..." start git, which talks to another server. Names like @scope/name do not. */
const npm: Rule = (c) => {
  packages(/^(ls|list|view|info|outdated|root|prefix)$/)(c);
  for (const a of c.args) if (/[/:]/.test(a.text ?? "") && !a.shape.startsWith("-") && !/^@[\w.-]+\/[\w.-]+(@[^/:]*)?$/.test(a.text ?? "")) c.judge.mark(a, "unclear", `npm can start git for ${show(a)}.`);
};

/** Only these options, and with `words` also other words. Everything else changes something. */
const only =
  (says: string, allowed: RegExp, otherwise: string, back?: "yes" | "no", words = false): Rule =>
  (c) =>
    c.args.every((a) => a.text !== null && (allowed.test(a.text) || (words && !a.text.startsWith("-")))) ? c.judge.mark(c, "look", says) : c.judge.mark(c, "change", otherwise, back);

const apache: Rule = (c) => (c.args.length === 1 && /^(-t|-v|-S|configtest|status)$/.test(c.args[0]!.text ?? "") ? c.judge.mark(c, "look", "Checks the settings of Apache") : c.judge.mark(c, "change", "Starts, stops or reloads Apache"));
/** These load settings of the project that they stand in, and those can name programs. */
const project: Rule = (c) => c.judge.mark(c, "unclear", `${c.name} can run programs that the project names.`);

export const SYSTEM: Record<string, Rule> = {
  uptime: looks("Shows how long the computer is running", ANY), free: looks("Shows how full the memory is", ANY), uname: looks("Shows the system", ANY), nproc: looks("Shows the number of processors", ANY), arch: looks("Shows the system", ANY), lscpu: looks("Shows the processor", ANY), lsmod: looks("Shows parts of the system", ANY),
  whoami: who, id: who, groups: who, who, w: who, last: who, tty: who,
  hostname: only("Shows the name of the computer", /^(-[fisdIA]|--(fqdn|short|ip-address|all-ip-addresses))$/, "Changes the name of the computer", "yes"),
  date: (c) => {
    const o = options(c, { ok: "u R I=? d= r= utc universal rfc-email iso-8601=? date= reference= rfc-3339=", harm: { "s=": ["change", "Sets the clock", "no"], "set=": ["change", "Sets the clock", "no"] } });
    const wrong = o.rest.filter((a) => !a.shape.startsWith("+"));
    if (wrong.length) c.judge.mark(c, "change", "Sets the clock", "no");
    else c.judge.mark(c, "look", "Shows the time");
  },
  ps: (c) => {
    const o = options(c, { any: true, ok: "o= p= u= C= t= g= s= e f a A x l F H y w L T c j N U= G= sort= format= pid= user= ppid= forest no-headers cols= width=" });
    // Without a dash, "e" shows the settings of every program.
    if (o.rest.some((a) => a.text === null || /^[a-z]*e[a-z]*$/i.test(a.text)) || c.args.some((a) => /environ/.test(a.shape))) c.judge.mark(c, "secret", "Shows the settings of programs, and those can have passwords in them.");
    else c.judge.mark(c, "look", "Shows which programs are running");
  },
  top: looks("Shows which programs are running", { ok: "b c n= d= p= u= o= w=? H i s S 1 E= e=" }), htop: (c) => c.judge.mark(c, "unclear", "This waits for keys."),
  pgrep: looks("Looks for a program", { ok: "a l f u= U= x n o c v P= t= s= i list-name list-full full count newest oldest exact parent= euid= uid= ignore-case d= delimiter=" }), pidof: looks("Looks for a program", { ok: "s x c o= q" }), pstree: looks("Shows which programs are running", { ok: "a p u h l n s t A U c g H=" }),
  vmstat: looks("Shows how busy the computer is", { ok: "a w n m s d D t S= p= unit= active stats disk timestamp wide" }), iostat: looks("Shows how busy the disks are", { ok: "c d h k m N s t V x y z p=? j= o= human pretty" }), mpstat: looks("Shows how busy the processors are", { ok: "A u V n T P= I= N= o=" }), dstat: (c) => c.judge.mark(c, "unclear", "This does not end."),
  lsof: looks("Shows open files", { ok: "i=? n P p= u= c= t a l d= s=? U R r=? w + b L" }), fuser: only("Shows who uses a file", /^-[vmun46]+$/, "Stops programs", "no", true),
  ss: looks("Shows network connections", { ok: "a l t u n p s o e m i r 4 6 x w H O Z all listening tcp udp numeric processes summary options extended memory info resolve ipv4 ipv6 unix no-header oneline f= family=" }), netstat: looks("Shows network connections", { ok: "a l t u n p s r i e c o v 4 6 W all listening tcp udp numeric program statistics route interfaces wide" }),
  ip, ifconfig: (c) => (c.args.length < 2 ? c.judge.mark(c, "look", "Shows the network") : c.judge.mark(c, "change", "Changes the network", "no")), route: only("Shows the network", /^-(n|e|ee)$/, "Changes the network", "no"), arp: only("Shows the network", /^-(a|n|an|e|v)$/, "Changes the network", "no"),
  lsblk: looks("Shows the disks", { ok: "a b d e= f i J l m n o= O p P r S t x= fs json list paths output= bytes noheadings" }), findmnt: looks("Shows the disks", { ok: "a A D J l n o= r t= T= S= M= u json output= target= source= types= noheadings" }), mount: only("Shows the disks", /^-l$/, "Adds a disk", "yes"), umount: changes((c) => `Takes the disk ${names(c.args)} away`, "yes"),
  dmesg: looks("Shows messages of the system", { ok: "T H x k u e l= f= t L=? w W human ctime level= facility= decode kernel userspace color=? nopager follow time-format= since= until=", harm: { C: ["change", "Deletes the messages of the system", "no"], c: ["change", "Deletes the messages of the system", "no"], clear: ["change", "Deletes the messages of the system", "no"], "read-clear": ["change", "Deletes the messages of the system", "no"] } }),
  journalctl: looks("Shows messages of the services", { ok: "u= n=? f x e b=? k r a q o= p= S= U= t= g= N F= m no-pager unit= user-unit= lines=? follow since= until= priority= boot=? dmesg reverse output= output-fields= grep= identifier= catalog pager-end all quiet utc no-hostname no-tail list-boots disk-usage system user case-sensitive=? facility= fields", harm: { "vacuum-size=": ["change", "Deletes old messages", "no"], "vacuum-time=": ["change", "Deletes old messages", "no"], "vacuum-files=": ["change", "Deletes old messages", "no"], rotate: ["change", "Starts new message files"], flush: ["change", "Moves the messages to the disk"] } }),
  sysctl: looks("Shows settings of the system", { ok: "a n e N b r= all values names pattern=", harm: { w: ["change", "Changes a setting of the system", "yes"], write: ["change", "Changes a setting of the system", "yes"], p: ["change", "Loads settings of the system", "no"], system: ["change", "Loads settings of the system", "no"] } }, "none", (c, o) => {
    for (const a of o.rest) if (/=/.test(a.shape) || a.text === null) c.judge.mark(a, "change", "Changes a setting of the system", "yes");
  }),
  ulimit: only("Shows limits", /^-[HS]?[acdefilmnpqrstuvx]$/, "Changes limits"), getconf: looks("Shows settings of the system", ANY), locale: looks("Shows the language", ANY), getent: (c) => (/^(g?shadow)$/.test(c.args[0]?.text ?? "shadow") ? c.judge.mark(c, "secret", "Shows password entries.") : c.judge.mark(c, "look", "Shows an entry of the system")),
  systemctl, service, timedatectl: only("Shows the time", /^(status|show|timesync-status|list-timezones)$/, "Changes the clock", "yes"), hostnamectl: only("Shows the name of the computer", /^(status)$/, "Changes the name of the computer", "yes"), loginctl: only("Shows who is logged in", /^(list-sessions|list-users|--no-pager)$/, "Changes who is logged in", "no"),
  crontab: (c) => (c.args.length === 1 && c.args[0]!.text === "-l" ? c.judge.mark(c, "look", "Shows the timetable") : c.judge.mark(c, "change", c.args.some((a) => a.text === "-r") ? "Deletes the whole timetable" : "Changes the timetable", "no")),
  reboot: changes("Restarts the whole computer", "no"), shutdown: changes("Switches the computer off", "no"), poweroff: changes("Switches the computer off", "no"), halt: changes("Switches the computer off", "no"),
  useradd: changes("Makes a new person", "yes"), userdel: changes("Deletes a person", "no"), usermod: changes("Changes a person", "no"), passwd: changes("Changes a password", "no"), chpasswd: changes("Changes a password", "no"), visudo: changes("Changes who has all rights", "no"),
  iptables: (c) => (c.args.length > 0 && c.args.every((a) => /^(-L|-S|-n|-v|--line-numbers|-nvL|-nL|-vnL|-t|nat|filter|mangle|raw|INPUT|OUTPUT|FORWARD|--list|--list-rules|--numeric|--verbose)$/.test(a.text ?? "")) ? c.judge.mark(c, "look", "Shows the firewall") : c.judge.mark(c, "change", "Changes the firewall", "no")),
  ufw: only("Shows the firewall", /^(status|verbose|numbered)$/, "Changes the firewall", "yes"), nft: only("Shows the firewall", /^(list|ruleset|tables|chains|-n|-a)$/, "Changes the firewall", "no"),
  auditctl: only("Shows what is recorded", /^-(l|s)$/, "Changes what is recorded about this computer", "no"), swapoff: changes("Switches the swap space off", "yes"), swapon: only("Shows the swap space", /^(-s|--show|--summary)$/, "Switches swap space on", "yes"),
  logrotate: looks("Tries out how logs would be cut", { ok: "v verbose", harm: { f: ["change", "Cuts all logs now", "no"], force: ["change", "Cuts all logs now", "no"] } }, "none", (c) => {
    if (!c.args.some((a) => /^(-d|--debug)$/.test(a.text ?? ""))) c.judge.mark(c, "change", "Cuts logs", "no");
  }),
  apt: packages(/^(list|show|search|policy)$/), "apt-get": packages(/^(?!)/), "apt-cache": packages(/^(show|search|policy|depends|rdepends|madison)$/), yum: packages(/^(list|info|search|history|repolist)$/), dnf: packages(/^(list|info|search|history|repolist)$/), apk: packages(/^(info|list|search)$/), brew: packages(/^(list|info|search|outdated|deps)$/), snap: packages(/^(list|info|find)$/),
  npm, pnpm: project, yarn: project, npx: project, cargo: project, pip: packages(/^(list|show|freeze|check)$/), pip3: packages(/^(list|show|freeze|check)$/), gem: packages(/^(list|info)$/), dpkg: only("Shows what is installed", /^(-l|-L|-s|-S|--list|--listfiles|--status|--search|--print-architecture)$/, "Changes programs", "no", true),
  rpm: (c) => (/^-q[aildcpRV]*$/.test(c.args[0]?.text ?? "") && c.args.slice(1).every((a) => a.text !== null && !a.text.startsWith("-")) ? c.judge.mark(c, "look", "Shows what is installed") : c.judge.mark(c, "change", "Changes programs", "no")),
  nginx: (c) => (c.args.length && c.args.every((a) => /^-[tTvVq]$/.test(a.text ?? "")) ? c.judge.mark(c, "look", "Checks the settings of nginx") : c.judge.mark(c, "change", "Starts, stops or reloads nginx")),
  apachectl: apache, apache2ctl: apache,
  make: project,
};
export const version = (c: Call): boolean => isHelp(c);
