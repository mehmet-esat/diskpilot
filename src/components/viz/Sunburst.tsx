import { useEffect, useMemo, useRef, useState } from "react";
import { hierarchy, partition, type HierarchyRectangularNode } from "d3-hierarchy";
import type { VizNode } from "../../lib/types";
import { formatBytes } from "../../lib/format";
import { fitText, useCanvasSize, VIZ_FONT } from "./useCanvas";
import { levelColor, mix, SlotMap, type ColorMode, useIsDark, vizTheme } from "./palette";
import { VizTooltip, type HoverInfo } from "./VizTooltip";
import { LEVEL_LABEL, useKnownCatalog } from "../known";

type N = HierarchyRectangularNode<VizNode>;

/**
 * Halka grafik: merkez = açık klasör, her halka bir alt seviye, açı = boyut.
 * Dış halkalar aynı rengin açık tonlarıdır.
 */
export function Sunburst({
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
  const geo = useRef({ cx: 0, cy: 0, r0: 0, ring: 0 });

  const layout = useMemo(() => {
    if (!data || data.size <= 0) return null;
    const root = hierarchy(data)
      .sum((d) => (d.children.length ? 0 : Math.max(0, d.size)))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const p = partition<VizNode>().size([2 * Math.PI, root.height + 1]);
    const laid = p(root);
    slots.assign(`${data.id}`, (laid.children ?? []).filter((c) => c.data.kind === "dir").map((c) => c.data.id));
    return laid;
  }, [data, slots]);

  const colorOf = (n: N): string => {
    if (mode === "safety") {
      const base = levelColor(n.data.known?.level ?? null, dark);
      return n.depth <= 1 ? base : mix(base, theme.surface, Math.min(0.5, (n.depth - 1) * (dark ? 0.18 : 0.22)));
    }
    let top: N = n;
    while (top.depth > 1 && top.parent) top = top.parent;
    const slot = top.data.kind === "dir" ? slots.slot(top.data.id) : -1;
    const base = slot >= 0 ? theme.series[slot] : theme.other;
    if (n.data.kind !== "dir") return mix(base, theme.surface, n.depth === 1 ? 0.15 : 0.6);
    return n.depth <= 1 ? base : mix(base, theme.surface, Math.min(0.62, (n.depth - 1) * (dark ? 0.24 : 0.28)));
  };

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    if (!layout || size.w < 40 || size.h < 40) return;

    const R = Math.min(size.w, size.h) / 2 - 8;
    const levels = layout.height;
    const r0 = R * 0.3;
    const ring = levels > 0 ? (R - r0) / levels : 0;
    const cx = size.w / 2;
    const cy = size.h / 2;
    geo.current = { cx, cy, r0, ring };

    for (const n of layout.descendants() as N[]) {
      if (n.depth === 0) continue;
      const a0 = n.x0 - Math.PI / 2;
      const a1 = n.x1 - Math.PI / 2;
      if (a1 - a0 < 0.002) continue;
      const ri = r0 + (n.depth - 1) * ring;
      const ro = ri + ring;
      ctx.beginPath();
      ctx.arc(cx, cy, ro, a0, a1);
      ctx.arc(cx, cy, ri + 1, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = colorOf(n);
      ctx.fill();
      // Dilimler arası 2px yüzey boşluğu
      ctx.strokeStyle = theme.surface;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    if (hover && hover.depth > 0) {
      const ri = r0 + (hover.depth - 1) * ring;
      ctx.beginPath();
      ctx.arc(cx, cy, ri + ring - 1, hover.x0 - Math.PI / 2, hover.x1 - Math.PI / 2);
      ctx.arc(cx, cy, ri + 2, hover.x1 - Math.PI / 2, hover.x0 - Math.PI / 2, true);
      ctx.closePath();
      ctx.strokeStyle = theme.ink;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Merkez: açık klasör ve toplamı
    ctx.fillStyle = theme.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${Math.max(14, Math.min(22, r0 / 3.2))}px ${VIZ_FONT}`;
    ctx.fillText(formatBytes(layout.value ?? 0), cx, cy - 2);
    ctx.font = `400 12px ${VIZ_FONT}`;
    ctx.fillStyle = theme.ink2;
    ctx.fillText(fitText(ctx, layout.data.name, r0 * 1.7), cx, cy + 18);
    ctx.textAlign = "start";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, size, dark, hover, mode]);

  function pick(x: number, y: number): N | null {
    if (!layout) return null;
    const { cx, cy, r0, ring } = geo.current;
    const dx = x - cx;
    const dy = y - cy;
    const r = Math.hypot(dx, dy);
    if (r < r0 || ring <= 0) return null;
    const depth = Math.floor((r - r0) / ring) + 1;
    let a = Math.atan2(dy, dx) + Math.PI / 2;
    if (a < 0) a += 2 * Math.PI;
    for (const n of layout.descendants() as N[]) {
      if (n.depth === depth && a >= n.x0 && a < n.x1) return n;
    }
    return null;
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
        hint: hover.data.kind === "dir" ? "Açmak için tıklayın · sağ tık: menü" : hover.data.kind === "files" ? "Klasörün kendi dosyaları" : "Küçük klasörlerin toplamı",
      }
    : null;

  return (
    <div ref={wrapRef} className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Klasör boyutlarının halka grafiği"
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
