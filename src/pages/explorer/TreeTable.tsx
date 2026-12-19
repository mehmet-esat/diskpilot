import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDown12Regular,
  ArrowUp12Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Cloud16Regular,
  Document20Regular,
  Folder20Filled,
  Link16Regular,
  LockClosed16Regular,
} from "@fluentui/react-icons";
import { Checkbox, cx, SizeBar, Spinner } from "../../components/ui";
import { KnownBadge } from "../../components/known";
import { api, type SortKey } from "../../lib/api";
import { formatBytes, formatCount, formatDate, formatPercent } from "../../lib/format";
import { NodeFlags, type Row } from "../../lib/types";

export interface FlatRow {
  key: string;
  depth: number;
  row?: Row;
  loadingFor?: number;
}

const ROW_H = 34;

function rowKey(r: Row) {
  return r.kind === "dir" ? `d:${r.id}` : `f:${r.id}:${r.name}`;
}

/**
 * Hiyerarşik klasör tablosu. Yalnızca açılan klasörlerin çocukları okunur;
 * çok büyük listelerde bile sanal kaydırma ile akıcı kalır.
 */
export function TreeTable({
  focus,
  revision,
  live,
  showFiles,
  selected,
  onSelectionChange,
  onOpen,
  onDeleteKey,
  onRowMenu,
}: {
  focus: number;
  revision: number;
  live: boolean;
  showFiles: boolean;
  selected: Map<string, Row>;
  onSelectionChange: (m: Map<string, Row>) => void;
  onOpen: (id: number) => void;
  onDeleteKey: () => void;
  /** Satıra sağ tıklanınca (ya da klavyede menü tuşu / Shift+F10) */
  onRowMenu: (r: Row, x: number, y: number) => void;
}) {
  const [sort, setSort] = useState<SortKey>("size");
  const [desc, setDesc] = useState(true);
  const [cache, setCache] = useState<Map<number, Row[]>>(new Map());
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [active, setActive] = useState(0);
  const [tick, setTick] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const reqRef = useRef(0);

  // Odak değişince açılanlar sıfırlanır
  useEffect(() => {
    setExpanded(new Set());
    setActive(0);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [focus]);

  // Tarama sürerken canlı anlık görüntüyü düzenli aralıkla yeniden oku
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => setTick((x) => x + 1), 900);
    return () => window.clearInterval(t);
  }, [live]);

  useEffect(() => {
    const ids = [focus, ...expanded];
    const req = ++reqRef.current;
    Promise.all(ids.map((id) => api.getChildren(id, sort, desc, showFiles).catch(() => [] as Row[]))).then((res) => {
      if (req !== reqRef.current) return;
      setCache(new Map(ids.map((id, i) => [id, res[i]])));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, sort, desc, showFiles, revision, tick]);

  const toggle = useCallback(
    (id: number, open?: boolean) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        const want = open ?? !next.has(id);
        if (want) {
          next.add(id);
          if (!cache.has(id)) {
            api.getChildren(id, sort, desc, showFiles).then((rows) => setCache((m) => new Map(m).set(id, rows)));
          }
        } else next.delete(id);
        return next;
      });
    },
    [cache, sort, desc, showFiles],
  );

  const flat = useMemo(() => {
    const out: FlatRow[] = [];
    const walk = (id: number, depth: number) => {
      for (const r of cache.get(id) ?? []) {
        out.push({ key: rowKey(r), depth, row: r });
        if (r.kind === "dir" && expanded.has(r.id)) {
          if (cache.has(r.id)) walk(r.id, depth + 1);
          else out.push({ key: `l:${r.id}`, depth: depth + 1, loadingFor: r.id });
        }
      }
    };
    walk(focus, 0);
    return out;
  }, [cache, expanded, focus]);

  const virt = useVirtualizer({
    count: flat.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_H,
    overscan: 14,
  });

  function setSortKey(k: SortKey) {
    if (k === sort) setDesc(!desc);
    else {
      setSort(k);
      setDesc(k !== "name");
    }
  }

  function toggleSelect(r: Row, on: boolean) {
    const m = new Map(selected);
    if (on) m.set(r.path, r);
    else m.delete(r.path);
    onSelectionChange(m);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (flat.length === 0) return;
    const cur = flat[active]?.row;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((a) => {
          const n = Math.min(flat.length - 1, a + 1);
          virt.scrollToIndex(n);
          return n;
        });
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((a) => {
          const n = Math.max(0, a - 1);
          virt.scrollToIndex(n);
          return n;
        });
        break;
      case "ArrowRight":
        if (cur?.kind === "dir" && cur.hasChildren) toggle(cur.id, true);
        break;
      case "ArrowLeft":
        if (cur?.kind === "dir" && expanded.has(cur.id)) toggle(cur.id, false);
        break;
      case "Enter":
        if (cur?.kind === "dir") onOpen(cur.id);
        break;
      case " ":
        e.preventDefault();
        if (cur) toggleSelect(cur, !selected.has(cur.path));
        break;
      case "Delete":
        onDeleteKey();
        break;
      case "ContextMenu":
      case "F10":
        if (e.key === "F10" && !e.shiftKey) break;
        e.preventDefault();
        if (cur) {
          const el = scrollRef.current?.querySelector<HTMLElement>(`[aria-rowindex="${active + 1}"]`);
          const r = el?.getBoundingClientRect();
          onRowMenu(cur, r ? r.left + 60 : 200, r ? r.bottom : 200);
        }
        break;
    }
  }

  const visibleRows = flat.filter((f) => f.row && f.depth === 0).map((f) => f.row!);
  const allTopSelected = visibleRows.length > 0 && visibleRows.every((r) => selected.has(r.path));
  const someTopSelected = visibleRows.some((r) => selected.has(r.path));

  const head = (k: SortKey, label: string, align: "left" | "right" = "left") => (
    <button
      onClick={() => setSortKey(k)}
      className={cx("flex h-full items-center gap-1 text-[12px] font-semibold text-ink-2 hover:text-ink", align === "right" && "justify-end")}
      aria-sort={sort === k ? (desc ? "descending" : "ascending") : "none"}
    >
      {label}
      {sort === k && (desc ? <ArrowDown12Regular /> : <ArrowUp12Regular />)}
    </button>
  );

  const loaded = cache.has(focus);

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <div className="grid h-9 shrink-0 grid-cols-[36px_minmax(0,1fr)_84px_56px] @min-[540px]:grid-cols-[36px_minmax(0,1fr)_100px_84px_60px] @min-[720px]:grid-cols-[36px_minmax(0,1fr)_116px_88px_64px_100px] items-center border-b border-line pr-3">
        <div className="flex justify-center">
          <Checkbox
            checked={allTopSelected}
            indeterminate={!allTopSelected && someTopSelected}
            onChange={(on) => {
              const m = new Map(selected);
              for (const r of visibleRows) on ? m.set(r.path, r) : m.delete(r.path);
              onSelectionChange(m);
            }}
            title="Bu düzeydekilerin tümünü seç"
          />
        </div>
        {head("name", "Ad")}
        <span className="hidden pl-1 text-[12px] font-semibold text-ink-2 @min-[540px]:block">Pay</span>
        <div className="pr-1">{head("size", "Boyut", "right")}</div>
        <div className="pr-1">{head("files", "Dosya", "right")}</div>
        <div className="hidden pr-1 @min-[720px]:block">{head("mtime", "Değiştirme", "right")}</div>
      </div>

      <div
        ref={scrollRef}
        tabIndex={0}
        role="grid"
        aria-label="Klasörler ve dosyalar"
        aria-rowcount={flat.length}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 overflow-auto outline-none focus-visible:outline-none"
      >
        {!loaded ? (
          <div className="flex h-24 items-center justify-center text-sm text-ink-2">
            <Spinner className="mr-2" /> Okunuyor…
          </div>
        ) : flat.length === 0 ? (
          <div className="flex h-24 items-center justify-center text-sm text-ink-2">
            {live ? "Bu klasör henüz taranıyor…" : showFiles ? "Bu klasör boş." : "Alt klasör yok. Dosyaları görmek için “Dosyaları göster”i açın."}
          </div>
        ) : (
          <div style={{ height: virt.getTotalSize(), position: "relative" }}>
            {virt.getVirtualItems().map((vi) => {
              const f = flat[vi.index];
              return (
                <div
                  key={f.key}
                  role="row"
                  aria-rowindex={vi.index + 1}
                  style={{ position: "absolute", top: 0, left: 0, right: 0, height: ROW_H, transform: `translateY(${vi.start}px)` }}
                >
                  {f.row ? (
                    <TreeRow
                      r={f.row}
                      depth={f.depth}
                      active={vi.index === active}
                      selected={selected.has(f.row.path)}
                      expanded={f.row.kind === "dir" && expanded.has(f.row.id)}
                      onToggle={toggle}
                      onSelect={toggleSelect}
                      onActivate={() => setActive(vi.index)}
                      onOpen={onOpen}
                      onMenu={(x, y) => {
                        setActive(vi.index);
                        onRowMenu(f.row!, x, y);
                      }}
                    />
                  ) : (
                    <div className="flex h-full items-center gap-2 text-[13px] text-ink-3" style={{ paddingLeft: 44 + f.depth * 20 }}>
                      <Spinner size={12} /> Okunuyor…
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

const TreeRow = memo(function TreeRow({
  r,
  depth,
  active,
  selected,
  expanded,
  onToggle,
  onSelect,
  onActivate,
  onOpen,
  onMenu,
}: {
  r: Row;
  depth: number;
  active: boolean;
  selected: boolean;
  expanded: boolean;
  onToggle: (id: number) => void;
  onSelect: (r: Row, on: boolean) => void;
  onActivate: () => void;
  onOpen: (id: number) => void;
  onMenu: (x: number, y: number) => void;
}) {
  const isDir = r.kind === "dir";
  const denied = (r.flags & NodeFlags.DENIED) !== 0;
  const partial = (r.flags & NodeFlags.PARTIAL_BELOW) !== 0;
  const hardlink = (r.flags & NodeFlags.HARDLINK) !== 0;
  return (
    <div
      className={cx(
        "group grid h-full grid-cols-[36px_minmax(0,1fr)_84px_56px] @min-[540px]:grid-cols-[36px_minmax(0,1fr)_100px_84px_60px] @min-[720px]:grid-cols-[36px_minmax(0,1fr)_116px_88px_64px_100px] items-center pr-3 text-[13px]",
        selected ? "bg-accent-soft" : "hover:bg-hover",
        active && "shadow-[inset_2px_0_0_var(--accent)]",
      )}
      onClick={onActivate}
      onDoubleClick={() => isDir && !r.link && onOpen(r.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
    >
      <div className="flex justify-center">
        <Checkbox checked={selected} onChange={(on) => onSelect(r, on)} title="Seç" />
      </div>
      <div className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 20 }}>
        {isDir && r.hasChildren && !r.link ? (
          <button
            tabIndex={-1}
            aria-label={expanded ? "Daralt" : "Genişlet"}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(r.id);
            }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-press hover:text-ink"
          >
            {expanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
          </button>
        ) : (
          <span className="w-6 shrink-0" />
        )}
        <span className="shrink-0 text-[18px] leading-none">
          {isDir ? <Folder20Filled className={r.link ? "text-ink-3" : "text-[#e8a93a]"} /> : <Document20Regular className="text-ink-3" />}
        </span>
        <span className="truncate" title={r.path}>
          {r.name}
        </span>
        <KnownBadge known={r.known} />
        {r.link && (
          <span title="Bağlantı (junction veya sembolik bağlantı). Hedefi izlenmez ve burada sayılmaz." className="shrink-0 text-ink-3">
            <Link16Regular />
          </span>
        )}
        {r.cloud && (
          <span title="Yalnızca bulutta: diskte yer kaplamıyor" className="shrink-0 text-ink-3">
            <Cloud16Regular />
          </span>
        )}
        {denied && (
          <span title="Erişim reddedildi: boyutu bilinmiyor" className="shrink-0 text-warn">
            <LockClosed16Regular />
          </span>
        )}
        {!denied && partial && (
          <span title="İçindeki bazı klasörlere erişilemedi; boyut eksik olabilir" className="shrink-0 text-[11px] font-medium text-warn">
            eksik
          </span>
        )}
        {hardlink && (
          <span
            title="Sabit bağlantı: aynı dosya başka bir konumda da var ve orada sayıldı"
            className="shrink-0 rounded bg-hover px-1 text-[11px] text-ink-2"
          >
            sabit bağ
          </span>
        )}
      </div>
      <div className="hidden items-center gap-2 pr-3 pl-1 @min-[540px]:flex">
        <SizeBar pct={r.pctParent} className="flex-1" />
        <span className="num w-11 text-right text-[12px] text-ink-2">{formatPercent(r.pctParent)}</span>
      </div>
      <span className="num pr-1 text-right font-medium">{formatBytes(r.size)}</span>
      <span className="num pr-1 text-right text-ink-2">{isDir ? formatCount(r.files) : ""}</span>
      <span className="num hidden pr-1 text-right text-ink-2 @min-[720px]:block">{formatDate(r.mtime)}</span>
    </div>
  );
});
