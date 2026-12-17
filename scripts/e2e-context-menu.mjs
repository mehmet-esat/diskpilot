// Gezgin sağ tık menüsü testi — test ağacında (%TEMP%\DiskPilot-test-e2e). Silme adımında
// yalnızca 1. onay penceresinin açıldığı doğrulanır, sonra vazgeçilir: hiçbir şey silinmez.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const testRoot = join(process.env.TEMP, "DiskPilot-test-e2e");
const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = browser.contexts()[0].pages().find((p) => p.url().includes("localhost:1420"));
await page.reload();
await page.getByRole("heading", { name: "Sürücüler" }).waitFor();
mkdirSync("docs/screenshots/e2e", { recursive: true });
const check = (label, ok) => {
  console.log(`${ok ? "GEÇTİ " : "KALDI "} ${label}`);
  if (!ok) process.exitCode = 1;
};


// Dosya Gezgini pencereleri (Shell.Application üzerinden): yalnızca testin açtığı pencereler kapatılır
const explorerWindows = () =>
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/explorer-windows.ps1"], { encoding: "utf8" })
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [hwnd, path] = l.split("\t");
      return { hwnd, path: (path ?? "").toLowerCase() };
    });
const closeExplorer = (hwnd) =>
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/explorer-windows.ps1", "-Close", hwnd]);
async function opensExplorerAt(action, folder) {
  const before = new Set(explorerWindows().map((w) => w.hwnd));
  await action();
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(300);
    const w = explorerWindows().find((x) => !before.has(x.hwnd) && x.path === folder.toLowerCase());
    if (w) {
      closeExplorer(w.hwnd);
      return true;
    }
  }
  return false;
}

await page.getByRole("button", { name: "Depolama gezgini", exact: true }).first().click();
await page.evaluate(async (p) => (await import("/src/lib/scanController.ts")).beginScan(p), testRoot);
await page.getByText(/sürdü/).waitFor();

const row = page.locator("[role=row]", { hasText: "Oyunlar" }).first();
await row.click({ button: "right" });
const menu = page.getByRole("menu");
await menu.waitFor();
await page.screenshot({ path: "docs/screenshots/e2e/sag-tik-menu.png" });
const labels = await menu.getByRole("menuitem").allInnerTexts();
console.log("Menü:", labels.join(" | "));
for (const l of ["Dosya Gezgini'nde aç", "Dosya Gezgini'nde göster", "Bu klasörün içine gir", "Yolu kopyala", "Sil…"]) {
  check(`menüde "${l}" var`, labels.includes(l));
}

// Esc ile kapanır
await page.keyboard.press("Escape");
check("Esc ile kapandı", (await menu.count()) === 0);

// "Dosya Gezgini'nde aç" klasörün kendisini, "göster" üst klasörünü açar
check(
  "Dosya Gezgini'nde aç: Oyunlar klasörü açıldı",
  await opensExplorerAt(async () => {
    await row.click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Dosya Gezgini'nde aç" }).click();
  }, join(testRoot, "Oyunlar")),
);
check(
  "Dosya Gezgini'nde göster: üst klasör açıldı",
  await opensExplorerAt(async () => {
    await row.click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Dosya Gezgini'nde göster" }).click();
  }, testRoot),
);

// "Bu klasörün içine gir" klasöre odaklanır
await row.click({ button: "right" });
await menu.getByRole("menuitem", { name: "Bu klasörün içine gir" }).click();
const entered = await page
  .locator("[role=row]", { hasText: "Oyun A" })
  .first()
  .waitFor({ timeout: 5000 })
  .then(() => true, () => false);
if (!entered) await page.screenshot({ path: "docs/screenshots/e2e/klasore-gir-hata.png" });
check("klasörün içine girildi", entered);
await page.getByRole("navigation", { name: "Konum" }).getByRole("button").first().click();

// Dosya satırında "Aç" görünür
const fileRow = page.locator("[role=row]", { hasText: "büyük.iso" }).first();
await page.locator("[role=row]", { hasText: "Kurulum" }).first().getByRole("button", { name: "Genişlet" }).click();
await fileRow.click({ button: "right" });
check('dosyada "Aç" var', (await menu.getByRole("menuitem").allInnerTexts()).includes("Aç"));
await page.keyboard.press("Escape");

// Sil… → 1. onay açılır (vazgeçilir, hiçbir şey silinmez)
await page.locator("[role=row]", { hasText: "Belgeler" }).first().click({ button: "right" });
await menu.getByRole("menuitem", { name: "Sil…" }).click();
await page.getByText("Silinecekleri gözden geçirin").waitFor();
check("Sil… iki onaylı akışı başlattı", await page.getByText(join(testRoot, "Belgeler")).first().isVisible());
await page.getByRole("dialog").getByRole("button", { name: "Vazgeç" }).click();
await browser.close().catch(() => {});
