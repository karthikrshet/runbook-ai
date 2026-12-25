import type { Call } from "../judge";
import { show, start, type Arg } from "../words";
import { looks, options, type Options, type Rule } from "./options";

/** The computer in a web address. */
export function hostOf(a: Arg): string | null {
  const text = start(a);
  const found = /^(?:(https?):\/\/)?(?:[^/@\s?#\\]*@)?(\[[\da-fA-F:]+\]|[A-Za-z0-9.-]+)(:\d+)?(?=[/?#]|$)/.exec(text);
  // If something unknown comes right after the name, the name could go on.
  if (!found || (found[0].length === text.length && a.text === null)) return null;
  return found[2]!.toLowerCase();
}

function web(c: Call, a: Arg, carries: boolean): void {
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(start(a))?.[1]?.toLowerCase();
  if (scheme === "file") return c.judge.reads(a);
  if (scheme && scheme !== "http" && scheme !== "https") return c.judge.mark(a, "unclear", `RunbookAI does not know addresses with ${scheme}://.`);
  if (/^[^/?#]*\\/.test(start(a).replace(/^https?:\/\//i, ""))) return c.judge.mark(a, "unclear", "This address can be read in two ways.");
  const host = hostOf(a);
  c.judge.contact(a, host === null ? { ...a, text: null } : host, carries || a.text === null || /[?]/.test(a.text));
}

const curl: Rule = (c) => {
  const o = options(c, {
    ok: "s S f L i I v k m= w= X= H= G g N 4 6 # A= e= u= o= d= T= F= O J z= r= compressed fail fail-with-body location silent show-error include head verbose insecure max-time= connect-timeout= retry= retry-delay= retry-max-time= retry-all-errors retry-connrefused write-out= request= header= get globoff no-buffer user-agent= referer= user= output= data= data-raw= data-binary= data-urlencode= json= form= upload-file= remote-name http1.1 http2 ipv4 ipv6 no-progress-meter progress-bar tlsv1.2 tlsv1.3 max-redirs= range= url= path-as-is cacert= oauth2-bearer= output-dir= create-dirs remote-header-name basic",
    harm: { "K=": ["unclear", "Takes options from a file."], "config=": ["unclear", "Takes options from a file."], "x=": ["unclear", "Goes over another computer."], "proxy=": ["unclear", "Goes over another computer."], "resolve=": ["unclear", "Goes to another computer than the address says."], "connect-to=": ["unclear", "Goes to another computer than the address says."] },
  });
  const sent = o.values("d", "data", "data-binary", "data-raw", "data-urlencode", "json", "F", "form", "T", "upload-file");
  const method = o.value("X", "request");
  const get = o.has("G", "get") && !o.has("json", "F", "form", "T", "upload-file");
  c.judge.mark(c, "look", o.has("I", "head") ? "Asks an address, and shows the answer's header" : "Asks an address, and shows the answer");
  if (method && !/^(GET|HEAD|OPTIONS)$/.test(method.text ?? "")) c.judge.mark(method, "change", `Sends a ${show(method)} request, and that can change something`);
  else if (sent.length && !get) c.judge.mark(sent[0]!, "change", "Sends data, and that can change something");
  // "@file" sends the content of a file.
  for (const a of sent) {
    const file = /^(?:[^=@]*=)?[@<](.*)$/s.exec(a.shape)?.[1] ?? (o.values("T", "upload-file").includes(a) ? a.shape : null);
    if (file !== null) c.judge.reads({ ...a, shape: file, text: a.text === null ? null : file });
  }
  for (const a of o.values("H", "header")) if (a.shape.startsWith("@")) c.judge.reads({ ...a, shape: a.shape.slice(1), text: a.text?.slice(1) ?? null });
  for (const a of o.values("w", "write-out")) if (/^@|%output|%\{(output|stderr)/.test(a.shape) || a.text === null) c.judge.mark(a, "unclear", "This can write a file.");
  for (const a of o.values("o", "output")) c.judge.writes(a, "Saves the answer as");
  if (o.has("O", "remote-name")) c.judge.mark(c, "change", "Saves the answer as a file", "no");
  const carries = sent.length > 0 || o.values("H", "header", "A", "user-agent", "u", "user", "e", "referer", "oauth2-bearer").some((a) => a.text === null);
  const addresses = [...o.rest, ...o.values("url")];
  for (const a of addresses) web(c, a, carries);
  if (!addresses.length && !c.args.some((a) => /^(--version|-V|--help)$/.test(a.text ?? ""))) c.judge.mark(c, "unclear", "It does not say which address.");
};

const wget: Rule = (c) => {
  const o = options(c, { ok: "q S nv O= T= t= spider quiet server-response timeout= tries= output-document= method= header= user-agent= no-check-certificate no-verbose post-data= post-file= body-data= max-redirect= 4 6" });
  const to = o.value("O", "output-document");
  c.judge.mark(c, "look", o.has("spider") ? "Checks if an address answers" : "Asks an address");
  if (o.has("post-data", "post-file", "body-data") || (o.value("method") && !/^(GET|HEAD)$/.test(o.value("method")!.text ?? ""))) c.judge.mark(c, "change", "Sends data, and that can change something");
  if (o.value("post-file")) c.judge.reads(o.value("post-file")!);
  if (!o.has("spider")) {
    if (!to) c.judge.mark(c, "change", "Saves the answer as a file", "no");
    else if (to.text !== "-") c.judge.writes(to, "Saves the answer as");
  }
  for (const a of o.rest) web(c, a, o.has("header", "user-agent", "post-data", "post-file"));
};

/** Programs that ask one computer. The first word is its name. */
const asks = (says: string, ok: string, then?: (c: Call, o: Options) => void): Rule =>
  looks(says, { ok }, "none", (c, o) => {
    if (o.rest[0]) c.judge.contact(o.rest[0], o.rest[0], true);
    then?.(c, o);
  });

const dig: Rule = (c) => {
  c.judge.mark(c, "look", "Looks up a name");
  for (const [i, a] of c.args.entries()) {
    const text = a.text;
    if (text !== null && /^(\+[a-z]+(=\d+)?|-[46xtpc]|[A-Z]+|IN|\d+)$/.test(text)) continue;
    if (text !== null && text.startsWith("@")) c.judge.contact(a, text.slice(1), true);
    else if (a.loose || a.shape.startsWith("-")) c.judge.mark(a, "unclear", `RunbookAI does not know what ${c.name} does with ${show(a)}.`);
    else if (!(i > 0 && /^-[tpc]$/.test(c.args[i - 1]!.text ?? ""))) c.judge.contact(a, a, true);
  }
};

const nc: Rule = (c) => {
  const o = options(c, { ok: "z v n w= u 4 6 zv vz" });
  if (!o.has("z")) return c.judge.mark(c, "unclear", "Opens a connection that can send anything.");
  c.judge.mark(c, "look", "Checks if a port is open");
  if (o.rest[0]) c.judge.contact(o.rest[0], o.rest[0], false);
};

const openssl: Rule = (c) => {
  const [what, ...rest] = c.args;
  const text = what?.text ?? "";
  const inner = { ...c, args: rest };
  if (text === "version") return c.judge.mark(c, "look", "Shows the version");
  if (text === "x509" || text === "req" || text === "crl") {
    const o = options(inner, { single: true, ok: "in= noout text enddate startdate dates subject issuer serial fingerprint sha256 checkend= inform= ext= pubkey modulus nameopt= purpose ocsp_uri email hash verify", harm: { "out=": ["change", "Writes a file", "no"] } });
    c.judge.mark(c, "look", "Shows a certificate");
    // A certificate is public, but a file with the key can have the same ending.
    for (const a of o.values("in")) if (/key/i.test(a.shape)) c.judge.reads(a);
    return;
  }
  if (text === "s_client") {
    const o = options(inner, { single: true, ok: "connect= servername= showcerts brief verify_return_error CAfile= tls1_2 tls1_3 status alpn= starttls= quiet verify= verify_hostname=" });
    c.judge.mark(c, "look", "Shows the certificate of an address");
    for (const a of o.values("connect")) c.judge.contact(a, a.text === null ? a : a.text.replace(/:\w+$/, ""), c.input.kind !== "none" && c.input.kind !== "text");
    return;
  }
  c.judge.mark(c, "unclear", `RunbookAI does not know openssl ${what ? show(what) : ""}.`);
};

export const NETWORK: Record<string, Rule> = {
  curl, wget, dig, nc, ncat: nc, openssl,
  host: dig, nslookup: dig,
  ping: asks("Checks if a computer answers", "c= i= W= w= s= n q 4 6 I= t= D O"), ping6: asks("Checks if a computer answers", "c= i= W= w= s= n q I="),
  traceroute: asks("Shows the way to a computer", "n m= q= w= I T U p= 4 6"), tracepath: asks("Shows the way to a computer", "n b m= p= 4 6"), mtr: asks("Shows the way to a computer", "r w c= n b T u P= report report-wide report-cycles= no-dns 4 6"),
  whois: (c) => (c.judge.mark(c, "look", "Looks up who owns an address"), c.args.forEach((a) => (a.shape.startsWith("-") ? c.judge.mark(a, "unclear", `RunbookAI does not know what whois does with ${show(a)}.`) : c.judge.contact(a, a, true)))),
};
