import type { Arg } from "./words";

/**
 * Files that have passwords, keys or tokens in them. One example for each kind, so that a pattern
 * such as /etc/sh* can be tried against them. "~" is any home folder.
 */
const EXAMPLES = [
  "/etc/shadow", "/etc/shadow-", "/etc/gshadow", "/etc/sudoers", "/etc/ssl/private/site.key", "/etc/ssh/ssh_host_rsa_key", "/etc/kubernetes/admin.conf", "/etc/rancher/k3s/k3s.yaml", "/etc/environment",
  "/proc/1/environ", "/proc/self/environ", "/run/secrets/db", "/var/run/secrets/kubernetes.io/serviceaccount/token", "/var/lib/kubelet/config.json",
  "~/.ssh/id_rsa", "~/.ssh/id_ed25519", "~/.ssh/work", "~/.aws/credentials", "~/.aws/config", "~/.kube/config", "~/.docker/config.json", "~/.netrc", "~/.pgpass", "~/.my.cnf", "~/.npmrc", "~/.pypirc",
  "~/.git-credentials", "~/.config/gcloud/credentials.db", "~/.config/gh/hosts.yml", "~/.config/rclone/rclone.conf", "~/.azure/accessTokens.json", "~/.vault-token", "~/.gnupg/secring.gpg", "~/.terraform.d/credentials.tfrc.json",
  "~/.bash_history", "~/.zsh_history", "~/.psql_history", "~/.mysql_history", "~/.python_history", "~/.password-store/mail.gpg", "~/.claude/.credentials.json",
];

const NAMES = [
  /^\.env(\.(?!example$|sample$|template$|dist$|defaults?$)[\w.-]+)?$/,
  /\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk|ovpn|asc|gpg)$/,
  /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?$/,
  /^(\.?credentials?|\.?secrets?|passwords?|\.htpasswd|\.netrc|\.pgpass|\.npmrc|\.pypirc|\.git-credentials|\.vault-token|\.my\.cnf|kubeconfig|shadow)(\.(json|ya?ml|txt|env|ini|toml|xml|conf|cfg|properties|db))?$/,
  /^(service[-_]?account|client[-_]secret)[\w-]*\.json$/,
  /^terraform\.tfstate(\.backup)?$/,
  /\.tfvars$/,
  /^\.[a-z]+_history$/,
];
const PUBLIC = /(\.pub|\/known_hosts|\/authorized_keys|\/\.ssh\/config)$/;
/** One example for each of NAMES, for patterns such as *.pem and .e*. */
const NAMED = [".env", ".env.production", "server.pem", "server.key", "id_rsa", "credentials.json", "secrets.yaml", "service-account.json", "terraform.tfstate", "prod.tfvars"];

/** Makes "/a/../b/./c" into "/b/c". */
export function resolve(path: string, folder: string): string {
  const out: string[] = [];
  for (const piece of (path.startsWith("/") ? path : `${folder}/${path}`).split("/")) {
    if (piece === "..") out.pop();
    else if (piece && piece !== ".") out.push(piece);
  }
  return `/${out.join("/")}`;
}

const home = (path: string, mine: string) => path.replace(/^~/, mine);
/** /root and /home/x are home folders, whoever is asking. */
const HOMES = (mine: string) => [mine, "/root", "/home/x"];

function isSecret(path: string, mine: string): boolean {
  if (PUBLIC.test(path)) return false;
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (NAMES.some((n) => n.test(name.toLowerCase()))) return true;
  const general = path.replace(/^\/home\/[^/]+/, "/home/x").replace(/^\/proc\/[^/]+(\/task\/[^/]+)?/, "/proc/1");
  return HOMES(mine).some((h) =>
    EXAMPLES.some((e) => {
      const example = home(e, h);
      if (general === example || path === example) return true;
      // Everything in ~/.ssh, ~/.aws, ~/.gnupg, /run/secrets and so on.
      const folder = /^(.*\/(?:\.ssh|\.aws|\.gnupg|\.azure|\.password-store|private|secrets|gcloud))\//.exec(example)?.[1];
      return folder !== undefined && (path.startsWith(`${folder}/`) || general.startsWith(`${folder}/`));
    }),
  );
}

/** Turns a shape with patterns into a regular expression for whole paths. */
function pattern(shape: string): RegExp {
  let out = "";
  let start = true;
  // eslint-disable-next-line no-control-regex
  for (const [piece] of shape.matchAll(/\x01[^\x02]*\x02|\0|[^\0\x01]/gu)) {
    if (piece === "\0") out += ".*";
    // A pattern does not match a dot at the start of a name.
    else if (piece[0] === "\x01") out += `${start ? "(?!\\.)" : ""}${piece[1] === "*" ? "[^/]*" : "[^/]"}`;
    else out += piece.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");
    start = piece === "/";
  }
  return new RegExp(`^${out}$`);
}

/** Does reading this show a secret? For a folder with `deep`, everything below counts. */
export function showsSecret(a: Arg, folder: string, mine: string, deep = false): boolean {
  if (a.text !== null) {
    const path = resolve(a.text.replace(/^file:\/\//, ""), folder);
    if (isSecret(path, mine)) return true;
    if (!deep) return false;
    const under = path === "/" ? "/" : `${path}/`;
    return HOMES(mine).some((h) => EXAMPLES.some((e) => home(e, h).startsWith(under)));
  }
  // Fully unknown: nothing in the text speaks for a secret. What it prints is still cleaned.
  if (a.shape === "\0") return false;
  const shape = a.shape.startsWith("/") || a.shape.startsWith("\0") ? a.shape : `${folder}/${a.shape.replace(/^(\.\/)+/, "")}`;
  const fits = pattern(shape);
  const base = shape.slice(0, shape.lastIndexOf("/") + 1);
  // eslint-disable-next-line no-control-regex
  const plain = !/[\0\x01]/.test(base);
  return (
    HOMES(mine).some((h) => EXAMPLES.some((e) => fits.test(home(e, h)))) ||
    // ".e*" and "*.pem" in some folder. A bare "*" would fit everything, and is what people type all day.
    // eslint-disable-next-line no-control-regex
    (plain && !/^\x01\*\x02$/.test(shape.slice(base.length)) && NAMED.some((n) => fits.test(base + n)))
  );
}
