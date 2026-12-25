import type { Call } from "../judge";
import { show, type Arg } from "../words";
import { names, options, type Known, type Rule } from "./options";

const text = (a: Arg | undefined) => a?.text ?? "";
const SECRETS = /^(secrets?|sealedsecrets?|externalsecrets?|serviceaccounts?\/token)([./,]|$)|,secrets?([./,]|$)/i;

const KUBE = "n= namespace= context= cluster= request-timeout= A all-namespaces l= selector= field-selector= o= output= show-labels sort-by= no-headers w watch watch-only chunk-size= ignore-not-found L= label-columns= show-managed-fields=? show-kind server-print=? R recursive v= h help";
const KUBE_HARM: Known["harm"] = { "kubeconfig=": ["unclear", "Uses other settings, and those can start programs."], "s=": ["unclear", "Goes to another server."], "server=": ["unclear", "Goes to another server."], "token=": ["unclear", "Uses another login."], "as=": ["unclear", "Acts as somebody else."], "k=": ["unclear", "Builds something out of a folder first."], "raw=": ["unclear", "Asks any address of the server."] } as const;
const KUBE_LOOKS: Record<string, [says: string, ok: string]> = {
  get: ["Lists", "f= filename="], describe: ["Shows", "show-events=? f= filename="], logs: ["Shows the logs of", "f follow c= container= p previous since= since-time= tail= timestamps all-containers=? all-pods=? prefix limit-bytes= max-log-requests= pod-running-timeout= insecure-skip-tls-verify-backend"], top: ["Shows how busy they are:", "containers cpu no-headers sort-by= sum"], events: ["Shows what happened", "for= types="],
  explain: ["Explains", "recursive api-version="], "api-resources": ["Lists what the cluster knows", "namespaced=? verbs= api-group= cached categories="], "api-versions": ["Lists what the cluster knows", ""], version: ["Shows the version", "client short"], wait: ["Waits for", "for= timeout= all f="],
};
const KUBE_CHANGES: Record<string, [says: (n: string) => string, back?: "yes" | "no"]> = {
  apply: [() => "Applies settings to the cluster", "yes"], create: [(n) => `Makes ${n}`, "yes"], replace: [() => "Replaces settings in the cluster", "no"], patch: [(n) => `Changes ${n}`, "yes"], edit: [(n) => `Changes ${n}`, "yes"], set: [(n) => `Changes ${n}`, "yes"], scale: [(n) => `Changes how many copies of ${n} run`, "yes"], autoscale: [(n) => `Lets ${n} grow and shrink by itself`, "yes"], label: [(n) => `Changes the labels of ${n}`, "yes"], annotate: [(n) => `Changes the notes of ${n}`, "yes"],
  expose: [(n) => `Makes ${n} reachable`, "yes"], run: [(n) => `Starts ${n}`, "yes"], cordon: [(n) => `Puts nothing new on the computer ${n}`, "yes"], uncordon: [(n) => `Allows new things on the computer ${n}`, "yes"], drain: [(n) => `Moves everything away from the computer ${n}`], taint: [(n) => `Keeps things away from the computer ${n}`, "yes"], cp: [() => "Copies files into or out of a container", "no"], debug: [(n) => `Starts another container next to ${n}`], attach: [(n) => `Connects to ${n}`], "port-forward": [(n) => `Opens a way to ${n}`, "yes"], proxy: [() => "Opens a way to the server", "yes"],
};

