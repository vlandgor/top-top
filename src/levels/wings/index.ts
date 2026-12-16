import type { WingDef } from "../../game/wing";
import { WING1 } from "./wing1";

// The Dungeon's wings, in order (docs/dungeon-design.md). One for now: the prototype.
export const WINGS: WingDef[] = [WING1];
export const wingById = (id: string): WingDef | undefined => WINGS.find(w => w.id === id);
