import { create } from "zustand";
import type { CleanupFile, CleanupScanResult } from "../lib/types";

// Ana ekran yalnızca oturum içindeki tarama özetini kullanır. Dosya yolları kaydedilmez.
export const useCleanupStatus = create<{ running: boolean; found: number | null }>(() => ({
  running: false, found: null,
}));

export interface CleanupChoices {
  cats: Set<string>;
  excludedRules: Set<string>;
  excludedPaths: Map<string, CleanupFile>;
  recycle: boolean;
  leftSel: Set<string>;
}

export function summarizeCleanup(res: CleanupScanResult, choices?: CleanupChoices) {
  const excluded = new Map<string, number>();
  choices?.excludedPaths.forEach((file) => {
    excluded.set(file.rule, (excluded.get(file.rule) ?? 0) + file.size);
  });

  const byCategory = new Map<string, number>();
  const byRule = new Map<string, number>();
  let available = res.recycleBinItems ? res.recycleBinSize : 0;
  let selected = choices?.recycle ? available : 0;
  let skippedRecent = 0;
  for (const c of res.categories) {
    let bytes = 0;
    for (const r of c.rules) {
      skippedRecent += r.skippedRecent;
      if (r.blocked) continue;
      available += r.size;
      if (!choices?.cats.has(c.id) || choices.excludedRules.has(r.id)) continue;
      const size = Math.max(0, r.size - (excluded.get(r.id) ?? 0));
      byRule.set(r.id, size);
      bytes += size;
    }
    byCategory.set(c.id, bytes);
    selected += bytes;
  }
  for (const l of res.leftovers) {
    available += l.size;
    if (choices?.leftSel.has(l.path)) selected += l.size;
  }
  return { available, selected, skippedRecent, byCategory, byRule };
}