export const kubectl: Rule = (c) => {
  // The options of the cluster can stand before the command.
  const outer = options(c, { first: true, ok: KUBE, harm: { ...KUBE_HARM } });
  const [head, ...rest] = outer.rest;
  const what = text(head);
  if (!head) return c.judge.mark(c, "look", "Shows the help");
  const inner = (name: string, args = rest): Call => ({ ...c, name, args });
  const mark = c.judge.mark.bind(c.judge);

  if (what === "exec") {
    const at = rest.findIndex((a) => a.text === "--");
    const o = options({ ...inner("kubectl exec"), args: at < 0 ? rest : rest.slice(0, at) }, { ok: `${KUBE} i t stdin tty c= container= q quiet`, harm: { ...KUBE_HARM } });
    const command = at < 0 ? o.rest.slice(1) : rest.slice(at + 1);
    mark({ from: c.from, to: (o.rest[0] ?? head).to }, "look", `Goes into the container ${names(o.rest.slice(0, 1))}`);
    if (!command.length) return mark(c, "unclear", "It does not say what to run there.");
    return c.judge.run(command, { from: command[0]!.from, to: c.to }, c.input);
  }
  if (Object.hasOwn(KUBE_LOOKS, what)) {
    const [says, ok] = KUBE_LOOKS[what]!;
    const o = options(inner(`kubectl ${what}`), { ok: `${KUBE.replace(what === "logs" ? / o= output=/ : / R recursive/, "")} ${ok}`, harm: { ...KUBE_HARM } });
    mark(c, "look", o.rest.length ? `${says} ${names(o.rest)}` : says.replace(/ (they are|for|the logs of):?$/, ""));
    // "describe" hides the values.
    if (what === "get" && o.rest.some((a) => SECRETS.test(text(a)) || a.text === null) && (o.has("o", "output") || o.rest.some((a) => a.text === null)))
      if (o.rest.some((a) => SECRETS.test(text(a))) && !/^(name|wide)$/.test(text(o.value("o", "output")))) mark(c, "secret", "Shows the passwords in the cluster.");
    for (const a of o.values("f", "filename")) if (what !== "logs" && /^https?:/.test(a.shape)) mark(a, "unclear", "Asks an address first.");
    return;
  }
  const verb = text(rest.find((a) => !a.shape.startsWith("-")));
  if (what === "rollout") {
    const o = options(inner("kubectl rollout"), { ok: `${KUBE} watch=? revision= to-revision= timeout=`, harm: { ...KUBE_HARM } });
    const target = names(o.rest.slice(1)) || "everything that was named";
    if (verb === "status" || verb === "history") return mark(c, "look", verb === "status" ? `Shows how far the update of ${target} is` : `Lists the versions of ${target}`);
    if (verb === "undo") return mark(c, "change", `Takes ${target} back to ${o.has("to-revision") ? `version ${show(o.value("to-revision")!)}` : "the version before"}`, "yes");
    if (verb === "restart") return mark(c, "change", `Restarts ${target}, one copy after the other`);
    if (verb === "pause" || verb === "resume") return mark(c, "change", `${verb === "pause" ? "Stops" : "Continues"} the update of ${target}`, "yes");
    return mark(c, "unclear", "RunbookAI does not know this.");
  }
  if (what === "delete") {
    const o = options(inner("kubectl delete"), { ok: `${KUBE} f= filename= grace-period= now wait=? timeout= cascade=? force=? all` });
    const kinds = text(o.rest[0]).toLowerCase();
    if (/^(ns|namespaces?)([/,]|$)/.test(kinds)) return mark(c, "never", `Deletes the whole area ${names(o.rest.slice(1)) || show(o.rest[0]!)} with everything that runs in it.`);
    if (/^(pvc?|persistentvolume(claim)?s?|crds?|customresourcedefinitions?(\..*)?)([/,]|$)/.test(kinds)) return mark(c, "never", "Deletes stored data for good.");
    if (o.has("all") || o.has("A", "all-namespaces")) return mark(c, "never", `Deletes all ${names(o.rest)}, and not only the broken one.`);
    return mark(c, "change", `Deletes ${o.rest.length > 1 ? `${kinds} ${names(o.rest.slice(1))}` : names(o.rest) || "what the file says"}`, /^po(ds?)?([/,]|$)/.test(kinds) ? undefined : "no");
  }
  if (what === "config") return mark(c, /^(current-context|get-contexts|get-clusters|get-users)$/.test(verb) ? "look" : verb === "view" && !rest.some((a) => /^--raw|^--minify/.test(a.shape)) ? "look" : verb === "view" ? "secret" : "change", verb === "view" ? "Shows the settings for the cluster" : /^get|^current/.test(verb) ? "Shows which clusters there are" : "Changes which cluster is used", "yes");
  if (what === "auth" && /^(can-i|whoami)$/.test(verb)) return mark(c, "look", "Shows who may do what");
  if (what === "cluster-info" && !verb) return mark(c, "look", "Shows the cluster");
  if (what === "diff") return mark(c, "unclear", "This can start a program that the settings name.");
  if (Object.hasOwn(KUBE_CHANGES, what)) {
    const [says, back] = KUBE_CHANGES[what]!;
    const o = options(inner(`kubectl ${what}`), { any: true, ok: `${KUBE} f= filename= replicas= min= max= p= patch= type= image= port= target-port= name= overwrite dry-run=? force ignore-daemonsets delete-emptydir-data grace-period= c= to=` });
    const dry = o.values("dry-run").some((a) => /^(client|server)$/.test(text(a)));
    return dry ? mark(c, "look", "Only tries it out") : mark(c, "change", says(names(o.rest)), back);
  }
  mark(head, "unclear", `RunbookAI does not know kubectl ${show(head)}. It can be another program.`);
};

