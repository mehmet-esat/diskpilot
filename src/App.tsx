import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CommandPalette } from "./components/CommandPalette";
import { TitleBar } from "./components/TitleBar";
import { Dock } from "./components/Dock";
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
  const [commands, setCommands] = useState(false);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      if (e.repeat || e.isComposing || document.querySelector('[role="dialog"],[role="menu"]')) return;
      setCommands(true);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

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
      <TitleBar onCommands={() => setCommands(true)} />
      <div className="mx-auto flex min-h-0 w-full max-w-[1680px] flex-1 flex-col">
        <main className="relative min-h-0 flex-1 overflow-hidden">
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
        <Dock />
      </div>
      {commands && <CommandPalette onClose={() => setCommands(false)} />}
      <DeleteFlowHost />
      <Toasts />
    </div>
  );
}
