import { expect, it } from "vitest";
import { commandQuery } from "./commandSearch";

it("Türkçe harfleri ve birden fazla sözcüğü arar", () => {
  expect(commandQuery("gecmis sil")("Silme geçmişi")).toBe(true);
  expect(commandQuery("INDIRILENLER")("İndirilenler")).toBe(true);
  expect(commandQuery("akis")("Akış görünümü")).toBe(true);
  expect(commandQuery("temiz")("Yinelenen dosyalar")).toBe(false);
});

it("eşit ve büyük klasörleri seçer, boyutsuz komutları dışarıda bırakır", () => {
  const q = commandQuery("önbellek 1,5 GB");
  expect(q("Önbellek")).toBe(false);
  expect(q("Önbellek", 1536 * 1024 ** 2)).toBe(true);
  expect(q("Önbellek", 1536 * 1024 ** 2 - 1)).toBe(false);
  expect(q("Oyunlar", 2 * 1024 ** 3)).toBe(false);
  expect(commandQuery("1kb")("a", 1024)).toBe(true);
  expect(commandQuery("1.5 tb")("a", 2 * 1024 ** 4)).toBe(true);
});
