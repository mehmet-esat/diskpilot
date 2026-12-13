// En küçük pencere boyutunda (1000×660) ekranları görüntüler ve temizlik sonucunun sayfa
// değişiminde korunduğunu doğrular. Hiçbir şey silmez.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = browser.contexts()[0].pages().find((p) => p.url().includes("localhost:1420"));
mkdirSync("docs/screenshots/small", { recursive: true });
await page.addStyleTag({ content: "html.mica{--app-bg:#eef0f4}html.mica.dark{--app-bg:#1b1d22}" });
await page.setViewportSize({ width: 1000, height: 660 });
const nav = (n) => page.getByRole("button", { name: n, exact: true }).first().click();
const shot = async (file) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `docs/screenshots/small/${file}.png` });
  console.log("small/" + file);
};

await nav("Depolama gezgini");
await shot("gezgin");

// Temizlik: tara → başka sayfa → geri dön; sonuç korunmalı
await nav("Akıllı temizlik");
const start = page.getByRole("button", { name: /^(Taramayı başlat|Yeniden tara)$/ });
await start.first().click();
await page.getByText(/temizlenebilir alan bulundu/).waitFor({ timeout: 120000 });
await nav("Sürücüler");
await page.waitForTimeout(400);
await nav("Akıllı temizlik");
// Yeniden tarama başlatılmadan (en fazla 3 sn içinde) eski sonuç görünmeli
const kept = await page
  .getByText(/temizlenebilir alan bulundu/)
  .waitFor({ timeout: 3000 })
  .then(() => true, () => false);
console.log("Sayfa değişiminden sonra temizlik sonucu korundu:", kept);
await shot("temizlik");

await nav("Yinelenen dosyalar");
await shot("yinelenen");
await nav("Sürücüler");
await shot("surucular");
await page.setViewportSize(null).catch(() => {});
await browser.close().catch(() => {});