const helm: Rule = (c) => {
  const o = options(c, { ok: "n= namespace= kube-context= A all-namespaces a all o= output= max= revision= filter= f= q short date reverse l= selector= version= wait timeout= cleanup-on-fail recreate-pods", any: true, harm: { "kubeconfig=": ["unclear", "Uses other settings, and those can start programs."], "post-renderer=": ["unclear", "Starts another program."] } });
  const [head, ...rest] = o.rest;
  const what = text(head);
  const mark = c.judge.mark.bind(c.judge);
  if (/^(list|ls|status|history|hist|version|search|env)$/.test(what)) return mark(c, "look", `Shows what is installed in the cluster`);
  if (what === "get") return mark(c, /^(values|all|manifest|hooks)$/.test(text(rest[0])) ? "secret" : "look", "Shows settings, and those can have passwords in them.");
  const changes: Record<string, [string, ("yes" | "no")?]> = { rollback: ["Takes back to an older version:", "yes"], upgrade: ["Installs another version of", "yes"], install: ["Installs", "yes"], uninstall: ["Deletes", "no"], delete: ["Deletes", "no"], repo: ["Changes where programs come from", "yes"] };
  if (Object.hasOwn(changes, what)) return mark(c, "change", `${changes[what]![0]} ${names(rest)}`, changes[what]![1]);
  mark(head ?? c, "unclear", `RunbookAI does not know helm ${head ? show(head) : ""}. It can be another program.`);
};

const DOCKER_LOOKS: Record<string, [says: string, ok: string]> = {
  ps: ["Lists containers", "a q n= l s f= all quiet no-trunc size filter= format= last= latest"], logs: ["Shows the logs of", "f n= t follow tail= since= until= timestamps details"], images: ["Lists images", "a q f= all quiet no-trunc digests filter= format="], stats: ["Shows how busy they are:", "a all no-stream no-trunc format="], top: ["Shows what runs in", ""], port: ["Shows the ports of", ""], diff: ["Shows which files changed in", ""], version: ["Shows the version", "f= format="], info: ["Shows the state of Docker", "f= format="], events: ["Shows what happened", "f= since= until= filter= format="], history: ["Shows how an image was made:", "H q no-trunc quiet format= human"], search: ["Looks for images", "f= limit= no-trunc format="],
};
const DOCKER_CHANGES: Record<string, [says: string, back?: "yes" | "no"]> = {
  start: ["Starts", "yes"], stop: ["Stops", "yes"], restart: ["Restarts"], pause: ["Pauses", "yes"], unpause: ["Continues", "yes"], kill: ["Stops by force", "no"], rm: ["Deletes the container", "no"], rmi: ["Deletes the image", "yes"], run: ["Starts a new container:"], create: ["Makes a new container:", "yes"], cp: ["Copies files into or out of a container", "no"], build: ["Builds an image"], pull: ["Gets an image:", "yes"], push: ["Sends an image to the server:", "no"], tag: ["Names an image:", "yes"], rename: ["Renames", "yes"], update: ["Changes the limits of", "yes"], login: ["Logs in"], logout: ["Logs out"], commit: ["Makes an image of", "yes"], load: ["Loads an image", "yes"], import: ["Loads an image", "yes"],
};
const COMPOSE = "f= file= p= project-name= profile= project-directory= env-file= ansi= progress=";

const docker: Rule = (c) => {
  const mark = c.judge.mark.bind(c.judge);
  const o = options(c, { first: true, ok: "D debug", harm: { "H=": ["unclear", "Goes to another computer."], "host=": ["unclear", "Goes to another computer."], "c=": ["unclear", "Goes to another computer."], "context=": ["unclear", "Goes to another computer."], "config=": ["unclear", "Uses other settings."], version: ["look", "Shows the version"], v: ["look", "Shows the version"] } });
  let [head, ...rest] = o.rest;
  if (!head) return mark(c, "look", "Shows the help");
  if (text(head) === "compose") return compose({ ...c, name: "docker compose", args: rest });
  const groups: Record<string, Record<string, string>> = { container: { ls: "ps", list: "ps" }, image: { ls: "images", list: "images", rm: "rmi" } };
  if (Object.hasOwn(groups, text(head)) && rest[0]) {
    const sub = text(rest[0]);
    head = { ...rest[0], text: groups[text(head)]![sub] ?? sub };
    rest = rest.slice(1);
  }
  const what = text(head);
  const inner: Call = { ...c, name: `docker ${what}`, args: rest };
  if (what === "exec") return into(inner, "i t d u= w= interactive tty detach user= workdir=");
  if (what === "inspect") {
    const i = options(inner, { ok: "f= s format= size type=" });
    const format = i.value("f", "format");
    // Without a format, the settings of the container are in it.
    return format?.text && !/Env|json \.(Config)?\s*[\\}]|\{\{\s*(json )?\.\s*\}\}|Config\s*\}/.test(format.text) ? mark(c, "look", `Shows facts about ${names(i.rest)}`) : mark(c, "secret", "Shows all settings of the container, and those often have passwords in them.");
  }
  if (Object.hasOwn(DOCKER_LOOKS, what)) {
    const i = options(inner, { ok: DOCKER_LOOKS[what]![1] });
    if (what === "top" && i.rest.slice(1).some((a) => /e/.test(a.shape))) mark(c, "secret", "Shows the settings of programs, and those can have passwords in them.");
    return mark(c, "look", i.rest.length ? `${DOCKER_LOOKS[what]![0]} ${names(i.rest)}` : DOCKER_LOOKS[what]![0].replace(/ (they are|of|in):?$/, ""));
  }
  if (Object.hasOwn(DOCKER_CHANGES, what)) return mark(c, "change", `${DOCKER_CHANGES[what]![0]} ${names(rest)}`.trim(), DOCKER_CHANGES[what]![1]);
  if (/^(volume|network|system|builder|service|stack|node|swarm|secret|config|plugin)$/.test(what)) {
    const verb = text(rest.find((a) => !a.shape.startsWith("-")));
    if (/^(ls|list|df|ps)$/.test(verb) || (verb === "inspect" && /^(volume|network)$/.test(what))) return mark(c, "look", `Shows the ${what === "system" ? "space that Docker takes" : `${what}s`}`);
    if (/^(prune|rm)$/.test(verb) && /^(volume|system)$/.test(what)) return mark(c, what === "volume" || rest.some((a) => a.text === "--volumes") ? "never" : "change", what === "volume" ? "Deletes stored data for good." : "Deletes everything that is not running", "no");
    return mark(c, "change", `Changes the ${what}s`, "no");
  }
  mark(head, "unclear", `RunbookAI does not know docker ${show(head)}.`);
};

