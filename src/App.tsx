import { useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { Toasts } from "./components/Toasts";
import { DeleteFlowHost } from "./features/DeleteFlow";
import { api } from "./lib/api";
import { installScanListeners } from "./lib/scanController";
import { Home } from "./pages/Home";
import { Explorer } from "./pages/explorer/Explorer";
import { Cleanup } from "./pages/Cleanup";
import { Duplicates } from "./pages/Duplicates";
import { History } from "./pages/History";
import { Settings } from "./pages/Settings";
import { Showcase } from "./pages/Showcase";
import { useApp } from "./store";

// Bileşen vitrini yalnızca geliştirme sunucusunda ?showcase ile açılır (üretimde import.meta.env.DEV false).
const showcase = import.meta.env.DEV && new URLSearchParams(window.location.search).has("showcase");

function useThemeSync() {
  const theme = useApp((s) => s.theme);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      document.documentElement.classList.toggle("dark", dark);
      // Mica'nın rengi de temaya uysun
      getCurrentWindow()
        .setTheme(theme === "system" ? null : theme)
        .catch(() => {});
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
}

export default function App() {
  const page = useApp((s) => s.page);
  const setSystem = useApp((s) => s.setSystem);
  useThemeSync();

  useEffect(() => {
    if (showcase) useApp.getState().setPage("settings");
  }, []);

  useEffect(() => {
    installScanListeners();
    api
      .systemInfo()
      .then((s) => {
        setSystem(s);
        document.documentElement.classList.toggle("mica", s.mica);
      })
      .catch(() => {})
      .finally(() => {
        // İlk çizimden sonra pencereyi göster (beyaz yanıp sönme olmasın)
        // Bazı başlatma yollarında Windows pencereyi simge durumunda açabiliyor; ilk açılışta
        // görünür ve önde olduğundan emin olunur.
        requestAnimationFrame(async () => {
          const w = getCurrentWindow();
          await w.show().catch(() => {});
          if (await w.isMinimized().catch(() => false)) await w.unminimize().catch(() => {});
          await w.setFocus().catch(() => {});
        });
      });
  }, [setSystem]);

  // Tarama bittiğinde veya silme sonrası sistem bilgisini (Geri Dönüşüm Kutusu) tazele
  const revision = useApp((s) => s.scan.revision);
  useEffect(() => {
    if (revision > 0) api.systemInfo().then(setSystem).catch(() => {});
  }, [revision, setSystem]);

  return (
    <div className="flex h-full flex-col text-ink">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="relative min-w-0 flex-1 overflow-hidden rounded-tl-xl border-t border-l border-line bg-pane">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={page}
              className="h-full"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            >
              {page === "home" && <Home />}
              {page === "explorer" && <Explorer />}
              {page === "cleanup" && <Cleanup />}
              {page === "duplicates" && <Duplicates />}
              {page === "history" && <History />}
              {page === "settings" && (showcase ? <Showcase /> : <Settings />)}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <DeleteFlowHost />
      <Toasts />
    </div>
  );
}
