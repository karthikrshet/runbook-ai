import type { ComponentChildren } from "preact";
import type { Level, Mark, Verdict } from "../src/judge/types";
export declare const SIGNAL: Record<Level, "go" | "wait" | "secret" | "stop">;
export declare const SAYS: Record<Level, [string, string]>;
/** A signal like at a railway: one lamp is on. */
export declare const Signal: ({ level, small }: {
    level: Level | null;
    small?: boolean;
}) => import("preact").JSX.Element;
/** The command, with a line under each part that matters. */
export declare function Marked({ text, verdict }: {
    text: string;
    verdict: Verdict;
}): import("preact").JSX.Element;
export declare function Notes({ text, marks }: {
    text: string;
    marks: Mark[];
}): import("preact").JSX.Element;
export declare const Block: ({ children }: {
    children: ComponentChildren;
}) => import("preact").JSX.Element;
