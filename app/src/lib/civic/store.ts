import { create } from "zustand";
import type { ResolvedPlace, Scope } from "./model";

const SCOPE_KEY = "civic-ledger:scope";
const PLACE_KEY = "civic-ledger:place:v2";
const PICKED_KEY = "civic-ledger:picked";

function readPicked(): string | null {
  try {
    const stored = localStorage.getItem(PICKED_KEY);
    return stored && /^[A-Z]{2}$/.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

function writePicked(abbr: string | null) {
  try {
    if (abbr && /^[A-Z]{2}$/.test(abbr)) localStorage.setItem(PICKED_KEY, abbr);
    else localStorage.removeItem(PICKED_KEY);
  } catch {
    /* ignore */
  }
}
type LedgerState = {
  ready: boolean;
  scope: Scope;
  place: ResolvedPlace | null;
  picked: string | null;
  hydrate: () => void;
  setScope: (scope: Scope) => void;
  setPlace: (place: ResolvedPlace | null) => void;
  setPicked: (abbr: string | null) => void;
  clearSelection: () => void;
};

export const useLedger = create<LedgerState>((set) => ({
  ready: false,
  scope: "federal",
  place: null,
  picked: null,
  hydrate: () => {
    set((current) => {
      if (current.ready) return current;
      let scope: Scope = "federal";
      const picked = readPicked();
      try {
        const saved = localStorage.getItem(SCOPE_KEY);
        if (saved === "federal" || saved === "state") scope = saved;
        localStorage.removeItem("civic-ledger:place");
        localStorage.removeItem(PLACE_KEY);
      } catch {
        /* ignore */
      }
      return { ready: true, scope, picked, place: null };
    });
  },
  setScope: (scope) => {
    if (scope !== "federal" && scope !== "state") return;
    try {
      localStorage.setItem(SCOPE_KEY, scope);
    } catch {
      /* ignore */
    }
    set({ scope });
  },
  setPlace: (place) => {
    const picked = place?.stateAbbr && /^[A-Z]{2}$/.test(place.stateAbbr) ? place.stateAbbr : null;
    if (picked) writePicked(picked);
    set(picked ? { place, picked } : { place });
  },
  setPicked: (abbr) => {
    const picked = abbr && /^[A-Z]{2}$/.test(abbr) ? abbr : null;
    writePicked(picked);
    set({ picked });
  },
  clearSelection: () => {
    writePicked(null);
    set({ picked: null, place: null });
  },
}));
