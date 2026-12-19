import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { KnownEntry, KnownLevel, KnownRef } from "../lib/types";
import { OTHER_DARK, OTHER_LIGHT, useIsDark } from "./viz/palette";
import { cx } from "./ui";

export const LEVEL_LABEL: Record<KnownLevel, string> = {
  safe: "Güvenle silinir",
  caution: "Bedeli var, düşün",
  keep: "Silme",
};
export const UNKNOWN_LABEL = "Tanınmıyor";

const LEVEL_LIGHT: Record<KnownLevel, string> = { safe: "#1a9a55", caution: "#e8a20c", keep: "#d93a44" };
const LEVEL_DARK: Record<KnownLevel, string> = { safe: "#25a85f", caution: "#d4960c", keep: "#e0525a" };

/** Güvenlik düzeyinin rengi; tanınmayan (null) nötr gri. */
export function levelColor(level: KnownLevel | null, dark: boolean): string {
  if (!level) return dark ? OTHER_DARK : OTHER_LIGHT;
  return (dark ? LEVEL_DARK : LEVEL_LIGHT)[level];
}

let cache: Map<string, KnownEntry> | null = null;
let pending: Promise<Map<string, KnownEntry>> | null = null;

function loadCatalog() {
  pending ??= api
    .knownCatalog()
    .then((list) => (cache = new Map(list.map((e) => [e.id, e]))))
    .catch(() => {
      pending = null; // bir sonraki istekte yeniden denensin
      return new Map<string, KnownEntry>();
    });
  return pending;
}

/** Klasör açıklama kataloğu; uygulama boyunca bir kez çekilir. */
export function useKnownCatalog(): Map<string, KnownEntry> {
  const [map, setMap] = useState(() => cache ?? new Map<string, KnownEntry>());
  useEffect(() => {
    if (cache) return;
    let alive = true;
    loadCatalog().then((m) => alive && setMap(m));
    return () => {
      alive = false;
    };
  }, []);
  return map;
}

/** İpucu metni: ad, ne işe yaradığı ve silinirse ne olacağı. */
export function knownTooltip(e: KnownEntry, inherited: boolean) {
  return `${e.title}${inherited ? " içinde" : ""} · ${LEVEL_LABEL[e.level]}\nNe işe yarar: ${e.what}\nSilinirse: ${e.ifDeleted}`;
}

/** Ağaçta klasör adının yanındaki rozet: renkli nokta ve kısa ad (içindeyse yalnızca nokta). */
export function KnownBadge({ known, className }: { known: KnownRef | null; className?: string }) {
  const catalog = useKnownCatalog();
  const dark = useIsDark();
  if (!known) return null;
  const e = catalog.get(known.id);
  if (!e) return null;
  const dot = <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: levelColor(known.level, dark) }} />;
  if (known.inherited) {
    return (
      <span title={knownTooltip(e, true)} aria-label={`${e.title} içinde`} role="img" className={cx("flex shrink-0 items-center px-0.5", className)}>
        {dot}
      </span>
    );
  }
  return (
    <span
      title={knownTooltip(e, false)}
      className={cx(
        "flex min-w-0 max-w-[48%] shrink items-center gap-1.5 rounded-full bg-hover px-2 py-px text-[11.5px] leading-[18px] text-ink-2",
        className,
      )}
    >
      {dot}
      <span className="truncate">{e.title}</span>
    </span>
  );
}
