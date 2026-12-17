// Tek komutla uçtan uca testler: `npm run e2e` (ekran görüntüleri için `npm run e2e -- --shots`).
// 1. %TEMP%\DiskPilot-test-e2e test ağacını yeniden kurar (yalnızca yapay dosyalar).
// 2. Uygulama uzaktan hata ayıklama açık (CDP 9222) çalışmıyorsa geliştirme sürümünü kendisi başlatır.
// 3. Sağ tık menüsü (Gezgin'de aç/göster dahil) ve iki onaylı kalıcı silme testlerini çalıştırır.
// 4. Kendi başlattığı uygulamayı kapatır. Herhangi bir kontrol kalırsa çıkış kodu 1'dir.
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const withShots = process.argv.includes("--shots");

async function cdpUp() {
  try {
    const r = await fetch("http://127.0.0.1:9222/json/version", { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

function run(cmd, args) {
  console.log(`\n▶ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", shell: false });
  return r.status ?? 1;
}

let app = null;
let failed = 0;
try {
  failed += run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/make-test-tree.ps1"]) ? 1 : 0;

  if (!(await cdpUp())) {
    console.log("\nUygulama geliştirme kipinde başlatılıyor (ilk derleme birkaç dakika sürebilir)…");
    app = spawn("npm", ["run", "tauri", "dev"], {
      cwd: root,
      shell: true,
      stdio: "ignore",
      env: {
        ...process.env,
        CARGO_TARGET_DIR: join(root, ".target-review"),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9222",
        WEBVIEW2_USER_DATA_FOLDER: join(process.env.TEMP, "DiskPilot-e2e-webview"),
      },
    });
    const until = Date.now() + 10 * 60_000;
    while (!(await cdpUp())) {
      if (Date.now() > until) throw new Error("Uygulama 10 dakikada açılmadı.");
      await new Promise((r) => setTimeout(r, 2000));
    }
    await new Promise((r) => setTimeout(r, 4000));
  }

  failed += run("node", ["scripts/e2e-context-menu.mjs"]) ? 1 : 0;
  failed += run("node", ["scripts/e2e-delete.mjs"]) ? 1 : 0;
  if (withShots) {
    failed += run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/make-test-tree.ps1"]) ? 1 : 0;
    failed += run("node", ["scripts/shots.mjs", "both"]) ? 1 : 0;
  }
} catch (e) {
  console.error(String(e));
  failed += 1;
} finally {
  if (app) {
    // Yalnızca bu betiğin başlattığı süreç ağacı kapatılır
    spawnSync("taskkill", ["/T", "/F", "/PID", String(app.pid)], { stdio: "ignore" });
  }
}
console.log(failed ? `\n${failed} test paketi başarısız.` : "\nTüm uçtan uca testler geçti.");
process.exit(failed ? 1 : 0);
