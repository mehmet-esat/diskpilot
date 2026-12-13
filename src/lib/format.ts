// Türkçe biçimlendirme yardımcıları.
// Boyutlar Windows Gezgini ile aynı ölçekte gösterilir: 1 KB = 1024 bayt, birimler KB/MB/GB/TB.

const UNITS = ["bayt", "KB", "MB", "GB", "TB", "PB"];

const nf0 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${nf0.format(bytes)} ${UNITS[0]}`;
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < UNITS.length - 1) {
    v /= 1024;
    u++;
  }
  // 1000–1023 aralığı bir üst birime yuvarlanmasın diye üç basamakta ondalık yok
  const f = v >= 100 ? nf0 : v >= 10 ? nf1 : nf2;
  return `${f.format(v)} ${UNITS[u]}`;
}

/** Boyutu sayı ve birim olarak ayırır (büyük başlık gösterimleri için). */
export function splitBytes(bytes: number): { value: string; unit: string } {
  const s = formatBytes(bytes);
  const i = s.lastIndexOf(" ");
  return { value: s.slice(0, i), unit: s.slice(i + 1) };
}

export function formatCount(n: number): string {
  return nf0.format(n);
}

export function formatPercent(p: number): string {
  if (!Number.isFinite(p)) return "—";
  if (p > 0 && p < 0.1) return "<%0,1";
  return `%${nf1.format(p)}`;
}

export function plural(n: number, word: string): string {
  // Türkçede sayıdan sonra ad tekil kalır: "3 dosya"
  return `${formatCount(n)} ${word}`;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatDate(ms: number): string {
  if (!ms || ms <= 0) return "—";
  return dateFmt.format(new Date(ms));
}

export function formatDateTime(ms: number | string): string {
  const d = typeof ms === "string" ? new Date(ms) : new Date(ms);
  if (Number.isNaN(d.getTime())) return "—";
  return dateTimeFmt.format(d);
}

export function formatRelative(ms: number, now = Date.now()): string {
  if (!ms || ms <= 0) return "—";
  const diff = now - ms;
  const day = 86_400_000;
  if (diff < 60_000) return "az önce";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} dakika önce`;
  if (diff < day) return `${Math.floor(diff / 3_600_000)} saat önce`;
  if (diff < 30 * day) return `${Math.floor(diff / day)} gün önce`;
  if (diff < 365 * day) return `${Math.floor(diff / (30 * day))} ay önce`;
  return `${Math.floor(diff / (365 * day))} yıl önce`;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} sn`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return r ? `${m} dk ${r} sn` : `${m} dk`;
  const h = Math.floor(m / 60);
  return `${h} sa ${m % 60} dk`;
}

/** Uzun yolu ortadan kısaltır: C:\Users\…\Cache\Data */
export function middleEllipsis(path: string, max = 64): string {
  if (path.length <= max) return path;
  const keep = max - 1;
  const head = Math.ceil(keep * 0.4);
  const tail = keep - head;
  return `${path.slice(0, head)}…${path.slice(path.length - tail)}`;
}

export function baseName(path: string): string {
  const p = path.replace(/[\\/]+$/, "");
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return i >= 0 ? p.slice(i + 1) : p;
}

export function parentPath(path: string): string {
  const p = path.replace(/[\\/]+$/, "");
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return i >= 0 ? p.slice(0, i) : "";
}
