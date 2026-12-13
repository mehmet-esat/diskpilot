// İnceleme penceresindeki son temizlik taramasının kural ve dosya özetini yazdırır (yalnızca okur).
import { chromium } from "@playwright/test";
const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = browser.contexts()[0].pages().find((p) => p.url().includes("localhost:1420"));
const out = await page.evaluate(async (cat) => {
  const inv = window.__TAURI_INTERNALS__.invoke;
  const page = await inv("cleanup_files", { category: cat, rule: null, offset: 0, limit: 15 });
  return page;
}, process.argv[2] ?? "appcache");
console.log("toplam dosya:", out.total);
for (const f of out.items) console.log((f.size / 1048576).toFixed(1).padStart(9), "MB", f.rule.padEnd(18), f.path);
await browser.close().catch(() => {});
