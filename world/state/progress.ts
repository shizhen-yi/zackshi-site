const STORAGE_KEY = "unknown-land:progress:v1";
const RUN_KEY = "unknown-land:progress:run";
const MARKS = "unknown-land:progress:marks:";
const ORIGINAL_RUN = "v1";
const FOOTING = "unknown-land:progress:footing:";

type Footing = {x:number; z:number; yaw:number; facing:number; pitch:number; zoom:number};

export type GroundView = Footing & {lookout?:Footing};

function validFooting(view:Footing) {
  return view && [view.x,view.z,view.yaw,view.facing,view.pitch,view.zoom].every(Number.isFinite);
}

interface SavedProgress {
  found: string[];
  introSeen: boolean;
  finaleSeen?: boolean;
  openingCall?: boolean;
  firstReply?: boolean;
  run?: string;
}

function emptyProgress(): SavedProgress {
  return {found: [], introSeen: false, finaleSeen: false, openingCall: false, firstReply: false};
}

function readSnapshot(raw: string | null, run: string): SavedProgress {
  if (raw) {
    try {
      const saved = JSON.parse(raw);
      if (saved && (saved.run ?? ORIGINAL_RUN) === run
        && Array.isArray(saved.found) && saved.found.every((id: unknown) => typeof id === "string")
        && typeof saved.introSeen === "boolean") {
        return {
          found: [...new Set<string>(saved.found)],
          introSeen: saved.introSeen,
          finaleSeen: saved.finaleSeen === true,
          openingCall: saved.openingCall === true,
          firstReply: saved.firstReply === true,
        };
      }
    } catch { /* An interrupted or old save can still have intact discovery marks. */ }
  }
  return emptyProgress();
}

function addMark(state: SavedProgress, mark: string) {
  if (mark === "intro") state.introSeen = true;
  else if (mark === "finale") state.finaleSeen = true;
  else if (mark === "opening-call") state.openingCall = true;
  else if (mark === "first-reply") state.firstReply = true;
  else if (mark.startsWith("found/")) {
    const id = mark.slice(6);
    if (!state.found.includes(id)) state.found.push(id);
  }
}

export function createProgress(storage?: Storage) {
  let run = ORIGINAL_RUN;
  let state = emptyProgress();
  let lastView: string | null = null;
  let tab: Storage | undefined;
  const listeners = new Set<(newExpedition: boolean) => void>();

  function clearTabView() {
    try { tab?.removeItem(FOOTING + run); } catch { /* Storage may be restricted. */ }
  }

  // A different storage key for each discovery makes simultaneous writes from
  // two pages independent. A reset switches the namespace in one storage write.
  function refresh() {
    if (!storage) return;
    const active = storage.getItem(RUN_KEY) ?? ORIGINAL_RUN;
    const prefix = MARKS + active + ":";
    const next = readSnapshot(storage.getItem(STORAGE_KEY), active);
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix) && storage.getItem(key) === "1") addMark(next, key.slice(prefix.length));
    }
    state = next;
    if (run !== active) {
      clearTabView();
      lastView = null;
    }
    run = active;
  }

  try {
    if (!storage && typeof window !== "undefined") tab = window.sessionStorage;
  } catch { /* Continue can still use the shared save. */ }
  try {
    storage ??= typeof window === "undefined" ? undefined : window.localStorage;
    refresh();
  } catch { storage = undefined; }

  function syncFromOtherPages() {
    const previous = run;
    try { refresh(); } catch { storage = undefined; }
    for (const listener of listeners) listener(previous !== run);
  }

  // Maintain the v1 export for older readers too. If a second window saved
  // between our read and write, its independent marks survive. Fold them
  // back into this snapshot before returning from the last writer.
  function checkpoint(target: Storage) {
    let snapshot: string;
    do {
      snapshot = JSON.stringify({...state, run});
      target.setItem(STORAGE_KEY, snapshot);
      refresh();
    } while (snapshot !== JSON.stringify({...state, run}));
  }

  function mark(...keys: string[]) {
    if (storage) {
      try {
        // A pending action from the expedition that just ended belongs to it.
        if ((storage.getItem(RUN_KEY) ?? ORIGINAL_RUN) !== run) {
          syncFromOtherPages();
          return false;
        }
        for (const key of keys) storage.setItem(MARKS + run + ":" + key, "1");
        const previous = run;
        refresh();
        if (previous !== run) {
          for (const listener of listeners) listener(true);
          return false;
        }
        checkpoint(storage);
        if (previous !== run) {
          for (const listener of listeners) listener(true);
          return false;
        }
        return true;
      } catch { storage = undefined; }
    }
    for (const key of keys) addMark(state, key);
    return true;
  }

  return {
    // A returning tab keeps its own walk. A fresh tab follows the latest
    // shared walk. Discoveries still belong to the whole expedition.
    groundView(): GroundView | undefined {
      if (!storage || !state.introSeen) return;
      for (const source of [tab, storage]) {
        try {
          const raw = source?.getItem(FOOTING + run);
          if (!raw) continue;
          const view = JSON.parse(raw);
          if (!validFooting(view)) continue;
          if (!validFooting(view.lookout)) delete view.lookout;
          lastView = raw;
          return view;
        } catch { /* Ignore a damaged copy without losing the other one. */ }
      }
    },
    saveGroundView(view: GroundView) {
      if (!storage) return;
      try {
        const encoded = JSON.stringify(view);
        if ((storage.getItem(RUN_KEY) ?? ORIGINAL_RUN) !== run) return;
        // Pin an inherited viewpoint even when this visitor hasn't moved.
        try { tab?.setItem(FOOTING + run, encoded); } catch { clearTabView(); }
        if (encoded === lastView) return;
        storage.setItem(FOOTING + run, encoded);
        lastView = encoded;
      } catch { /* A full quota must not disable discovery saves. */ }
    },
    found: () => new Set(state.found),
    introSeen: () => state.introSeen,
    finaleSeen: () => state.finaleSeen === true,
    openingCallReceived: () => state.openingCall === true,
    firstReplyReceived: () => state.firstReply === true,
    markFound: (id: string) => mark("found/" + id),
    markIntroSeen: (withOpeningCall = false) => withOpeningCall ? mark("intro", "opening-call") : mark("intro"),
    markFirstReply: () => mark("first-reply"),
    markFinaleSeen: () => mark("finale"),
    reset() {
      const previous = run;
      clearTabView();
      lastView = null;
      const oldPrefix = MARKS + run + ":";
      run = crypto.getRandomValues(new Uint32Array(4)).join("-");
      state = emptyProgress();
      if (!storage) return;
      try {
        storage.setItem(RUN_KEY, run);
        checkpoint(storage);
        storage.removeItem(FOOTING + previous);
        for (let i = storage.length - 1; i >= 0; i--) {
          const key = storage.key(i);
          if (key?.startsWith(oldPrefix)) storage.removeItem(key);
        }
      } catch { storage = undefined; }
    },
    observe(listener: (newExpedition: boolean) => void) {
      listeners.add(listener);
      const onStorage = (event: StorageEvent) => {
        if (event.storageArea === storage && (event.key === null || event.key === RUN_KEY
          || event.key === STORAGE_KEY || event.key.startsWith(MARKS))) syncFromOtherPages();
      };
      window.addEventListener("storage", onStorage);
      syncFromOtherPages();
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
  };
}
