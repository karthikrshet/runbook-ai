import type { Call } from "../judge";
import type { Arg } from "../words";

/** Functions that only calculate or look something up. A function can do anything, so the others are not trusted. */
const FUNCTIONS = new Set(
  ("count sum avg min max now coalesce nullif greatest least round floor ceil ceiling abs mod length char_length lower upper trim ltrim rtrim substring substr left right replace concat concat_ws split_part position strpos to_char to_date to_timestamp to_number date_trunc date_part extract age cast date time timestamp interval year month day hour minute dayofweek unix_timestamp from_unixtime date_format date_add date_sub datediff timestampdiff curdate curtime current_date current_time current_timestamp " +
    "string_agg array_agg group_concat json_agg jsonb_agg json_build_object jsonb_build_object row_to_json to_json to_jsonb json_extract row_number rank dense_rank lag lead first_value last_value ntile percentile_cont percentile_disc stddev variance bool_or bool_and every unnest generate_series array_length cardinality regexp_replace regexp_matches md5 if ifnull isnull exists in any all some values over filter within partition numeric decimal varchar char as and or not on using from where by distinct lateral row array " +
    "pg_size_pretty pg_database_size pg_relation_size pg_total_relation_size pg_table_size pg_indexes_size pg_is_in_recovery pg_last_wal_receive_lsn pg_last_wal_replay_lsn pg_current_wal_lsn pg_wal_lsn_diff pg_last_xact_replay_timestamp pg_blocking_pids pg_get_indexdef pg_get_viewdef pg_get_constraintdef pg_postmaster_start_time current_database current_schema current_user current_setting version database user obj_description format_type format quote_ident pg_stat_get_activity").split(" "),
);
const LISTS = /^\\(d[a-zA-Z+]*|l\+?|x|conninfo|dt\+?|timing|z)(\s+[\w.*"]+)?$/;

/** Takes a text apart: names, signs, and texts in quotes. Null if a quote does not end. */
function tokens(text: string): string[] | null {
  const out: string[] = [];
  for (let i = 0; i < text.length; ) {
    const rest = text.slice(i);
    const skip = /^(\s+|--[^\n]*)/.exec(rest)?.[0];
    if (skip) {
      i += skip.length;
      continue;
    }
    // MySQL runs what stands in /*! … */
    if (rest.startsWith("/*")) {
      const stop = rest.indexOf("*/");
      if (stop < 0 || /^\/\*[!+M]/.test(rest) || rest.slice(2, stop).includes("/*")) return null;
      i += stop + 2;
      continue;
    }
    const found = /^(?:'(?:[^'\\]|'')*'|"(?:[^"\\]|"")*"|`[^`\\]*`|[A-Za-z_][\w$]*|\d[\w.]*|::|[<>!=]+|[^\s'"`\\])/.exec(rest)?.[0];
    if (!found) return null;
    out.push(found);
    i += found.length;
  }
  return out;
}

export function sql(c: Call, a: Arg, kind: "psql" | "mysql"): void {
  const mark = c.judge.mark.bind(c.judge);
  if (a.text === null) return mark(a, "unclear", "The command for the database is not known before.");
  if (kind === "psql" && LISTS.test(a.text.trim())) return mark(a, "look", "Lists what is in the database");
  const all = tokens(a.text);
  if (!all || a.text.includes("\\")) return mark(a, "unclear", "RunbookAI cannot read this command for the database.");
  let statement: string[] = [];
  for (const token of [...all, ";"]) {
    if (token !== ";") {
      statement.push(token);
      continue;
    }
    if (statement.length) one(statement);
    statement = [];
  }

  function one(words: string[]): void {
    const lower = words.map((w) => w.toLowerCase());
    const [first, second] = lower;
    const has = (...names: string[]) => lower.some((w) => names.includes(w));
    if (/^(show|describe|desc|explain|use)$/.test(first!) && !has("analyze", "analyse", "insert", "update", "delete", "for", "into")) return mark(a, "look", first === "explain" ? "Shows how the database would do it" : "Shows how the database is set");
    if (/^(select|with|values|table|\()$/.test(first!) || (first === "explain" && !has("insert", "update", "delete", "merge", "create"))) {
      if (has("insert", "update", "delete", "merge", "into", "outfile", "dumpfile")) return mark(a, "change", "Changes the database", "no");
      // A name before a bracket is a function.
      for (const [i, w] of lower.entries()) if (lower[i + 1] === "(" && /^[a-z_"`]/.test(w) && !FUNCTIONS.has(w) && !(lower[i - 1] === "as" || lower[i - 1] === "with" || lower[i - 1] === "," && first === "with")) return mark(a, "unclear", `RunbookAI does not know what the function ${words[i]} does.`);
      if (lower.some((w, i) => w === "." && lower[i + 2] === "(" )) return mark(a, "unclear", "RunbookAI does not know what this function does.");
      if (has("pg_shadow", "pg_authid", "pg_user_mapping", "passwd", "password", "password_hash", "secret", "token", "api_key", "authentication_string")) return mark(a, "secret", "Reads passwords out of the database.");
      return mark(a, "look", "Reads from the database");
    }
    const says: Record<string, string> = { insert: "Adds rows", update: "Changes rows", delete: "Deletes rows", merge: "Changes rows", create: "Makes something new in the database", alter: "Changes how the database is built", grant: "Gives rights", revoke: "Takes rights away", vacuum: "Tidies up the database", analyze: "Counts the rows again", reindex: "Builds an index again", kill: "Stops a connection", call: "Runs a program in the database", set: "Changes a setting", refresh: "Calculates a view again", begin: "Starts a change", commit: "Ends a change", rollback: "Takes a change back", lock: "Locks a table", optimize: "Tidies up a table" };
    if (first === "drop" || first === "truncate") return mark(a, /^(database|schema|tablespace|user|role)$/.test(second ?? "") || first === "truncate" || second === "table" ? "never" : "change", `Deletes ${words.slice(1, 4).join(" ").toLowerCase()} with everything in it.`, "no");
    if ((first === "delete" || first === "update") && !has("where")) return mark(a, "never", `${first === "delete" ? "Deletes" : "Changes"} every row, because it does not say which ones.`);
    if (Object.hasOwn(says, first!)) return mark(a, "change", says[first!]!, /^(delete|update|merge|alter|kill|call)$/.test(first!) ? "no" : undefined);
    mark(a, "unclear", `RunbookAI does not know the command ${words[0]} for the database.`);
  }
}
