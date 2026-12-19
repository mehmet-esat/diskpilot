import { useEffect, useState } from "react";

/**
 * Kategorik palet (dataviz referans paleti, sabit sıra, döngü yok).
 * İlk 8 klasör renk alır; geri kalanlar nötr griye katlanır.
 * Işık/koyu değerleri her tema için ayrı seçilmiştir.
 */
export const SERIES_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const SERIES_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const OTHER_LIGHT = "#a3aab8";
export const OTHER_DARK = "#5d6472";

/** Grafik renklendirme: ilk düzey klasöre göre ya da güvenlik düzeyine göre. */
export type ColorMode = "folder" | "safety";

export type SafetyLevel = "safe" | "caution" | "keep";
const LEVEL_LIGHT: Record<SafetyLevel, string> = { safe: "#1a9a55", caution: "#e8a20c", keep: "#d93a44" };
const LEVEL_DARK: Record<SafetyLevel, string> = { safe: "#25a85f", caution: "#d4960c", keep: "#e0525a" };

/** Güvenlik düzeyinin rengi; tanınmayan (null) nötr gri. */
export function levelColor(level: SafetyLevel | null, dark: boolean): string {
  if (!level) return dark ? OTHER_DARK : OTHER_LIGHT;
  return (dark ? LEVEL_DARK : LEVEL_LIGHT)[level];
}

export interface VizTheme {
  dark: boolean;
  series: string[];
  other: string;
  surface: string;
  ink: string;
  inkOnColor: string;
  ink2: string;
}

export function vizTheme(dark: boolean): VizTheme {
  return dark
    ? { dark, series: SERIES_DARK, other: OTHER_DARK, surface: "#2a2d34", ink: "#eceef2", inkOnColor: "#ffffff", ink2: "#b3b9c5" }
    : { dark, series: SERIES_LIGHT, other: OTHER_LIGHT, surface: "#ffffff", ink: "#141820", inkOnColor: "#ffffff", ink2: "#4a5263" };
}

/** html.dark sınıfını izler. */
export function useIsDark() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

/** Hex rengi yüzey rengine doğru karıştırır (0 = renk, 1 = yüzey). */
export function mix(hex: string, toward: string, t: number) {
  const a = parse(hex);
  const b = parse(toward);
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

function parse(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Renk üzerinde okunur metin için açık/koyu seçimi. */
export function textOn(hex: string) {
  const [r, g, b] = parse(hex);
  const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return l > 0.62 ? "#141820" : "#ffffff";
}

/**
 * Renk kimliği klasöre bağlıdır, sıraya değil: aynı klasör görünümünde bir klasör
 * silinse bile kalanların rengi değişmez.
 */
export class SlotMap {
  private map = new Map<number, number>();
  private key = "";
  assign(scope: string, ids: number[]) {
    if (scope !== this.key) {
      this.key = scope;
      this.map.clear();
    }
    const used = new Set(this.map.values());
    for (const id of ids) {
      if (this.map.has(id)) continue;
      let slot = -1;
      for (let i = 0; i < 8; i++) {
        if (!used.has(i)) {
          slot = i;
          break;
        }
      }
      if (slot < 0) break;
      this.map.set(id, slot);
      used.add(slot);
    }
  }
  slot(id: number) {
    return this.map.get(id) ?? -1;
  }
}
