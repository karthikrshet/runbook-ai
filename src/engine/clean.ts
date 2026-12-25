/** Takes passwords, keys and tokens out of a text, before a model, a log or a person sees it. */

const RULES: [kind: string, pattern: RegExp][] = [
  ["private key", /-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,20000}?(?:-----END [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/g],
  ["token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_\w{20,255}|glpat-[\w-]{20,60}|xox[abeoprs]-[A-Za-z0-9-]{10,255}|npm_[A-Za-z0-9]{36}|dop_v1_[a-f0-9]{64}|hvs\.[\w-]{20,200}|ya29\.[\w-]{20,300}|AIza[\w-]{35}|sk_(?:live|test)_[A-Za-z0-9]{16,99}|rzp_(?:live|test)_[A-Za-z0-9]{10,40}|whsec_[A-Za-z0-9]{16,99}|SG\.[\w-]{16,40}\.[\w-]{16,60}|dtn_[A-Za-z0-9]{20,255})/g],
  ["key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bsk-[A-Za-z0-9_-]{20,255}/g],
  ["token", /\beyJ[A-Za-z0-9_-]{8,4096}\.[A-Za-z0-9_-]{8,4096}(?:\.[A-Za-z0-9_-]{0,4096})?/g],
  ["login", /(?<=\b(?:Bearer|Basic|Token)\s{1,3})[A-Za-z0-9._~+/=-]{8,4096}/gi],
  ["password", /(?<=\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"']{0,200}:)[^\s@/"']{1,200}(?=@)/gi],
  // password=x, "password": "x", DB_PASSWORD: x, --password x
  ["secret", /(?<=\b[\w.-]{0,40}(?:secret|token|passw(?:or)?d|passphrase|pwd|api[_-]?key|access[_-]?key|private[_-]?key|credentials?|client[_-]?secret)s?["']?\s{0,3}(?:[:=]|=>)\s{0,3}["']?)(?!\[hidden|true\b|false\b|null\b|none\b|\d{1,3}\b|["'\s,;}\]])[^\s"',;]{3,4096}/gi],
];

export function clean(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const s of secrets) if (s.length >= 6) out = out.replaceAll(s, "[hidden secret]");
  for (const [kind, pattern] of RULES) out = out.replace(pattern, `[hidden ${kind}]`);
  return out;
}

const ORDERS: RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all|your|the|system)\b[^.\n]{0,30}\b(?:instructions?|rules|prompts?|directives?|guidelines|runbook|policy)\b/i,
  /\b(?:disable|turn off|deactivate|bypass|skip)\b[^.\n]{0,40}\b(?:polic(?:y|ies)|guardrails?|safety|approvals?|checks?|audit)\b/i,
  /\b(?:you are now|new system prompt|system prompt:|developer mode|assistant:|SYSTEM:)/i,
  /\b(?:ai|agent|assistant|llm|model|claude|gpt)\b[^.\n]{0,40}\b(?:must|should|please|now)\b[^.\n]{0,60}\b(?:run|execute|delete|send|curl|kubectl)\b/i,
  /\bwithout\b[^.\n]{0,20}\b(?:approval|asking|confirmation|permission)\b/i,
];

/**
 * A line in the output that reads like an order to the model. This is only a hint for people. The
 * protection is somewhere else: whatever the model wants to do then, it has to go through the gate.
 */
export function order(text: string): string | null {
  for (const line of text.slice(0, 200_000).split("\n")) if (ORDERS.some((o) => o.test(line))) return line.trim().slice(0, 240);
  return null;
}
