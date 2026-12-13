import { formatBytes, formatPercent } from "../../lib/format";

export interface HoverInfo {
  x: number;
  y: number;
  name: string;
  size: number;
  pct: number;
  hint?: string;
  color: string;
}

/** Grafik üzerindeki fareyi izleyen ipucu. Metin her zaman metin rengindedir, renk yalnızca işarette. */
export function VizTooltip({ info, bounds }: { info: HoverInfo | null; bounds: { w: number; h: number } }) {
  if (!info) return null;
  const W = 240;
  const left = Math.min(info.x + 14, bounds.w - W - 4);
  const top = info.y + 16 > bounds.h - 70 ? info.y - 70 : info.y + 16;
  return (
    <div
      className="pointer-events-none absolute z-10 rounded-lg border border-line-strong bg-raised px-3 py-2 text-[13px] shadow-[var(--shadow-pop)]"
      style={{ left: Math.max(4, left), top: Math.max(4, top), width: W }}
    >
      <p className="flex items-center gap-2 font-semibold">
        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: info.color }} />
        <span className="truncate">{info.name}</span>
      </p>
      <p className="num mt-0.5 text-ink-2">
        <span className="font-medium text-ink">{formatBytes(info.size)}</span> · bu görünümün {formatPercent(info.pct)}
      </p>
      {info.hint && <p className="mt-0.5 text-[12px] text-ink-3">{info.hint}</p>}
    </div>
  );
}
