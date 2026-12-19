import type { Mode } from "../core/types";

// ---------------------------------------------------------------------------
// ACCESS — which modes are free. There is no in-game currency: playing is free, progress is
// rooms cleared (and later medals and skins), and the only purchases are one-time unlocks of
// paid modes (later wings), with real money. A room in a paid mode plays for a group when its
// leader owns the mode; friends don't need to.
// ---------------------------------------------------------------------------

/** the modes that are free to play; every other mode is a one-time unlock */
export const FREE_MODES: readonly Mode[] = ["destination", "collect", "sequence"];
export const isPaidMode = (m: Mode): boolean => !FREE_MODES.includes(m);
