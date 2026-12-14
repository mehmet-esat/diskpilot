import { useEffect, useId, useState } from "react";
import { motion } from "motion/react";
import { splitBytes } from "../lib/format";

/**
 * Kokpit göstergesi: 240°'lik kadran, ibre doluluk oranını gösterir.
 * Boş alan %10'un altındaysa kadran kırmızı, %20'nin altındaysa turuncu olur (durum her zaman metinle de yazılır).
 */
export function DriveGauge({ total, free, size = 168 }: { total: number; free: number; size?: number }) {
  const [mounted, setMounted] = useState(false);
  const gid = "dpg" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const used = Math.max(0, total - free);
  const ratio = total > 0 ? used / total : 0;
  const freeRatio = total > 0 ? free / total : 1;
  const tone = freeRatio < 0.1 ? "var(--danger-vivid)" : freeRatio < 0.2 ? "var(--warn-vivid)" : "var(--accent)";

  const cx = 50;
  const cy = 52;
  const r = 40;
  const start = 150; // derece, saat yönünde; 0 = sağ
  const sweep = 240;
  const pt = (deg: number, rad = r) => {
    const a = (deg * Math.PI) / 180;
    return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)] as const;
  };
  const arc = (from: number, to: number, rad = r) => {
    const [x0, y0] = pt(from, rad);
    const [x1, y1] = pt(to, rad);
    const large = to - from > 180 ? 1 : 0;
    return `M ${x0} ${y0} A ${rad} ${rad} 0 ${large} 1 ${x1} ${y1}`;
  };
  const end = start + sweep * ratio;
  const needle = start + sweep * ratio;
  const freeText = splitBytes(free);

  const ticks = Array.from({ length: 11 }, (_, i) => start + (sweep * i) / 10);

  return (
    <svg width={size} height={size * 0.86} viewBox="0 0 100 86" role="img" aria-label={`Doluluk yüzde ${Math.round(ratio * 100)}`}>
      <defs>
        {/* Doluluk yayı kobalttan camgöbeğine akar (uyarı durumlarında düz renk) */}
        <linearGradient id={gid} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      {/* kadran izi */}
      <path d={arc(start, start + sweep)} fill="none" stroke="var(--sunken)" strokeWidth="7" strokeLinecap="round" />
      <path d={arc(start, start + sweep)} fill="none" stroke="var(--line)" strokeWidth="7.6" strokeLinecap="round" opacity="0.6" />
      {/* dolu kısım */}
      {ratio > 0.002 && (
        <motion.path
          d={arc(start, Math.max(start + 0.5, end))}
          fill="none"
          stroke={tone === "var(--accent)" ? `url(#${gid})` : tone}
          strokeWidth="7"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        />
      )}
      {/* çentikler */}
      {ticks.map((t, i) => {
        const [x0, y0] = pt(t, r - 7.5);
        const [x1, y1] = pt(t, r - (i % 5 === 0 ? 12 : 10));
        return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--ink-3)" strokeWidth={i % 5 === 0 ? 1.1 : 0.7} strokeLinecap="round" />;
      })}
      {/* ibre */}
      {/* İbre yukarıyı (270°) gösterecek şekilde çizilir ve hedef açıya döndürülür */}
      <g
        style={{
          transform: `rotate(${(mounted ? needle : start) - 270}deg)`,
          transformBox: "view-box",
          transformOrigin: `${cx}px ${cy}px`,
          transition: "transform 0.9s cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        <line x1={cx} y1={cy} x2={cx} y2={cy - (r - 15)} stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round" />
      </g>
      <circle cx={cx} cy={cy} r="3.2" fill="var(--ink)" />
      <circle cx={cx} cy={cy} r="1.2" fill="var(--raised)" />
      {/* boş alan */}
      <text x={cx} y={cy + 22} textAnchor="middle" className="num" fill="var(--ink)" style={{ font: `600 12.5px var(--font-display)` }}>
        {freeText.value}
        <tspan fill="var(--ink-2)" style={{ font: `500 7.5px var(--font-sans)` }}>
          {" "}
          {freeText.unit}
        </tspan>
      </text>
      <text x={cx} y={cy + 31} textAnchor="middle" fill="var(--ink-2)" style={{ font: `400 6.5px var(--font-sans)` }}>
        boş
      </text>
    </svg>
  );
}
