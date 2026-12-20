// Gezgin sağ tık menüsü testi — test ağacında (%TEMP%\DiskPilot-test-e2e). Silme adımında
// yalnızca 1. onay penceresinin açıldığı doğrulanır, sonra vazgeçilir: hiçbir şey silinmez.
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync } from "node:fs";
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
const flow = page.getByRole("region", { name: "Alan dağılımı" });
const games = flow.getByRole("button", { name: /Oyunlar/ });
await games.waitFor();
check("tarama Akış ile açıldı", await page.getByRole("radio", { name: "Akış" }).isChecked());
await games.click({ button: "right" });
check("Akış klasöründe sağ tık menüsü açıldı", await page.getByRole("menuitem", { name: "Yolu kopyala" }).isVisible());
await page.keyboard.press("Escape");
await games.click();
await flow.getByRole("button", { name: /Oyun A/ }).waitFor();
check("Akış alt klasörleri gösterdi", await flow.getByRole("button", { name: /Oyun B/ }).isVisible());
await page.getByRole("navigation", { name: "Konum" }).getByRole("button").first().click();
const rest = flow.getByRole("button", { name: /Diğer klasörler/ });
await rest.click({ button: "right" });
check("toplu Akış satırında silme menüsü yok", (await page.getByRole("menu").count()) === 0);
await rest.click();
check("Diğer klasörler aynı konumda ayrıntılara geçti", await page.getByRole("radio", { name: "Ayrıntılar" }).isChecked());

// Ayrıntılardaki seçim, Akış'ta tek klasörle başlatılan işlemi genişletmemeli.
const selectedFolders = ["Oyunlar", "Videolar"];
for (const name of selectedFolders) {
  await page.locator("[role=row]", { hasText: name }).first().getByRole("checkbox").check({ force: true });
}
await page.getByRole("radio", { name: "Akış" }).click();
await games.click({ button: "right" });
await page.getByRole("menuitem", { name: "Sil…" }).click();
const dialog = page.getByRole("dialog");
await dialog.waitFor();
check("Akış yalnızca sağ tıklanan klasörü onaya gönderdi",
  await dialog.getByText(join(testRoot, "Oyunlar"), { exact: true }).isVisible() &&
  (await dialog.getByText(/Videolar/).count()) === 0);
await dialog.getByRole("button", { name: "Vazgeç" }).click();
await page.getByRole("radio", { name: /Ayrıntılar/ }).click();
await page.getByRole("button", { name: "Seçimi temizle" }).click();

const row = page.locator("[role=row]", { hasText: "Oyunlar" }).first();
await row.click({ button: "right" });
const menu = page.getByRole("menu");
await menu.waitFor();
await page.screenshot({ path: "docs/screenshots/e2e/sag-tik-menu.png" });
const geo = await page.evaluate(() => {
  const r = document.querySelector("[role=menu]").getBoundingClientRect();
  return { w: r.width, bottom: r.bottom, scroll: document.querySelector("main").scrollTop, h: innerHeight };
});
check(`menü tıklanan yerde açılır, sayfa kaymaz (genişlik ${Math.round(geo.w)}, kaydırma ${geo.scroll})`, geo.w < 400 && geo.scroll === 0 && geo.bottom <= geo.h);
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

// Kutu haritasında sağ tık: aynı menü, Sil… iki onaylı akışı başlatır (vazgeçilir, hiçbir şey silinmez)
const canvas = page.getByRole("img", { name: "Klasör boyutlarının kutu haritası" });
await canvas.waitFor();
const box = await canvas.boundingBox();
const tip = page.getByText("Açmak için tıklayın · sağ tık: menü");
let spot = null;
for (let y = box.y + 30; y < box.y + box.height && !spot; y += 40) {
  for (let x = box.x + 20; x < box.x + box.width; x += 40) {
    await page.mouse.move(x, y);
    if (await tip.isVisible().catch(() => false)) {
      spot = { x, y };
      break;
    }
  }
}
check("kutu haritasında bir klasör bulundu", !!spot);
if (spot) {
  const t = await page.locator(".glass-float", { hasText: "sağ tık: menü" }).boundingBox();
  check("ipucu grafiğin üzerinde, farenin yanında", !!t && t.y >= box.y && t.y < box.y + box.height && Math.abs(t.x - spot.x) < 320);
}
if (spot) {
  await page.mouse.click(spot.x, spot.y, { button: "right" });
  await menu.waitFor();
  const vizLabels = await menu.getByRole("menuitem").allInnerTexts();
  console.log("Grafik menüsü:", vizLabels.join(" | "));
  check('grafik menüsünde "Sil…" var', vizLabels.includes("Sil…"));
  check('grafik menüsünde "Bu klasörün içine gir" var', vizLabels.includes("Bu klasörün içine gir"));
  await page.screenshot({ path: "docs/screenshots/e2e/grafik-sag-tik.png" });
  await menu.getByRole("menuitem", { name: "Sil…" }).click();
  await page.getByText("Silinecekleri gözden geçirin").waitFor();
  check("grafikten Sil… iki onaylı akışı başlattı", await page.getByRole("dialog").isVisible());
  await page.getByRole("dialog").getByRole("button", { name: "Vazgeç" }).click();
  check("vazgeçildi, Oyunlar yerinde", existsSync(join(testRoot, "Oyunlar")));
}

// Güvenlik renk modu: lejant düzeyleri gösterir (test ağacı %TEMP% içinde: geçici dosyalar → yeşil)
await page.getByRole("radio", { name: "Güvenliğe göre" }).click();
const legend = page.getByRole("list", { name: "Renklerin anlamı" });
const legendText = await legend.innerText();
check("lejantta dört düzey var", ["Güvenle silinir", "Bedeli var, düşün", "Silme", "Tanınmıyor"].every((t) => legendText.includes(t)));
await page.screenshot({ path: "docs/screenshots/e2e/guvenlik-modu.png" });
await page.getByRole("radio", { name: "Klasöre göre" }).click();

await browser.close().catch(() => {});
