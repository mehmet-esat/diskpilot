// Uçtan uca kalıcı silme testi — YALNIZCA %TEMP%\DiskPilot-test-e2e\Silinecek klasöründe.
// Gerçek uygulamada iki onaydan geçer, klasörün diskten kalktığını, ağacın güncellendiğini ve
// silme geçmişine yazıldığını doğrular.
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const testRoot = join(process.env.TEMP, "DiskPilot-test-e2e");
const target = join(testRoot, "Silinecek");
if (!testRoot.includes("DiskPilot-test-") || !existsSync(target)) {
  console.error("Test klasörü yok; önce scripts/make-test-tree.ps1 çalıştırın.");
  process.exit(2);
}
const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = browser.contexts()[0].pages().find((p) => p.url().includes("localhost:1420"));
await page.reload();
await page.getByRole("heading", { name: "Sürücüler" }).waitFor();
mkdirSync("docs/screenshots/e2e", { recursive: true });
const nav = (n) => page.getByRole("button", { name: n, exact: true }).first().click();
const check = (label, ok) => {
  console.log(`${ok ? "GEÇTİ " : "KALDI "} ${label}`);
  if (!ok) process.exitCode = 1;
};

await nav("Depolama gezgini");
await page.evaluate(async (p) => (await import("/src/lib/scanController.ts")).beginScan(p), testRoot);
await page.getByText(/sürdü/).waitFor();
await page.getByRole("radio", { name: "Ayrıntılar", exact: true }).click();
await page.locator("[role=row]", { hasText: "Silinecek" }).first().waitFor();
const fileCount = () => page.evaluate(async () => (await import("/src/store.ts")).useApp.getState().scan.summary.totalFiles);
const initialFiles = await fileCount();
const before = await page.locator("[role=row]", { hasText: "Silinecek" }).count();
check("Silinecek klasörü ağaçta görünüyor", before > 0);

await page.locator("[role=row]", { hasText: "Silinecek" }).first().getByRole("checkbox").check({ force: true });
await page.getByRole("button", { name: "Sil…" }).click();
await page.getByText("Silinecekleri gözden geçirin").waitFor();
check("1. onay özeti hedef yolu gösteriyor", await page.getByText(target, { exact: false }).first().isVisible());
await page.getByRole("button", { name: "Devam et" }).click();
await page.getByText("Son onay").waitFor();
const delBtn = page.getByRole("button", { name: "Kalıcı olarak sil" });
check("Onay kutusu işaretlenmeden sil düğmesi kapalı", await delBtn.isDisabled());
await page.getByRole("checkbox", { name: "Geri alınamayacağını anlıyorum" }).check({ force: true });
await delBtn.click();
await page.getByText("Silme tamamlandı").waitFor({ timeout: 30000 });
await page.screenshot({ path: "docs/screenshots/e2e/silme-sonuc.png" });
check("Klasör diskten kalktı", !existsSync(target));
check("Kardeş klasörlere dokunulmadı", existsSync(join(testRoot, "Oyunlar")) && existsSync(join(testRoot, "Belgeler")));
await page.getByRole("dialog").getByRole("button", { name: "Kapat" }).click();
await page.waitForFunction(async (count) => (await import("/src/store.ts")).useApp.getState().scan.summary.totalFiles < count, initialFiles);
check("silme sonrası özet yenilendi", await fileCount() === initialFiles - 3);
check("Ağaç güncellendi (Silinecek artık yok)", (await page.locator("[role=row]", { hasText: "Silinecek" }).count()) === 0);

await nav("Silme geçmişi");
const entry = page.getByText(target, { exact: true }).first();
await entry.waitFor({ timeout: 30_000 });
check("Silme geçmişinde bu testin kaydı var", await entry.isVisible());
await page.screenshot({ path: "docs/screenshots/e2e/gecmis.png" });
await browser.close().catch(() => {});
