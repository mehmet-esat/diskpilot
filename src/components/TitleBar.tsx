import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Search20Regular, Settings20Regular, WeatherMoon20Regular, WeatherSunny20Regular, Dismiss16Regular, Maximize16Regular, SquareMultiple16Regular, Subtract16Regular } from "@fluentui/react-icons";
import { IconButton } from "./ui";
import { useIsDark } from "./viz/palette";
import { Logo } from "./Logo";
import { useApp } from "../store";

/** Özel başlık çubuğu (pencere çerçevesi kapalı). Sürükleme bölgesi Tauri tarafından işlenir. */
export function TitleBar({ onCommands }: { onCommands: () => void }) {
  const [maximized, setMaximized] = useState(false);
  const dark = useIsDark();
  const setTheme = useApp((s) => s.setTheme);
  const setPage = useApp((s) => s.setPage);
  const settings = useApp((s) => s.page === "settings");
  const isAdmin = useApp((s) => s.system?.isAdmin);

  useEffect(() => {
    const w = getCurrentWindow();
    let un: (() => void) | undefined;
    w.isMaximized().then(setMaximized).catch(() => {});
    w.onResized(() => {
      w.isMaximized().then(setMaximized).catch(() => {});
    })
      .then((f) => (un = f))
      .catch(() => {});
    return () => un?.();
  }, []);

  const w = () => getCurrentWindow();
  const btn =
    "inline-flex h-full w-[46px] items-center justify-center text-ink-2 transition-colors hover:bg-hover hover:text-ink active:bg-press";


  return (
    <header data-tauri-drag-region className="flex h-[clamp(48px,7.5vh,66px)] shrink-0 items-center select-none" onDoubleClick={() => w().toggleMaximize()}>
      <div data-tauri-drag-region className="flex items-center gap-2.5 pl-8">
        <Logo size={30} />
        <span data-tauri-drag-region className="font-display text-xl font-bold tracking-[-0.05em] text-ink">
          DiskPilot
        </span>
        {isAdmin && (
          <span data-tauri-drag-region className="rounded-full bg-warn-soft px-2 text-[11px] font-medium text-warn">
            Yönetici
          </span>
        )}
      </div>
      <div data-tauri-drag-region className="h-full flex-1" />
      <div className="mr-2 flex items-center gap-1 border-r border-line pr-3" onDoubleClick={(e) => e.stopPropagation()}>
        <button
          className="mr-3 flex h-8 items-center gap-2 rounded-full border border-line bg-raised px-3 text-[13px] text-ink-2 hover:bg-hover"
          onClick={onCommands}
          aria-keyshortcuts="Control+k"
        >
          <Search20Regular /> Komutlar
          <kbd className="rounded-md border border-line bg-hover px-1.5 font-sans text-[11px]">Ctrl K</kbd>
        </button>
        <IconButton label={dark ? "Açık temaya geç" : "Koyu temaya geç"} onClick={() => setTheme(dark ? "light" : "dark")}>
          {dark ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />}
        </IconButton>
        <IconButton label="Ayarlar" aria-current={settings ? "page" : undefined} className={settings ? "bg-accent-soft" : ""} onClick={() => setPage("settings")}>
          <Settings20Regular />
        </IconButton>
      </div>
      <div className="flex h-full" onDoubleClick={(e) => e.stopPropagation()}>
        <button className={btn} aria-label="Simge durumuna küçült" title="Simge durumuna küçült" onClick={() => w().minimize()}>
          <Subtract16Regular />
        </button>
        <button
          className={btn}
          aria-label={maximized ? "Önceki boyutuna getir" : "Ekranı kapla"}
          title={maximized ? "Önceki boyutuna getir" : "Ekranı kapla"}
          onClick={() => w().toggleMaximize()}
        >
          {maximized ? <SquareMultiple16Regular /> : <Maximize16Regular />}
        </button>
        <button
          className="inline-flex h-full w-[46px] items-center justify-center text-ink-2 transition-colors hover:bg-[#c42b1c] hover:text-white active:bg-[#b0271a]"
          aria-label="Kapat"
          title="Kapat"
          onClick={() => w().close()}
        >
          <Dismiss16Regular />
        </button>
      </div>
    </header>
  );
}
