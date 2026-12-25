import type { Call } from "../judge";
import { show, type Arg } from "../words";
import { names, options, type Rule } from "./options";
import { sql } from "./sql";

const text = (a: Arg | undefined) => a?.text ?? "";

const aws: Rule = (c) => {
  const mark = c.judge.mark.bind(c.judge);
  const words = c.args.filter((a, i) => !a.shape.startsWith("-") && !c.args[i - 1]?.shape.startsWith("--"));
  const [service, action] = [text(words[0]), text(words[1])];
  for (const a of c.args) {
    if (/^--(endpoint-url|ca-bundle|no-verify-ssl|cli-binary-format|cli-input-json|cli-input-yaml)/.test(a.shape)) mark(a, "unclear", "Goes to another server, or takes options from a file.");
    // The AWS program opens files and addresses that stand in its options.
    if (/^(fileb?|https?):\/\//.test(a.shape)) mark(a, "unclear", "Takes a value from a file or an address.");
    if (a.loose) mark(a, "unclear", `${show(a)} is not known before, and could turn into an option for aws.`);
  }
  if (c.args.length === 1 && text(c.args[0]) === "--version") return mark(c, "look", "Shows the version");
  if (/get-secret-value|get-password|get-login|get-session-token|assume-role|get-authorization-token|credentials?$|get-federation-token|get-access-key-info|get-(id-)?token$|get-ephemeral/.test(action) || (service === "ssm" && /^get-parameter/.test(action) && c.args.some((a) => text(a) === "--with-decryption"))) return mark(c, "secret", "Shows a password or a login.");
  if (/^(get-function|get-function-configuration|describe-task-definition|get-app)$/.test(action)) return mark(c, "secret", "Shows the settings of a program, and those often have passwords in them.");
  if (service === "configure") return mark(c, action === "list" ? "look" : "change", action === "list" ? "Shows the settings" : "Changes the settings", "yes");
  if (service === "s3" && action === "ls") return mark(c, "look", "Lists stored files");
  if (service === "s3" && action === "cp" && text(words[3]) === "-") return mark(c, "look", "Shows a stored file");
  if (service === "logs" && action === "tail") return mark(c, "look", "Shows logs");
  // get-object and a few others write their answer into a file.
  if (/^(get-object|get-object-torrent|invoke|invoke-async|select-object-content|get-export|get-job-output|get-sdk|get-media)$/.test(action)) return mark(c, "change", action.startsWith("invoke") ? "Starts a function" : "Saves the answer as a file", "no");
  if (/^(describe|list|get|head|batch-get|filter|lookup|search|query|scan|estimate|check|view|test)(-|$)/.test(action) && !/^get-(login|object)/.test(action)) return mark(c, "look", `Shows ${action.replace(/^[a-z]+-/, "").replaceAll("-", " ") || service}`);
  if (/^(wait)$/.test(action)) return mark(c, "look", "Waits for something");
  if (service === "cloudtrail" && /^(stop|delete|update|put)/.test(action)) return mark(c, "never", "Switches off or changes the record of who did what.");
  if (/^(rb)$/.test(action) || /^delete-(bucket|db|table|volume|snapshot|file-system|key|cluster|stack)/.test(action) || (service === "s3" && action === "rm" && c.args.some((a) => text(a) === "--recursive"))) return mark(c, "never", "Deletes stored data for good.");
  if (action) return mark(c, "change", `Changes something in AWS: ${service} ${action}`, /^(delete|terminate|remove|purge|deregister)/.test(action) ? "no" : undefined);
  mark(c, "unclear", "RunbookAI does not know what this does.");
};

const gcloud: Rule = (c) => {
  const mark = c.judge.mark.bind(c.judge);
  const words = c.args.filter((a) => !a.shape.startsWith("-")).map(text);
  for (const a of c.args) if (a.loose || /^--(impersonate|access-token|configuration|flags-file|account)/.test(a.shape)) mark(a, "unclear", `${show(a)} can change what gcloud does.`);
  if (words.includes("print-access-token") || words.includes("print-identity-token") || (words[0] === "secrets" && words.includes("access"))) return mark(c, "secret", "Shows a password or a login.");
  if (words.some((w) => /^(ssh|scp|connect-to-serial-port|get-credentials|activate-service-account)$/.test(w))) return mark(c, "unclear", "Opens a connection or changes a login.");
  const verb = words.find((w) => /^(list|describe|read|tail|version|info|get-iam-policy|get-server-config|create|delete|update|deploy|set|add|remove|stop|start|reset|resize|rollback|patch|import|export|enable|disable|restart|promote-replica|failover)$/.test(w));
  if (/^(list|describe|read|tail|version|info|get-iam-policy|get-server-config)$/.test(verb ?? "")) return mark(c, "look", `Shows ${words.slice(0, 2).join(" ")}`);
  if (verb === "delete" && words.some((w) => /^(projects|instances|databases|disks|snapshots|buckets|clusters|backups)$/.test(w))) return mark(c, "never", "Deletes stored data for good.");
  if (verb) return mark(c, "change", `Changes something in Google Cloud: ${words.slice(0, 3).join(" ")}`, verb === "delete" ? "no" : undefined);
  mark(c, "unclear", "RunbookAI does not know what this does.");
};

const terraform: Rule = (c) => {
  const o = options(c, { first: true, single: true, ok: "version", harm: { "chdir=": ["unclear", "Works in another folder."] } });
  const [head, ...rest] = o.rest;
  const what = text(head);
  const mark = c.judge.mark.bind(c.judge);
  if (!head || what === "version") return mark(c, "look", "Shows the version");
  if (/^(show|output)$/.test(what) || (what === "state" && /^(show|pull)$/.test(text(rest[0])))) return mark(c, "secret", "Shows the whole state, and that often has passwords in it.");
  if (what === "state" && text(rest[0]) === "list") return mark(c, "look", "Lists what is managed");
  if (/^(plan|validate|providers|graph|console|test|init|get)$/.test(what)) return mark(c, "unclear", "Runs programs that the project names.");
  if (what === "destroy" || rest.some((a) => /^-?-destroy/.test(a.shape))) return mark(c, "never", "Deletes everything that the project has built.");
  if (/^(apply|import|taint|untaint|refresh|state|workspace|force-unlock)$/.test(what)) return mark(c, "change", `Changes what is built: ${names(c.args)}`, "no");
  mark(head, "unclear", `RunbookAI does not know terraform ${show(head)}.`);
};

const REDIS = /^(get|mget|exists|ttl|pttl|type|strlen|getrange|hget|hgetall|hmget|hkeys|hvals|hlen|hexists|llen|lrange|lindex|scard|smembers|sismember|srandmember|zcard|zrange|zscore|zrank|zcount|zrangebyscore|xlen|xrange|xinfo|scan|hscan|sscan|zscan|dbsize|info|ping|time|lastsave|role|keys|randomkey|object|memory|slowlog|latency|client|cluster|command)$/i;
const redis: Rule = (c) => {
  const o = options(c, { first: true, ok: "h= p= n= u= raw no-raw json csv 3 2 tls bigkeys memkeys hotkeys stat latency i= no-auth-warning c", harm: { "a=": ["secret", "Has a password in it."], "pass=": ["secret", "Has a password in it."], "eval=": ["unclear", "Runs a program."], pipe: ["unclear", "Runs whatever comes in."], "rdb=": ["change", "Saves the whole database as a file", "no"] } });
  for (const a of o.values("h")) c.judge.contact(a, a, false);
  for (const a of o.values("u")) c.judge.contact(a, /^rediss?:\/\/(?:[^@/]*@)?([\w.-]+)/.exec(a.text ?? "")?.[1] ?? { ...a, text: null }, false);
  const [what, sub] = [text(o.rest[0]), text(o.rest[1]).toLowerCase()];
  if (c.input.kind !== "none" && !what) return c.judge.mark(c, "unclear", "Runs whatever comes in.");
  if (/^(flushall|flushdb)$/i.test(what)) return c.judge.mark(c, "never", "Deletes the whole database.");
  const fine = /^(client)$/i.test(what) ? /^(list|info|id|getname)$/.test(sub) : /^(slowlog)$/i.test(what) ? /^(get|len)$/.test(sub) : /^latency$/i.test(what) ? /^(latest|history|doctor|graph)$/.test(sub) : /^cluster$/i.test(what) ? /^(info|nodes|slots|shards|keyslot|countkeysinslot|myid)$/.test(sub) : /^memory$/i.test(what) ? /^(usage|stats|doctor)$/.test(sub) : true;
  if (!what || (REDIS.test(what) && fine)) return c.judge.mark(c, "look", what ? "Reads from Redis" : "Looks at Redis");
  if (/^config$/i.test(what) && sub === "get") return c.judge.mark(c, "secret", "Shows settings, and those can have passwords in them.");
  c.judge.mark(c, "change", `Changes something in Redis: ${names(o.rest)}`, "no");
};

/** psql and mysql. The options before are the same idea with other letters. */
const database =
  (kind: "psql" | "mysql"): Rule =>
  (c: Call) => {
    const mark = c.judge.mark.bind(c.judge);
    const o =
      kind === "psql"
        ? options(c, { ok: "h= p= U= d= c= A t x q X w F= R= P= 1 l host= port= username= dbname= command= no-align tuples-only expanded quiet no-psqlrc no-password csv list field-separator= pset= single-transaction", harm: { "f=": ["unclear", "Runs commands out of a file."], "file=": ["unclear", "Runs commands out of a file."], "o=": ["change", "Writes a file", "no"], "output=": ["change", "Writes a file", "no"], "v=": ["unclear", "Changes the text of the command."], "set=": ["unclear", "Changes the text of the command."] } })
        : options(c, { ok: "h= P= u= D= e= B N s t H E host= port= user= database= execute= batch skip-column-names silent table vertical connect-timeout= raw r", harm: { "p=?": ["secret", "Has a password in it."], "password=?": ["secret", "Has a password in it."], "init-command=": ["unclear", "Runs another command first."], "defaults-extra-file=": ["unclear", "Takes options from a file."], "defaults-file=": ["unclear", "Takes options from a file."] } });
    for (const a of o.values("h", "host")) if (!a.shape.startsWith("/")) c.judge.contact(a, a, false);
    for (const a of [...o.values("d", "dbname"), ...o.rest]) {
      const address = /^postgres(?:ql)?:\/\/(?:[^@/]*@)?([^:/?]+)/.exec(a.shape)?.[1];
      if (address) c.judge.contact(a, address, false);
      else if (/=/.test(a.shape) || a.text === null) mark(a, "unclear", "It is not clear where this connects to.");
    }
    const commands = o.values("c", "command", "e", "execute");
    if (o.has("l", "list")) return mark(c, "look", "Lists the databases");
    if (!commands.length) {
      if (c.input.kind === "text") return sql(c, { text: c.input.text, shape: c.input.text, loose: false, from: c.from, to: c.to }, kind);
      return mark(c, "unclear", c.input.kind === "none" ? "Opens a database and waits for commands." : "Runs whatever comes in.");
    }
    for (const a of commands) sql(c, a, kind);
  };

export const CLOUD: Record<string, Rule> = { aws, gcloud, terraform, tofu: terraform, "redis-cli": redis, "valkey-cli": redis, psql: database("psql"), mysql: database("mysql"), mariadb: database("mysql") };
