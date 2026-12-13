import { useEffect, useRef, useState } from "react";

/** Kapsayıcının boyutunu izler ve yüksek DPI için tuvali ölçekler. */
export function useCanvasSize() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0, dpr: 1 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height), dpr: window.devicePixelRatio || 1 });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.width = Math.max(1, Math.round(size.w * size.dpr));
    c.height = Math.max(1, Math.round(size.h * size.dpr));
    c.style.width = `${size.w}px`;
    c.style.height = `${size.h}px`;
  }, [size]);

  return { wrapRef, canvasRef, size };
}

/** Metni verilen genişliğe sığdırır (sonuna … ekler). */
export function fitText(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (max <= 8) return "";
  if (ctx.measureText(text).width <= max) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + "…").width <= max) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + "…" : "";
}

export const VIZ_FONT = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
