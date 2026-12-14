import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Dismiss16Regular, Maximize16Regular, SquareMultiple16Regular, Subtract16Regular } from "@fluentui/react-icons";
import { Logo } from "./Logo";
import { useApp } from "../store";

/** Özel başlık çubuğu (pencere çerçevesi kapalı). Sürükleme bölgesi Tauri tarafından işlenir. */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);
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
    <header data-tauri-drag-region className="flex h-10 shrink-0 items-center select-none" onDoubleClick={() => w().toggleMaximize()}>
      <div data-tauri-drag-region className="flex items-center gap-2.5 pl-[18px]">
        <Logo size={18} />
        <span data-tauri-drag-region className="text-[13px] font-semibold tracking-[0.01em] text-ink">
          DiskPilot
        </span>
        {isAdmin && (
          <span data-tauri-drag-region className="rounded-full bg-warn-soft px-2 text-[11px] font-medium text-warn">
            Yönetici
          </span>
        )}
      </div>
      <div data-tauri-drag-region className="h-full flex-1" />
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
