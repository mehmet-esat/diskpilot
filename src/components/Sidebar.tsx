import type { ReactNode } from "react";
import { motion } from "motion/react";
import {
  Broom24Filled,
  Broom24Regular,
  DataTreemap24Filled,
  DataTreemap24Regular,
  DocumentCopy24Filled,
  DocumentCopy24Regular,
  History24Filled,
  History24Regular,
  Home24Filled,
  Home24Regular,
  Settings24Filled,
  Settings24Regular,
} from "@fluentui/react-icons";
import { useApp, type Page } from "../store";
import { cx, Spinner } from "./ui";

const items: { page: Page; label: string; icon: ReactNode; active: ReactNode }[] = [
  { page: "home", label: "Sürücüler", icon: <Home24Regular />, active: <Home24Filled /> },
  { page: "explorer", label: "Depolama gezgini", icon: <DataTreemap24Regular />, active: <DataTreemap24Filled /> },
  { page: "cleanup", label: "Akıllı temizlik", icon: <Broom24Regular />, active: <Broom24Filled /> },
  { page: "duplicates", label: "Yinelenen dosyalar", icon: <DocumentCopy24Regular />, active: <DocumentCopy24Filled /> },
  { page: "history", label: "Silme geçmişi", icon: <History24Regular />, active: <History24Filled /> },
];

export function Sidebar() {
  const page = useApp((s) => s.page);
  const setPage = useApp((s) => s.setPage);
  const scanPhase = useApp((s) => s.scan.phase);

  const link = (it: (typeof items)[number] | { page: Page; label: string; icon: ReactNode; active: ReactNode }) => {
    const on = page === it.page;
    return (
      <button
        key={it.page}
        onClick={() => setPage(it.page)}
        aria-current={on ? "page" : undefined}
        className={cx(
          "relative flex h-9 w-full items-center gap-3 rounded-md px-3 text-left text-sm transition-colors",
          on ? "bg-hover font-semibold text-ink" : "text-ink-2 hover:bg-hover hover:text-ink",
        )}
      >
        {on && (
          <motion.span
            layoutId="dp-nav-pill"
            className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-accent"
            transition={{ type: "spring", stiffness: 520, damping: 38 }}
          />
        )}
        <span className={cx("text-[20px] leading-none", on && "text-accent")}>{on ? it.active : it.icon}</span>
        <span className="flex-1 truncate">{it.label}</span>
        {it.page === "explorer" && (scanPhase === "running" || scanPhase === "paused") && (
          <span className="text-accent" title={scanPhase === "paused" ? "Tarama duraklatıldı" : "Tarama sürüyor"}>
            {scanPhase === "paused" ? <span className="block h-2 w-2 rounded-full bg-warn" /> : <Spinner size={14} />}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav aria-label="Ana gezinme" className="flex w-[232px] shrink-0 flex-col gap-0.5 px-2 pt-1 pb-3">
      {items.map(link)}
      <div className="flex-1" />
      {link({ page: "settings", label: "Ayarlar", icon: <Settings24Regular />, active: <Settings24Filled /> })}
    </nav>
  );
}
