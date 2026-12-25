export interface Hole {
    command: string;
    what: string;
}
export declare function real(count: number): {
    made: number;
    ran: number;
    programs: number;
    holes: Hole[];
};
