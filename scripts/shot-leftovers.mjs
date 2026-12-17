// Akıllı temizlik: "Kaldırılmış uygulama artıkları" bölümünün ekran görüntüsü (açık + koyu).
// Yalnızca tarar ve görüntü alır; hiçbir şey silinmez.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = browser.contexts()[0].pages().find((p) => p.url().includes("localhost:1420"));
page.setDefaultTimeout(180_000);
mkdirSync("docs/screenshots/e2e", { recursive: true });
for (const theme of ["light", "dark"]) {
  await page.evaluate((t) => localStorage.setItem("diskpilot.settings.v1", JSON.stringify({ theme: t, deleteMode: "permanent" })), theme);
  await page.reload();
  await page.getByRole("button", { name: "Akıllı temizlik", exact: true }).first().click();
  const start = page.getByRole("button", { name: "Taramayı başlat" });
  // Sayfa geçişi bitmeden görünürlük sorgusu yanlış sonuç verebilir: kısa süre bekle
  await start.waitFor({ timeout: 5000 }).then(() => start.click(), () => {});
  await page.getByRole("button", { name: "Yeniden tara" }).waitFor();
  const h = page.getByRole("heading", { name: "Kaldırılmış uygulama artıkları" });
  await h.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const el = [...document.querySelectorAll("h2")].find((x) => x.textContent?.includes("Kaldırılmış uygulama"));
    el?.scrollIntoView({ block: "start" });
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `docs/screenshots/e2e/kalintilar-${theme}.png` });
  const counts = await page.evaluate(() => {
    const sec = [...document.querySelectorAll("section")].find((s) => s.textContent?.includes("Kaldırılmış uygulama artıkları"));
    const boxes = [...(sec?.querySelectorAll("input[type=checkbox]") ?? [])];
    return { toplam: boxes.length, secili: boxes.filter((b) => b.checked).length };
  });
  console.log(theme, JSON.stringify(counts));
}
await browser.close().catch(() => {});
