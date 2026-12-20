// Gerçek DiskPilot penceresinden (WebView2, CDP 9222) ekran görüntüleri alır.
// Ön koşul: uygulama WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 ile açık
// ve %TEMP%\DiskPilot-test-e2e test ağacı hazır. Hiçbir şey silinmez: silme penceresinde "Vazgeç" seçilir.
// Kullanım: node scripts/shots.mjs [light|dark|both]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const which = process.argv[2] ?? "both";
const themes = which === "both" ? ["light", "dark"] : [which];
const testRoot = join(process.env.TEMP, "DiskPilot-test-e2e");

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes("localhost:1420")) ?? ctx.pages()[0];
page.setDefaultTimeout(60_000);

const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

const nav = (name) => page.getByRole("button", { name, exact: true }).click();
const settle = () => page.waitForTimeout(450);

for (const theme of themes) {
  const dir = join("docs", "screenshots", theme);
  mkdirSync(dir, { recursive: true });
  const shot = async (name) => {
    await settle();
    await page.screenshot({ path: join(dir, `${name}.png`) });
    console.log(`  ${theme}/${name}.png`);
  };

  await page.evaluate((t) => localStorage.setItem("diskpilot.settings.v1", JSON.stringify({ theme: t, deleteMode: "permanent" })), theme);
  await page.reload();
  await page.getByRole("heading", { name: "Sürücüler" }).waitFor();
  await page.getByRole("button", { name: /^(Tara|Taramayı görüntüle)$/ }).first().waitFor();
  await shot("01-surucular");

  await nav("Depolama gezgini");
  await shot("02-gezgin-bos");

  // Test ağacını tara
  await page.evaluate(async (p) => (await import("/src/lib/scanController.ts")).beginScan(p), testRoot);
  await page.getByText(/sürdü/).waitFor();
  await page.getByRole("region", { name: "Alan dağılımı" }).waitFor();
  await shot("03-akis");
  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox", { name: "Komut veya klasör ara" });
  await input.fill("300 mb");
  await page.getByRole("option", { name: /Oyunlar/ }).waitFor();
  await shot("03-komutlar");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.getByRole("region", { name: "Alan dağılımı" }).getByRole("button", { name: /Oyun A/ }).waitFor();
  await nav("Sürücüler");
  await page.getByRole("button", { name: /Akış’ı aç/ }).click();
  await page.getByRole("region", { name: "Alan dağılımı" }).getByRole("button", { name: /Oyunlar/ }).waitFor();
  const original = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 1000, height: 660 });
  await shot("akis-kucuk");
  await page.setViewportSize(original);
  await page.getByRole("radio", { name: "Ayrıntılar", exact: true }).click();
  await shot("03-gezgin-kutu-haritasi");
  await page.getByRole("radio", { name: "Halka" }).click();
  await shot("04-gezgin-halka");
  await page.getByRole("radio", { name: "En büyükler" }).click();
  await shot("05-gezgin-en-buyukler");
  await page.getByRole("radio", { name: "Türler" }).click();
  await shot("06-gezgin-turler");
  await page.getByRole("radio", { name: "Kutu haritası" }).click();

  // Bir klasörü genişlet
  const oyunlar = page.locator("[role=row]", { hasText: "Oyunlar" }).first();
  await oyunlar.getByRole("button", { name: "Genişlet" }).click();
  await shot("07-gezgin-genisletilmis");

  // Silme akışı: özet ve son onay, sonra vazgeç (silinmez)
  await page.locator("[role=row]", { hasText: "Silinecek" }).first().getByRole("checkbox").check({ force: true });
  await shot("08-gezgin-secim");
  await page.getByRole("button", { name: "Sil…" }).click();
  await page.getByText("Silinecekleri gözden geçirin").waitFor();
  await shot("09-silme-ozet");
  await page.getByRole("button", { name: "Devam et" }).click();
  await page.getByText("Son onay").waitFor();
  await page.getByRole("checkbox", { name: "Geri alınamayacağını anlıyorum" }).check({ force: true });
  await page.keyboard.press("Control+k");
  if (await page.getByRole("combobox").count()) throw new Error("Onay üzerinde komut açıldı");
  await shot("10-silme-son-onay");
  await page.getByRole("button", { name: "Vazgeç" }).click();
  await page.locator("[role=row]", { hasText: "Silinecek" }).first().getByRole("checkbox").uncheck({ force: true });

  await nav("Akıllı temizlik");
  await shot("11-temizlik-bos");
  await page.getByRole("button", { name: "Taramayı başlat" }).click();
  await page.getByRole("button", { name: "Yeniden tara" }).waitFor({ timeout: 180_000 });
  if (await page.getByRole("checkbox", { name: /Kutusu’nu boşalt/ }).isChecked()) throw new Error("Kutu varsayılan seçildi");
  await shot("12-temizlik-sonuc");
  await page.setViewportSize({ width: 1000, height: 660 });
  await shot("12-temizlik-kucuk");
  await page.setViewportSize(original);
  await page.getByRole("button", { name: "Ayrıntıları göster" }).first().click();
  await shot("13-temizlik-ayrinti");
  await nav("Sürücüler");
  await page.getByText("Son taramada bulunan alan").waitFor();
  await shot("01-ozet");
  await page.setViewportSize({ width: 1000, height: 660 });
  await shot("01-ozet-kucuk");
  await page.setViewportSize(original);
  await page.getByRole("button", { name: /Oyunlar/ }).first().click();
  await page.getByRole("region", { name: "Alan dağılımı" }).getByRole("button", { name: /Oyun A/ }).waitFor();
  await page.keyboard.press("Control+k");
  await input.fill("silme gecmisi");
  await page.getByRole("option", { name: "Silme geçmişi" }).waitFor();
  await page.keyboard.press("Escape");
  await input.waitFor({ state: "hidden" });

  await nav("Yinelenen dosyalar");
  await shot("14-yinelenen-bos");
  await page.evaluate(
    (p) => window.__TAURI_INTERNALS__.invoke("dup_start", { roots: [p], minSize: 1048576, skipSystem: true }),
    testRoot,
  );
  await page.getByText(/grup · fazladan/).waitFor();
  await shot("15-yinelenen-sonuc");

  await nav("Silme geçmişi");
  await page.locator("main section").or(page.getByText("Henüz bir şey silinmedi")).first().waitFor();
  await shot("16-gecmis");
  await nav("Ayarlar");
  await shot("17-ayarlar");
}

if (errors.length) process.exitCode = 1;
console.log(errors.length ? `KONSOL HATALARI:\n${errors.join("\n")}` : "Konsol hatası yok.");
await browser.close().catch(() => {});
