import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowEnterLeft20Regular, Broom20Regular, DataTreemap20Regular, DocumentCopy20Regular,
  Folder20Regular, FolderOpen20Regular, History20Regular, Home20Regular, List20Regular,
  Search20Regular, Settings20Regular, WeatherMoon20Regular, WeatherSunny20Regular,
} from "@fluentui/react-icons";
import { commandQuery } from "../lib/commandSearch";
import { formatBytes } from "../lib/format";
import { pickFolder } from "../lib/scanController";
import { useRootFolders } from "../lib/useRootFolders";
import { useApp } from "../store";
import { Dialog } from "./Dialog";
import { useKnownCatalog } from "./known";
import { cx } from "./ui";
import { useIsDark } from "./viz/palette";

interface Command {
  title: string;
  keywords?: string;
  icon: ReactNode;
  run: () => void;
  size?: number;
  path?: string;
}

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const dark = useIsDark();
  const setPage = useApp((s) => s.setPage);
  const show = useApp((s) => s.showExplorer);
  const focus = useApp((s) => s.focus);
  const phase = useApp((s) => s.scan.phase);
  const hasScan = useApp((s) => !!s.scan.summary);
  const folders = useRootFolders();
  const catalog = useKnownCatalog();
  const matches = commandQuery(query);
  const actions: Command[] = [
    { title: "Sürücüler", keywords: "disk ana ekran", icon: <Home20Regular />, run: () => setPage("home") },
    { title: "Akış görünümü", keywords: "depolama gezgini", icon: <DataTreemap20Regular />, run: () => show(focus, "flow") },
    { title: "Ayrıntılar", keywords: "klasör ağacı tablo harita halka türler", icon: <List20Regular />, run: () => show(focus, "details") },
    { title: "Akıllı temizlik", keywords: "önbellek geçici dosya günlük", icon: <Broom20Regular />, run: () => setPage("cleanup") },
    { title: "Yinelenen dosyalar", keywords: "kopyalar", icon: <DocumentCopy20Regular />, run: () => setPage("duplicates") },
    { title: "Silme geçmişi", icon: <History20Regular />, run: () => setPage("history") },
    { title: "Ayarlar", icon: <Settings20Regular />, run: () => setPage("settings") },
    {
      title: dark ? "Açık temaya geç" : "Koyu temaya geç",
      icon: dark ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />,
      run: () => useApp.getState().setTheme(dark ? "light" : "dark"),
    },
  ];
  if (phase === "idle") actions.splice(1, 2);
  if (!["running", "paused", "cancelling"].includes(phase)) {
    actions.splice(1, 0, { title: "Klasör tara", icon: <FolderOpen20Regular />, run: pickFolder });
  }
  const dirs: Command[] = (folders?.dirs ?? []).map((dir) => ({
    title: dir.name, path: dir.path, size: dir.size, icon: <Folder20Regular />,
    keywords: dir.known ? catalog.get(dir.known.id)?.title : undefined,
    run: () => show(dir.id, "flow"),
  }));
  const commands = [...actions, ...dirs].filter((c) => matches(c.title + " " + (c.keywords ?? ""), c.size));
  const active = Math.min(index, commands.length - 1);
  useEffect(() => {
    document.getElementById("command-" + active)?.scrollIntoView({ block: "nearest" });
  }, [active, query]);

  function choose(command: Command) {
    onClose();
    command.run();
  }

  return (
    <Dialog open onClose={onClose} initialFocus={input} width={620} title="Komutlar"
      footer={<span className="mr-auto text-[13px] text-ink-2">↑ ↓ gezin　 Enter aç　 Esc kapat</span>}>
      <div className="mt-2 flex items-center gap-3 rounded-xl border border-line-strong bg-pane px-4 focus-within:border-accent">
        <Search20Regular className="text-accent" />
        <input
          ref={input}
          className="h-12 min-w-0 flex-1 text-base focus-visible:outline-none"
          role="combobox"
          aria-label="Komut veya klasör ara"
          aria-controls="commands"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-activedescendant={active >= 0 ? "command-" + active : undefined}
          placeholder={hasScan ? "Komut veya üst klasör ara · ör. 1 GB" : "Bir komut ara"}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !commands.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((active + (e.key === "ArrowDown" ? 1 : -1) + commands.length) % commands.length);
            } else if (e.key === "Enter" && !e.repeat) {
              e.preventDefault();
              choose(commands[active]);
            }
          }}
        />
      </div>
      <div id="commands" role="listbox" aria-label="Arama sonuçları" className="mt-3 max-h-[45vh] overflow-auto">
        {commands.map((command, i) => (
          <div key={command.path ?? command.title} role="presentation">
            {command.path && !commands[i - 1]?.path && (
              <p className="px-3 pt-4 pb-1.5 text-xs font-medium text-ink-2">Son taramadaki en büyük üst klasörler · en fazla 48</p>
            )}
            <button
              id={"command-" + i}
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              title={command.path}
              className={cx("flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left", i === active ? "bg-accent-soft text-accent-strong" : "hover:bg-hover")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(command)}
            >
              {command.icon}
              <span className="min-w-0 flex-1 truncate font-medium">{command.title}</span>
              {command.size != null && <span className="num text-[13px]">{formatBytes(command.size)}</span>}
              {i === active && <ArrowEnterLeft20Regular />}
            </button>
          </div>
        ))}
      </div>
      {folders?.error && <p role="alert" className="mt-3 text-warn">Klasörler okunamadı. {folders.error}</p>}
      {!commands.length && <p role="status" className="py-5 text-center text-ink-2">{hasScan && !folders ? "Klasörler yükleniyor…" : "Eşleşme bulunamadı."}</p>}
    </Dialog>
  );
}
