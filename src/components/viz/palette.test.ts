import { describe, expect, it } from "vitest";
import { contrast, levelColor, mix, textOn, vizTheme } from "./palette";

describe("güvenlik renkleri üzerindeki etiketler okunur", () => {
  for (const dark of [false, true]) {
    const surface = vizTheme(dark).surface;
    for (const level of ["safe", "caution", "keep", null] as const) {
      const base = levelColor(level, dark);
      // Kutu haritasının kullandığı tonlar: ilk düzey, iç klasör, iç dosyalar
      const tones = [base, mix(base, surface, dark ? 0.2 : 0.26), mix(base, surface, dark ? 0.4 : 0.46)];
      for (const c of tones) {
        it(`${dark ? "koyu" : "açık"} ${level ?? "tanınmıyor"} ${c}: kontrast ≥ 4,5`, () => {
          expect(contrast(textOn(c), c)).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }
});
