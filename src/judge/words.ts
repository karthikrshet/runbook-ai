import type { Place, Word } from "../shell/parse";

/** What is known about one word when the program gets it. */
export interface Arg extends Place {
  /** The exact text, or null if a part of it is only known when it runs. */
  text: string | null;
  /** The text with "\0" for every unknown part, and "\x01*" and so on for a pattern. */
  shape: string;
  /** It may start with "-", or turn into several words. So it could be an option. */
  loose: boolean;
}

export const literal = (text: string, place: Place): Arg => ({ text, shape: text, loose: false, from: place.from, to: place.to });
export const unknown = (place: Place, loose = true): Arg => ({ text: null, shape: "\0", loose, from: place.from, to: place.to });

/** What is known about a variable. */
export interface Value {
  text: string | null;
  /** It cannot start with "-", and has no spaces and no patterns. */
  tame: boolean;
}

/** Makes an argument out of a word. */
export function evaluate(word: Word, variable: (name: string) => Value, home: string): Arg {
  let shape = "";
  let exact = true;
  let loose = false;
  for (const part of word.parts) {
    const first = shape === "";
    if (part.type === "text") shape += part.text;
    else if (part.type === "home") {
      if (part.text === "~") shape += home;
      else {
        shape += "\0";
        exact = false;
      }
    } else if (part.type === "glob") {
      shape += `\x01${part.text}\x02`;
      exact = false;
      // A file can have the name "--output=x".
      loose ||= first;
    } else {
      const value = part.type === "var" && part.op === null ? variable(part.name) : { text: null, tame: false };
      const quoted = part.type === "process" || part.quoted;
      if (value.text !== null && (quoted || !/[\s*?[\\]/.test(value.text))) shape += value.text;
      else {
        shape += "\0";
        exact = false;
        const number = part.type === "var" && /^[?#$!]$/.test(part.name);
        loose ||= part.type !== "process" && !number && !value.tame && (first || !quoted);
      }
    }
  }
  return { text: exact ? shape : null, shape, loose, from: word.from, to: word.to };
}

/** The part of the text that is known for sure, up to the first unknown character. */
export const start = (a: Arg): string => /^[^\0\x01]*/.exec(a.shape)![0]; // eslint-disable-line no-control-regex

/** For people: the text, with "…" for what is not known. */
// eslint-disable-next-line no-control-regex
export const show = (a: Arg): string => a.shape.replace(/\0/g, "…").replace(/[\x01\x02]/g, "");