/** docker exec, docker compose exec */
function into(c: Call, ok: string): void {
  const o = options(c, { first: true, ok, harm: { "e=": ["unclear", "Changes a setting for the program."], "env=": ["unclear", "Changes a setting for the program."], privileged: ["unclear", "Gives the program all rights."] } });
  const [where, ...command] = o.rest;
  if (!where) return c.judge.mark(c, "unclear", "It does not say which container.");
  c.judge.mark({ from: c.from, to: where.to }, "look", `Goes into the container ${show(where)}`);
  if (!command.length) return c.judge.mark(c, "unclear", "It does not say what to run there.");
  c.judge.run(command, { from: command[0]!.from, to: c.to }, c.input);
}

function compose(c: Call): void {
  const mark = c.judge.mark.bind(c.judge);
  const o = options(c, { first: true, ok: COMPOSE });
  const [head, ...rest] = o.rest;
  const what = text(head);
  const inner: Call = { ...c, name: `docker compose ${what}`, args: rest };
  const looks: Record<string, [string, string]> = { ps: ["Lists containers", "a q all quiet services format= status= filter= no-trunc orphans"], logs: ["Shows the logs of", "f t n= follow tail= since= until= timestamps no-color no-log-prefix index="], images: ["Lists images", "q quiet format="], top: ["Shows which programs are running", ""], version: ["Shows the version", "short f="], ls: ["Lists projects", "a q all quiet format= filter="], port: ["Shows a port", "index= protocol="], events: ["Shows what happened", "json"] };
  if (what === "exec") return into(inner, "T d u= w= detach no-TTY user= workdir= index=");
  if (Object.hasOwn(looks, what)) {
    const i = options(inner, { ok: looks[what]![1] });
    return mark(c, "look", i.rest.length ? `${looks[what]![0]} ${names(i.rest)}` : looks[what]![0].replace(/ of$/, ""));
  }
  if (what === "config") return mark(c, "secret", "Shows all settings, and those often have passwords in them.");
  if (what === "down") return rest.some((a) => /^(-v|--volumes)$/.test(text(a))) ? mark(c, "never", "Stops everything, and deletes stored data for good.") : mark(c, "change", "Stops everything, and deletes the containers", "yes");
  const says: Record<string, [string, ("yes" | "no")?]> = { up: ["Starts", "yes"], start: ["Starts", "yes"], stop: ["Stops", "yes"], restart: ["Restarts"], kill: ["Stops by force", "no"], rm: ["Deletes the containers of", "yes"], pull: ["Gets images for", "yes"], build: ["Builds images for"], run: ["Starts a new container of"], pause: ["Pauses", "yes"], unpause: ["Continues", "yes"], cp: ["Copies files into or out of a container", "no"], push: ["Sends images to the server", "no"], create: ["Makes containers for", "yes"] };
  if (Object.hasOwn(says, what)) return mark(c, "change", `${says[what]![0]} ${names(rest) || "everything"}`, says[what]![1]);
  mark(head ?? c, "unclear", `RunbookAI does not know docker compose ${head ? show(head) : ""}.`);
}

export const CONTAINERS: Record<string, Rule> = { kubectl, k: kubectl, oc: kubectl, helm, docker, podman: docker, "docker-compose": (c) => compose({ ...c, name: "docker compose" }) };
