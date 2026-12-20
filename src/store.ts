import { create } from "zustand";
import type { DeleteMode, ScanProgress, ScanSummary, SystemInfo } from "./lib/types";

export type Page = "home" | "explorer" | "cleanup" | "duplicates" | "history" | "settings";
export type ExplorerView = "flow" | "details";
export type ThemePref = "system" | "light" | "dark";

interface Settings {
  theme: ThemePref;
  deleteMode: DeleteMode;
}

const SETTINGS_KEY = "diskpilot.settings.v1";

function loadSettings(): Settings {
  const def: Settings = { theme: "system", deleteMode: "permanent" };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return def;
    const p = JSON.parse(raw) as Partial<Settings>;
    return {
      theme: p.theme === "light" || p.theme === "dark" || p.theme === "system" ? p.theme : def.theme,
      deleteMode: p.deleteMode === "recycleBin" ? "recycleBin" : "permanent",
    };
  } catch {
    return def;
  }
}

export type ScanPhase = "idle" | "running" | "paused" | "cancelling" | "done" | "cancelled" | "error";

interface ScanState {
  scanId: number | null;
  root: string | null;
  phase: ScanPhase;
  progress: ScanProgress | null;
  summary: ScanSummary | null;
  error: string | null;
  /** Ağaç verisi değiştiğinde (canlı anlık görüntü, silme) artar; görünümler yeniden okur. */
  revision: number;
}

interface AppStore extends Settings {
  page: Page;
  focus: number;
  view: ExplorerView;
  setFocus: (focus: number) => void;
  setView: (view: ExplorerView) => void;
  showExplorer: (focus: number, view: ExplorerView) => void;
  system: SystemInfo | null;
  scan: ScanState;
  setPage: (p: Page) => void;
  setTheme: (t: ThemePref) => void;
  setDeleteMode: (m: DeleteMode) => void;
  setSystem: (s: SystemInfo) => void;
  patchScan: (s: Partial<ScanState>) => void;
  bumpRevision: () => void;
}

export const useApp = create<AppStore>((set, get) => ({
  ...loadSettings(),
  page: "home",
  focus: 0,
  view: "flow",
  setFocus: (focus) => set({ focus }),
  setView: (view) => set({ view }),
  showExplorer: (focus, view) => set({ page: "explorer", focus, view }),
  system: null,
  scan: { scanId: null, root: null, phase: "idle", progress: null, summary: null, error: null, revision: 0 },
  setPage: (page) => set({ page }),
  setTheme: (theme) => {
    set({ theme });
    persist(get());
  },
  setDeleteMode: (deleteMode) => {
    set({ deleteMode });
    persist(get());
  },
  setSystem: (system) => set({ system }),
  patchScan: (s) => set({ scan: { ...get().scan, ...s } }),
  bumpRevision: () => set({ scan: { ...get().scan, revision: get().scan.revision + 1 } }),
}));

function persist(s: Settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ theme: s.theme, deleteMode: s.deleteMode }));
  } catch {
    /* depolama kullanılamıyorsa ayar yalnızca bu oturumda geçerli olur */
  }
}

// ------------------------------------------------------------ bildirimler

export type ToastKind = "info" | "success" | "error" | "warning";
export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  detail?: string;
}

interface ToastStore {
  toasts: Toast[];
  push: (t: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

let toastSeq = 1;
export const useToasts = create<ToastStore>((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = toastSeq++;
    set({ toasts: [...get().toasts, { ...t, id }].slice(-4) });
    const ttl = t.kind === "error" ? 9000 : 5000;
    window.setTimeout(() => get().dismiss(id), ttl);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((x) => x.id !== id) }),
}));

export const toast = (t: Omit<Toast, "id">) => useToasts.getState().push(t);
