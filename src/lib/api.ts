import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  CleanupScanResult,
  CleanupSelection,
  DeleteMode,
  DeleteRequestItem,
  DeleteResult,
  DeleteSummary,
  DriveInfo,
  DupGroup,
  DupProgress,
  ExtStat,
  FilePage,
  HistoryEntry,
  KnownEntry,
  LargeFile,
  NodeDetail,
  Row,
  ScanDone,
  ScanProgress,
  ScanStarted,
  ScanSummary,
  SystemInfo,
  VizNode,
} from "./types";

export type SortKey = "size" | "name" | "files" | "mtime";

/** Rust komutlarının ince, türlendirilmiş sarmalayıcısı. Hatalar Türkçe metin olarak gelir. */
export const api = {
  systemInfo: () => invoke<SystemInfo>("system_info"),
  listDrives: () => invoke<DriveInfo[]>("list_drives"),
  restartAsAdmin: () => invoke<void>("restart_as_admin"),
  openPath: (path: string) => invoke<void>("open_path", { path }),
  revealPath: (path: string) => invoke<void>("reveal_path", { path }),

  startScan: (path: string) => invoke<ScanStarted>("start_scan", { path }),
  pauseScan: () => invoke<void>("pause_scan"),
  resumeScan: () => invoke<void>("resume_scan"),
  cancelScan: () => invoke<void>("cancel_scan"),
  scanSummary: () => invoke<ScanSummary | null>("scan_summary"),
  getNode: (id: number) => invoke<NodeDetail>("get_node", { id }),
  getChildren: (id: number, sort: SortKey, desc: boolean, includeFiles: boolean) =>
    invoke<Row[]>("get_children", { id, sort, desc, includeFiles }),
  getViz: (id: number, depth: number) => invoke<VizNode>("get_viz", { id, depth }),
  largestFiles: (limit: number) => invoke<LargeFile[]>("largest_files", { limit }),
  extStats: () => invoke<ExtStat[]>("ext_stats"),
  knownCatalog: () => invoke<KnownEntry[]>("known_catalog"),

  prepareDelete: (items: DeleteRequestItem[], mode: DeleteMode) =>
    invoke<DeleteSummary>("prepare_delete", { items, mode }),
  confirmDeleteFirst: (token: string) => invoke<void>("confirm_delete_first", { token }),
  cancelDelete: (token: string) => invoke<void>("cancel_delete", { token }),
  executeDelete: (token: string, acknowledged: boolean) =>
    invoke<DeleteResult>("execute_delete", { token, acknowledged }),
  readHistory: (limit: number) => invoke<HistoryEntry[]>("read_history", { limit }),

  cleanupScan: () => invoke<CleanupScanResult>("cleanup_scan"),
  cleanupCancel: () => invoke<void>("cleanup_cancel"),
  cleanupFiles: (category: string, rule: string | null, offset: number, limit: number) =>
    invoke<FilePage>("cleanup_files", { category, rule, offset, limit }),
  cleanupPrepare: (selection: CleanupSelection, mode: DeleteMode) =>
    invoke<DeleteSummary>("cleanup_prepare", { selection, mode }),

  defaultDupRoots: () => invoke<string[]>("default_dup_roots"),
  dupStart: (roots: string[], minSize: number, skipSystem: boolean) =>
    invoke<void>("dup_start", { roots, minSize, skipSystem }),
  dupCancel: () => invoke<void>("dup_cancel"),
  dupResult: () => invoke<DupGroup[]>("dup_result"),
  dupPrepare: (selected: string[], mode: DeleteMode) => invoke<DeleteSummary>("dup_prepare", { selected, mode }),
  dupForget: (paths: string[]) => invoke<void>("dup_forget", { paths }),
};

export const events = {
  scanProgress: (cb: (p: ScanProgress) => void): Promise<UnlistenFn> =>
    listen<ScanProgress>("scan-progress", (e) => cb(e.payload)),
  scanDone: (cb: (p: ScanDone) => void): Promise<UnlistenFn> => listen<ScanDone>("scan-done", (e) => cb(e.payload)),
  dupProgress: (cb: (p: DupProgress) => void): Promise<UnlistenFn> =>
    listen<DupProgress>("dup-progress", (e) => cb(e.payload)),
  dupDone: (cb: (p: { cancelled: boolean }) => void): Promise<UnlistenFn> =>
    listen<{ cancelled: boolean }>("dup-done", (e) => cb(e.payload)),
};

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Beklenmeyen bir hata oluştu.";
}
