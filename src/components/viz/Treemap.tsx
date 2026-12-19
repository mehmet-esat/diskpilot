import { useEffect, useMemo, useRef, useState } from "react";
import { hierarchy, treemap, treemapSquarify, type HierarchyRectangularNode } from "d3-hierarchy";
import type { VizNode } from "../../lib/types";
import { formatBytes } from "../../lib/format";
import { fitText, useCanvasSize, VIZ_FONT } from "./useCanvas";
import { levelColor, mix, SlotMap, type ColorMode, textOn, useIsDark, vizTheme } from "./palette";
import { VizTooltip, type HoverInfo } from "./VizTooltip";
import { LEVEL_LABEL, useKnownCatalog } from "../known";

type N = HierarchyRectangularNode<VizNode>;

/**
 * Kutu haritası: alan = boyut. İlk seviye klasörler kendi renginde,
 * ikinci seviye aynı rengin açık tonunda. Tıklanan klasöre girilir.
 */
export function Treemap({
  data,
  onOpen,
  slots,
  mode = "folder",
  onMenu,
}: {
  data: VizNode | null;
  onOpen: (id: number) => void;
  slots: SlotMap;
  mode?: ColorMode;
  /** Sağ tık: düğüm ve pencere koordinatları */
  onMenu?: (n: VizNode, x: number, y: number) => void;
}) {
  const { wrapRef, canvasRef, size } = useCanvasSize();
  const dark = useIsDark();
  const theme = vizTheme(dark);
  const catalog = useKnownCatalog();
  const [hover, setHover] = useState<N | null>(null);
  const [mouse, setMouse] = useState({ x: 0, y: 0 });
  const nodesRef = useRef<N[]>([]);

  const layout = useMemo(() => {
    if (!data || size.w < 10 || size.h < 10 || data.size <= 0) return null;
    const root = hierarchy(data)
      .sum((d) => (d.children.length ? 0 : Math.max(0, d.size)))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const t = treemap<VizNode>()
      .tile(treemapSquarify.ratio(1.25))
      .size([size.w, size.h])
      .paddingInner(2)
      .paddingOuter((d) => (d.depth === 0 ? 0 : 2))
      .paddingTop((d) => (d.depth === 1 && d.x1 - d.x0 > 48 && d.y1 - d.y0 > 52 ? 22 : d.depth === 0 ? 0 : 2));
    const laid = t(root);
    slots.assign(`${data.id}`, (laid.children ?? []).filter((c) => c.data.kind === "dir").map((c) => c.data.id));
    return laid;
  }, [data, size.w, size.h, slots]);

  const colorOf = (n: N): string => {
    if (mode === "safety") {
      const base = levelColor(n.data.known?.level ?? null, dark);
      return n.depth <= 1 ? base : mix(base, theme.surface, n.data.kind === "dir" ? (dark ? 0.2 : 0.26) : dark ? 0.4 : 0.46);
    }
    let top: N = n;
    while (top.depth > 1 && top.parent) top = top.parent;
    const slot = top.data.kind === "dir" ? slots.slot(top.data.id) : -1;
    const base = slot >= 0 ? theme.series[slot] : theme.other;
    if (n.depth <= 1) return base;
    const t = n.data.kind === "dir" ? (dark ? 0.32 : 0.38) : dark ? 0.55 : 0.62;
    return mix(base, theme.surface, t);
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    nodesRef.current = [];
    if (!layout) return;

    const all = layout.descendants().filter((n) => n.depth > 0) as N[];
    nodesRef.current = all;
    for (const n of all) {
      const w = n.x1 - n.x0;
      const h = n.y1 - n.y0;
      if (w < 0.5 || h < 0.5) continue;
      const col = colorOf(n);
      ctx.fillStyle = col;
      roundRect(ctx, n.x0, n.y0, w, h, n.depth === 1 ? 4 : 3);
      ctx.fill();

      // Etiketler
      const isHeader = n.depth === 1 && n.children && n.children.length > 0;
      const tc = textOn(col);
      if (isHeader) {
        if (n.y1 - n.y0 > 52 && w > 48) {
          ctx.fillStyle = tc;
          ctx.font = `600 12px ${VIZ_FONT}`;
          ctx.textBaseline = "middle";
          const sizeText = formatBytes(n.value ?? 0);
          ctx.font = `400 12px ${VIZ_FONT}`;
          const sw = ctx.measureText(sizeText).width;
          const showSize = w > sw + 70;
          ctx.font = `600 12px ${VIZ_FONT}`;
          const label = fitText(ctx, n.data.name, w - 12 - (showSize ? sw + 10 : 0));
          ctx.fillText(label, n.x0 + 7, n.y0 + 11.5);
          if (showSize) {
            ctx.font = `400 12px ${VIZ_FONT}`;
            ctx.globalAlpha = 0.85;
            ctx.fillText(sizeText, n.x1 - 7 - sw, n.y0 + 11.5);
            ctx.globalAlpha = 1;
          }
        }
      } else if (w > 54 && h > 34) {
        ctx.fillStyle = tc;
        ctx.textBaseline = "top";
        ctx.font = `600 12px ${VIZ_FONT}`;
        ctx.fillText(fitText(ctx, n.data.name, w - 12), n.x0 + 6, n.y0 + 6);
        ctx.font = `400 12px ${VIZ_FONT}`;
        ctx.globalAlpha = 0.85;
        ctx.fillText(fitText(ctx, formatBytes(n.value ?? 0), w - 12), n.x0 + 6, n.y0 + 22);
        ctx.globalAlpha = 1;
      }
    }

    if (hover) {
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = 2;
      roundRect(ctx, hover.x0 + 1, hover.y0 + 1, hover.x1 - hover.x0 - 2, hover.y1 - hover.y0 - 2, 3);
      ctx.stroke();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, size, dark, hover, mode]);

  function pick(x: number, y: number): N | null {
    let best: N | null = null;
    for (const n of nodesRef.current) {
      if (x >= n.x0 && x <= n.x1 && y >= n.y0 && y <= n.y1) {
        if (!best || n.depth > best.depth) best = n;
      }
    }
    return best;
  }

  const knownInfo = (k: VizNode["known"]): HoverInfo["known"] => {
    const e = k ? catalog.get(k.id) : undefined;
    if (!k || !e) return undefined;
    return { title: k.inherited ? `${e.title} içinde` : e.title, label: LEVEL_LABEL[k.level], ifDeleted: e.ifDeleted, color: levelColor(k.level, dark) };
  };

  const total = layout?.value ?? 0;
  const info: HoverInfo | null = hover
    ? {
        x: mouse.x,
        y: mouse.y,
        name: hover.data.name,
        size: hover.value ?? 0,
        pct: total ? ((hover.value ?? 0) * 100) / total : 0,
        color: colorOf(hover),
        known: knownInfo(hover.data.known),
        hint:
          hover.data.kind === "dir"
            ? "Açmak için tıklayın · sağ tık: menü"
            : hover.data.kind === "files"
              ? "Bu klasörün doğrudan içindeki dosyalar"
              : "Küçük klasörlerin toplamı",
      }
    : null;

  return (
    <div ref={wrapRef} className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Klasör boyutlarının kutu haritası"
        className={hover?.data.kind === "dir" ? "cursor-pointer" : ""}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - r.left;
          const y = e.clientY - r.top;
          setMouse({ x, y });
          const p = pick(x, y);
          if (p !== hover) setHover(p);
        }}
        onMouseLeave={() => setHover(null)}
        onContextMenu={(e) => {
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const p = pick(e.clientX - r.left, e.clientY - r.top);
          if (p && onMenu) {
            setHover(null);
            onMenu(p.data, e.clientX, e.clientY);
          }
        }}
        onClick={() => {
          if (hover?.data.kind === "dir") onOpen(hover.data.id);
        }}
      />
      <VizTooltip info={info} bounds={size} />
    </div>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rr);
}
