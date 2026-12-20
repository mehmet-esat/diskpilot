// Klasör tanıma ve güvenlik renkleri: görsel inceleme görüntüleri (açık ve koyu tema).
// Kullanıcı klasörü yalnızca SALT OKUNUR taranır; hiçbir şey silinmez. Silme penceresi yalnızca
// %TEMP%\DiskPilot-test-e2e test ağacında açılır ve "Vazgeç" ile kapatılır.
// Ön koşul: uygulama CDP 9222 ile açık. Kullanım: node scripts/shots-known.mjs [light|dark|both]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const which = process.argv[2] ?? "both";
const themes = which === "both" ? ["light", "dark"] : [which];
const profile = process.env.USERPROFILE;
const testRoot = join(process.env.TEMP, "DiskPilot-test-e2e");

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = browser.contexts()[0].pages().find((p) => p.url().includes("localhost:1420"));
page.setDefaultTimeout(300_000);
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

const settle = () => page.waitForTimeout(700);
const scan = async (p) => {
  await page.evaluate(async (x) => (await import("/src/lib/scanController.ts")).beginScan(x), p);
  await page.getByText(/sürdü/).waitFor();
  await page.getByRole("radio", { name: "Ayrıntılar", exact: true }).click();
};
const openRow = (name) => page.locator("[role=row]", { has: page.getByText(name, { exact: true }) }).first().dblclick();
const canvasOf = (label) => page.getByRole("img", { name: label });

/** Grafikte ipucu `text` içeren noktayı bulur. */
async function findInChart(label, text) {
  const box = await canvasOf(label).boundingBox();
  const tip = page.locator(".glass-float", { hasText: text });
  for (let y = box.y + 14; y < box.y + box.height; y += 18) {
    for (let x = box.x + 10; x < box.x + box.width; x += 18) {
      await page.mouse.move(x, y);
      if (await tip.isVisible().catch(() => false)) return { x, y };
    }
  }
  return null;
}

for (const theme of themes) {
  const dir = join("docs", "screenshots", "known", theme);
  mkdirSync(dir, { recursive: true });
  const shot = async (name) => {
    await settle();
    await page.screenshot({ path: join(dir, `${name}.png`) });
    console.log(`  ${theme}/${name}.png`);
  };

  await page.evaluate((t) => {
    localStorage.setItem("diskpilot.settings.v1", JSON.stringify({ theme: t, deleteMode: "permanent" }));
    localStorage.setItem("dp.vizColor", "folder");
  }, theme);
  await page.reload();
  await page.getByRole("heading", { name: "Sürücüler" }).waitFor();
  await page.getByRole("button", { name: "Depolama gezgini", exact: true }).first().click();

  await scan(profile);
  await shot("k01-profil-klasore-gore");
  await page.getByRole("radio", { name: "Güvenliğe göre" }).click();
  await shot("k02-profil-guvenlige-gore");

  await openRow("AppData");
  await openRow("Local");
  await page.mouse.move(5, 5);
  await shot("k03-local-guvenlige-gore");
  const shader = await findInChart("Klasör boyutlarının kutu haritası", "Shader");
  if (shader) await shot("k04-ipucu-shader");
  else console.log("  (shader kutusu bulunamadı)");

  // Grafikte sağ tık (yalnızca menü; Esc ile kapatılır)
  if (shader) {
    await page.mouse.click(shader.x, shader.y, { button: "right" });
    await page.getByRole("menu").waitFor();
    await shot("k05-grafik-sag-tik");
    await page.keyboard.press("Escape");
  }

  await page.getByRole("radio", { name: "Halka" }).click();
  await page.mouse.move(5, 5);
  await shot("k06-local-halka-guvenlik");
  await page.getByRole("radio", { name: "Kutu haritası" }).click();
  await page.getByRole("radio", { name: "Klasöre göre" }).click();
  await shot("k07-local-klasore-gore");

  // Silme uyarısı: yalnızca test ağacında; Vazgeç ile kapatılır
  await scan(testRoot);
  await openRow("Projeler");
  await openRow("site");
  await page.locator("[role=row]", { hasText: "node_modules" }).first().getByRole("checkbox").check({ force: true });
  await page.getByRole("button", { name: "Sil…" }).click();
  await page.getByText("Silinecekleri gözden geçirin").waitFor();
  await shot("k08-silme-uyarisi");
  await page.getByRole("dialog").getByRole("button", { name: "Vazgeç" }).click();
  await page.waitForTimeout(600);
}

console.log(errors.length ? `Konsol hataları:\n${errors.join("\n")}` : "Konsol hatası yok.");
await browser.close().catch(() => {});
