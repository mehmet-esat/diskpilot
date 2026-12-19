import { formatBytes, formatPercent } from "../../lib/format";

export interface HoverInfo {
  x: number;
  y: number;
  name: string;
  size: number;
  pct: number;
  hint?: string;
  color: string;
  /** Tanınan klasörün açıklaması */
  known?: { title: string; label: string; ifDeleted: string; color: string };
}

/** Grafik üzerindeki fareyi izleyen ipucu. Metin her zaman metin rengindedir, renk yalnızca işarette. */
export function VizTooltip({ info, bounds }: { info: HoverInfo | null; bounds: { w: number; h: number } }) {
  if (!info) return null;
  const W = info.known ? 290 : 240;
  const H = info.known ? 150 : 70;
  const left = Math.min(info.x + 14, bounds.w - W - 4);
  const top = info.y + 16 > bounds.h - H ? info.y - H : info.y + 16;
  return (
    <div
      className="glass-float rim pointer-events-none absolute z-10 rounded-[14px] px-3 py-2 text-[13px]"
      style={{ left: Math.max(4, left), top: Math.max(4, top), width: W }}
    >
      <p className="flex items-center gap-2 font-semibold">
        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: info.color }} />
        <span className="truncate">{info.name}</span>
      </p>
      <p className="num mt-0.5 text-ink-2">
        <span className="font-medium text-ink">{formatBytes(info.size)}</span> · bu görünümün {formatPercent(info.pct)}
      </p>
      {info.known && (
        <div className="mt-1.5 border-t border-line pt-1.5">
          <p className="flex items-center gap-1.5 text-[12.5px] font-medium">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: info.known.color }} />
            <span className="min-w-0">
              {info.known.title} <span className="font-normal text-ink-2">· {info.known.label}</span>
            </span>
          </p>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-2">Silinirse: {info.known.ifDeleted}</p>
        </div>
      )}
      {info.hint && <p className="mt-1 text-[12px] text-ink-3">{info.hint}</p>}
    </div>
  );
}
