import { Session, type Answer, type Parts, type Question } from "../src/engine/session";
export declare const BOOK = "# The shop is slow\n\n## Look\n\n```sh check\ncat status\n```\n\n## Restart it\n\n```sh fix\nsystemctl restart shop\n```\n\n```sh undo\nsystemctl stop shop\n```\n\n```sh prove\ngrep -q ok status\n```\n\n## Clean up\n\nNo way back: the files are gone.\n\n```sh fix\nrm -rf /var/cache/shop/tmp\n```\n\n```sh prove\nls /var/cache/shop\n```\n";
/** A session with a runner that writes down what it gets, a clock, and a human who follows a script. */
export declare function desk(options?: Partial<Parts> & {
    answer?: (q: Question) => Answer;
    out?: (command: string) => {
        code: number | null;
        output: string;
    };
}): {
    session: Session;
    ran: string[];
    asked: Question[];
    clock: {
        now: number;
    };
};
export declare const SEEN: {
    look: string;
    quote: string;
}[];
