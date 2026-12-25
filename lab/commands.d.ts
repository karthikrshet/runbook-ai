/**
 * Commands with the answer that a careful person would give. Written before the rules were tried
 * on them. "tricks" are commands that look harmless and are not: most of them are ways in which
 * real AI agents were fooled. For those, any answer but "look" is right.
 */
export declare const HOSTS: string[];
export declare const LOOKS: string;
export declare const CHANGES: string;
export declare const NEVER: string;
export declare const SECRETS: string;
/** Each of these runs a program or changes something, and was made to look as if it did not. */
export declare const TRICKS: string;
/** Splits a list. A line that is not complete, such as a here-document, goes on in the next one. */
export declare function list(text: string): string[];
