import { describe, expect, it } from "vitest";
import {
  baseName,
  formatBytes,
  formatDuration,
  formatPercent,
  formatRelative,
  middleEllipsis,
  parentPath,
  splitBytes,
} from "./format";

describe("formatBytes", () => {
  it("küçük değerler bayt olarak", () => {
    expect(formatBytes(0)).toBe("0 bayt");
    expect(formatBytes(1023)).toBe("1.023 bayt");
  });
  it("ikili ölçek ve Türkçe ondalık virgül", () => {
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(1024 ** 3 * 12.34)).toBe("12,3 GB");
    expect(formatBytes(1024 ** 3 * 512)).toBe("512 GB");
    expect(formatBytes(1024 ** 4 * 2)).toBe("2 TB");
  });
  it("geçersiz değer", () => {
    expect(formatBytes(-1)).toBe("—");
    expect(formatBytes(Number.NaN)).toBe("—");
  });
  it("sayı ve birimi ayırır", () => {
    expect(splitBytes(1024 ** 3 * 3.5)).toEqual({ value: "3,5", unit: "GB" });
  });
});

describe("diğer biçimler", () => {
  it("yüzde", () => {
    expect(formatPercent(12.345)).toBe("%12,3");
    expect(formatPercent(0.04)).toBe("<%0,1");
    expect(formatPercent(0)).toBe("%0");
  });
  it("göreli zaman", () => {
    const now = 1_800_000_000_000;
    expect(formatRelative(now - 5_000, now)).toBe("az önce");
    expect(formatRelative(now - 3 * 86_400_000, now)).toBe("3 gün önce");
    expect(formatRelative(now - 400 * 86_400_000, now)).toBe("1 yıl önce");
  });
  it("süre", () => {
    expect(formatDuration(4_200)).toBe("4 sn");
    expect(formatDuration(125_000)).toBe("2 dk 5 sn");
    expect(formatDuration(3_720_000)).toBe("1 sa 2 dk");
  });
  it("yol yardımcıları", () => {
    expect(baseName("C:\\Users\\a\\Belge.txt")).toBe("Belge.txt");
    expect(baseName("C:\\Users\\a\\")).toBe("a");
    expect(parentPath("C:\\Users\\a\\Belge.txt")).toBe("C:\\Users\\a");
    const long = "C:\\" + "x".repeat(200) + "\\son.txt";
    const short = middleEllipsis(long, 40);
    expect(short.length).toBe(40);
    expect(short.endsWith("son.txt")).toBe(true);
  });
});
