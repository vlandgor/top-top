// The rooms of Destination, Sequence and Waves: 10 of each mode's solo levels, with a start for
// every player of a group (the level's own A / B first). Written by tools/pick-rooms.ts (npm run
// pick-rooms); the level itself lives in its mode's file, so a change there changes the room too.
export const PICKED: Partial<Record<"destination" | "sequence" | "waves", { id: string; starts: string[] }[]>> = {
  destination: [
    { id: "d1", starts: ["1,0 2,0","1,1 2,1","1,3 2,3"] },
    { id: "d3", starts: ["1,3 2,3","1,0 2,0","1,2 2,2"] },
    { id: "d5", starts: ["0,0 1,0","0,1 1,1","0,3 1,3"] },
    { id: "d7", starts: ["0,0 1,0","0,2 1,2","0,4 1,4"] },
    { id: "d10", starts: ["0,0 1,0","0,2 1,2","0,4 1,4"] },
    { id: "d12", starts: ["1,0 2,0","1,2 2,2","1,4 2,4"] },
    { id: "d14", starts: ["1,1 2,1","1,3 2,3","1,2 2,2"] },
    { id: "d16", starts: ["1,0 2,0","1,2 2,2","1,3 2,3"] },
    { id: "d19", starts: ["0,6 1,6","0,4 1,4","0,5 1,5"] },
    { id: "d28", starts: ["0,0 1,0","0,2 1,2","3,5 4,5"] },
  ],
  sequence: [
    { id: "s1", starts: ["0,0 1,0","3,0 4,0","0,2 1,2"] },
    { id: "s2", starts: ["0,0 1,0","2,0 3,0","4,0 5,0"] },
    { id: "s4", starts: ["1,0 2,0","0,3 1,3","3,0 4,0"] },
    { id: "s5", starts: ["1,1 2,1","1,4 2,4","4,0 5,0"] },
    { id: "s7", starts: ["1,0 2,0","1,3 2,3","6,3 7,3"] },
    { id: "s8", starts: ["4,1 5,1","0,4 1,4","4,4 5,4"] },
    { id: "s11", starts: ["2,4 3,4","4,1 5,1","5,4 6,4"] },
    { id: "s12", starts: ["4,2 5,2","7,2 8,2","4,5 5,5"] },
    { id: "s13", starts: ["6,0 7,0","6,4 7,4","0,0 1,0"] },
    { id: "s20", starts: ["2,1 3,1","6,3 7,3","5,5 6,5"] },
  ],
  waves: [
    { id: "w1", starts: ["3,0 4,0","5,4 6,4","4,2 5,2"] },
    { id: "w3", starts: ["4,0 5,0","5,3 6,3","0,4 1,4"] },
    { id: "w5", starts: ["3,0 4,0","0,4 1,4","6,4 7,4"] },
    { id: "w7", starts: ["5,1 6,1","6,4 7,4","0,5 1,5"] },
    { id: "w9", starts: ["1,1 2,1","0,5 1,5","6,5 7,5"] },
    { id: "w11", starts: ["4,1 5,1","4,3 5,3","4,5 5,5"] },
    { id: "w12", starts: ["6,1 7,1","6,4 7,4","6,2 7,2"] },
    { id: "w13", starts: ["6,1 7,1","6,3 7,3","6,5 7,5"] },
    { id: "w18", starts: ["0,2 1,2","0,5 1,5","0,0 1,0"] },
    { id: "w25", starts: ["0,1 1,1","0,4 1,4","0,6 1,6"] },
  ],
};
