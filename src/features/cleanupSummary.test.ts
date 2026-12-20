import { expect, it } from "vitest";
import type { CleanupScanResult, RuleResult } from "../lib/types";
import { summarizeCleanup, type CleanupChoices } from "./cleanupSummary";

function rule(id: string, size: number, blocked: string | null = null): RuleResult {
  return { id, app: id, size, blocked, count: 2, rationale: "", reference: "", skippedRecent: 1, defaultOff: false };
}
const result: CleanupScanResult = {
  categories: [{ id: "temp", size: 500, count: 6, rules: [rule("a", 200), rule("b", 100), rule("c", 200, "Kilitli")] }],
  leftovers: [{ path: "eski", size: 25, confidence: "medium", files: 2, newestMtime: 0, evidence: [] }],
  recycleBinSize: 75, recycleBinItems: 1, isAdmin: false, rulesVersion: 1,
};
const choices: CleanupChoices = {
  cats: new Set(["temp"]), excludedRules: new Set(["b"]),
  excludedPaths: new Map([
    ["a1", { path: "a1", size: 15, rule: "a", mtime: 0 }],
    ["b1", { path: "b1", size: 10, rule: "b", mtime: 0 }],
  ]),
  recycle: false, leftSel: new Set(),
};

it("yalnızca seçili kuralların hariç tutulan dosyalarını düşer", () => {
  const summary = summarizeCleanup(result, choices);
  expect(summary.selected).toBe(185);
  expect(summary.byCategory.get("temp")).toBe(185);
  expect(summary.byRule.get("a")).toBe(185);
  expect(summary.available).toBe(400);
  expect(summary.skippedRecent).toBe(3);
});

it("kutu ve artıkları yalnızca seçilmişlerse toplar", () => {
  expect(summarizeCleanup(result, { ...choices, cats: new Set() }).selected).toBe(0);
  const summary = summarizeCleanup(result, { ...choices, recycle: true, leftSel: new Set(["eski"]) });
  expect(summary.selected).toBe(285);
  expect(summarizeCleanup(result).available).toBe(summary.available);
});
