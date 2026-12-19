// Rust tarafındaki serde yapılarının birebir karşılıkları (camelCase).

export interface DriveInfo {
  root: string;
  label: string;
  fileSystem: string;
  kind: string; // "fixed" | "removable" | "network" | "ram" | ...
  total: number;
  free: number;
  ssd: boolean | null;
}

export interface SystemInfo {
  isAdmin: boolean;
  recycleBinSize: number;
  recycleBinItems: number;
  version: string;
  userProfile: string;
  mica: boolean;
  rulesVersion: number;
  logPath: string;
}

export const NodeFlags = {
  DENIED: 1,
  PARTIAL_BELOW: 2,
  LINK: 4,
  CYCLE: 8,
  DEPTH: 16,
  DELETED: 32,
  HARDLINK: 64,
  CLOUD: 128,
} as const;

export interface Row {
  kind: "dir" | "file";
  /** Klasörde düğüm kimliği; dosyada içinde bulunduğu klasörün kimliği */
  id: number;
  name: string;
  path: string;
  size: number;
  files: number;
  dirs: number;
  mtime: number;
  pctParent: number;
  pctTotal: number;
  flags: number;
  hasChildren: boolean;
  cloudSize: number;
  hardlinkElsewhere: number;
  link: boolean;
  cloud: boolean;
  known: KnownRef | null;
}

export type KnownLevel = "safe" | "caution" | "keep";

/** Tanınan klasör: kataloğa kimlikle bağlanır. `inherited` = tanınan klasörün içinde. */
export interface KnownRef {
  id: string;
  level: KnownLevel;
  inherited: boolean;
}

export interface KnownEntry {
  id: string;
  level: KnownLevel;
  title: string;
  what: string;
  ifDeleted: string;
  subtree: boolean;
}

export interface Crumb {
  id: number;
  name: string;
}

export interface NodeDetail {
  row: Row;
  crumbs: Crumb[];
  ownSize: number;
  ownFiles: number;
}

export interface ScanStarted {
  scanId: number;
  root: string;
}

export interface ScanProgress {
  scanId: number;
  files: number;
  dirs: number;
  bytes: number;
  current: string;
  elapsedMs: number;
  state: "running" | "paused" | "cancelling";
}

export interface ScanDone {
  scanId: number;
  cancelled: boolean;
  elapsedMs: number;
  error: string | null;
}

export interface ScanSummary {
  scanId: number;
  root: string;
  finished: boolean;
  cancelled: boolean;
  elapsedMs: number;
  totalSize: number;
  totalFiles: number;
  totalDirs: number;
  flags: number;
  hardlinkDetection: boolean;
}

export interface VizNode {
  id: number;
  name: string;
  /** "files" ve "other" düğümlerinde üst klasörün yolu */
  path: string;
  size: number;
  kind: "dir" | "other" | "files";
  flags: number;
  known: KnownRef | null;
  children: VizNode[];
}

export interface LargeFile {
  path: string;
  name: string;
  size: number;
  mtime: number;
  node: number;
}

export interface ExtStat {
  ext: string;
  size: number;
  count: number;
}

export type DeleteMode = "permanent" | "recycleBin";

export interface DeleteRequestItem {
  path: string;
  category?: string | null;
  node?: number | null;
  parentNode?: number | null;
  partial?: boolean;
}

export interface PlannedItem {
  path: string;
  isDir: boolean;
  size: number;
  files: number;
  dirs: number;
  category: string | null;
  warnings: string[];
}

export interface Refusal {
  path: string;
  reason: string;
}

export interface DeleteSummary {
  token: string;
  mode: DeleteMode;
  items: PlannedItem[];
  refused: Refusal[];
  totalSize: number;
  totalFiles: number;
  totalDirs: number;
  expiresInMs: number;
}

export interface Failure {
  path: string;
  reason: string;
  lockedBy: string[];
}

export interface DeleteResult {
  deletedFiles: number;
  deletedDirs: number;
  deletedBytes: number;
  freedBytes: number | null;
  failures: Failure[];
  refused: Refusal[];
}

export interface HistoryEntry {
  time: string;
  path: string;
  isDir: boolean;
  size: number;
  files: number;
  category: string | null;
  mode: DeleteMode;
  ok: boolean;
}

export interface CleanupFile {
  path: string;
  size: number;
  mtime: number;
  rule: string;
}

export interface RuleResult {
  id: string;
  app: string;
  rationale: string;
  reference: string;
  size: number;
  count: number;
  skippedRecent: number;
  blocked: string | null;
  /** Kategori seçilse bile bu kural seçili gelmez */
  defaultOff: boolean;
}

export interface CategoryResult {
  id: string;
  size: number;
  count: number;
  rules: RuleResult[];
}

export interface Leftover {
  path: string;
  size: number;
  files: number;
  newestMtime: number;
  confidence: "high" | "medium";
  evidence: string[];
}

export interface CleanupScanResult {
  categories: CategoryResult[];
  recycleBinSize: number;
  recycleBinItems: number;
  leftovers: Leftover[];
  isAdmin: boolean;
  rulesVersion: number;
}

export interface FilePage {
  total: number;
  items: CleanupFile[];
}

export interface CleanupSelection {
  categories: string[];
  excludedRules: string[];
  excludedPaths: string[];
  recycleBin: boolean;
  leftovers: string[];
}

export interface DupFile {
  path: string;
  mtime: number;
}

export interface DupGroup {
  id: number;
  size: number;
  wasted: number;
  files: DupFile[];
}

export interface DupProgress {
  phase: number; // 0 listeleme, 1 kısmi özet, 2 tam özet, 3 bitti
  filesSeen: number;
  bytesHashed: number;
  bytesToHash: number;
}
