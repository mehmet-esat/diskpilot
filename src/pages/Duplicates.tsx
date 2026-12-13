import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Delete20Regular, Dismiss16Regular, DocumentCopy24Regular, FolderAdd20Regular, Open20Regular } from "@fluentui/react-icons";
import { Button, Checkbox, cx, EmptyState, IconButton, Panel, ProgressBar } from "../components/ui";
import { api, errorText, events } from "../lib/api";
import { baseName, formatBytes, formatCount, formatDate, parentPath } from "../lib/format";
import type { DupGroup, DupProgress } from "../lib/types";
import { startDelete } from "../features/DeleteFlow";
import { toast, useApp } from "../store";
import { PageHeader } from "./PageHeader";

const MIN_SIZES = [
  { v: 100 * 1024, l: "100 KB" },
  { v: 1024 * 1024, l: "1 MB" },
  { v: 10 * 1024 * 1024, l: "10 MB" },
  { v: 100 * 1024 * 1024, l: "100 MB" },
];

const PHASE = ["Dosyalar listeleniyor", "Aynı boyuttaki dosyalar karşılaştırılıyor", "İçerikler doğrulanıyor", "Bitti"];

export function Duplicates() {
  const deleteMode = useApp((s) => s.deleteMode);
  const [roots, setRoots] = useState<string[]>([]);
  const [minSize, setMinSize] = useState(1024 * 1024);
  const [running, setRunning] = useState(false);
  const [prog, setProg] = useState<DupProgress | null>(null);
  const [groups, setGroups] = useState<DupGroup[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());

  useEffect(() => {
    api.defaultDupRoots().then(setRoots).catch(() => {});
    api.dupResult().then((g) => g.length && setGroups(g)).catch(() => {});
    const un1 = events.dupProgress(setProg);
    const un2 = events.dupDone(async ({ cancelled }) => {
      setRunning(false);
      if (cancelled) {
        toast({ kind: "info", title: "Yinelenen dosya taraması durduruldu" });
        return;
      }
      const g = await api.dupResult();
      setGroups(g);
      setSel(new Set());
    });
    return () => {
      un1.then((f) => f());
      un2.then((f) => f());
    };
  }, []);

  async function addFolder() {
    const d = await open({ directory: true, multiple: true, title: "Aranacak klasörleri seçin" });
    const list = Array.isArray(d) ? d : typeof d === "string" ? [d] : [];
    setRoots((r) => [...new Set([...r, ...list])]);
  }

  async function start() {
    try {
      setProg(null);
      setGroups(null);
      setRunning(true);
      await api.dupStart(roots, minSize, true);
    } catch (e) {
      setRunning(false);
      toast({ kind: "error", title: "Tarama başlatılamadı", detail: errorText(e) });
    }
  }

  /** Her grupta en yeni kopyayı korur, diğerlerini seçer. */
  function selectAllButNewest() {
    const n = new Set<string>();
    for (const g of groups ?? []) g.files.slice(1).forEach((f) => n.add(f.path));
    setSel(n);
  }

  const selSize = useMemo(() => {
    let t = 0;
    for (const g of groups ?? []) for (const f of g.files) if (sel.has(f.path)) t += g.size;
    return t;
  }, [groups, sel]);

  const wasted = (groups ?? []).reduce((a, g) => a + g.wasted, 0);

  async function remove() {
    const selected = [...sel];
    await startDelete(
      () => api.dupPrepare(selected, deleteMode),
      async (res) => {
        const failed = new Set(res.failures.map((f) => f.path.toLowerCase()));
        const gone = selected.filter((p) => !failed.has(p.toLowerCase()));
        await api.dupForget(gone);
        setGroups(await api.dupResult());
        setSel(new Set());
      },
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <PageHeader
        title="Yinelenen dosyalar"
        subtitle="İçeriği bayt bayt aynı olan dosyaları bulur. Her gruptan en az bir kopya her zaman korunur."
      />

      <div className="shrink-0 px-8">
        <Panel className="p-4">
          <div className="flex flex-wrap items-start gap-6">
            <div className="min-w-[320px] flex-1">
              <p className="mb-2 text-[13px] font-semibold text-ink-2">Aranacak klasörler</p>
              <div className="flex flex-wrap gap-1.5">
                {roots.map((r) => (
                  <span key={r} className="inline-flex h-7 items-center gap-1 rounded-md bg-hover pr-1 pl-2.5 text-[13px]" title={r}>
                    <span className="max-w-[280px] truncate">{r}</span>
                    <button
                      aria-label={`${baseName(r)} klasörünü kaldır`}
                      disabled={running}
                      onClick={() => setRoots(roots.filter((x) => x !== r))}
                      className="rounded p-0.5 text-ink-3 hover:bg-press hover:text-ink"
                    >
                      <Dismiss16Regular />
                    </button>
                  </span>
                ))}
                <Button size="sm" variant="subtle" icon={<FolderAdd20Regular />} onClick={addFolder} disabled={running}>
                  Klasör ekle
                </Button>
              </div>
              <p className="mt-2 text-[12px] text-ink-3">
                Windows, Program Files, ProgramData ve AppData klasörleri atlanır; bunların içinden bir klasörü kendiniz eklerseniz o klasör taranır. Yalnızca bulutta duran dosyalar indirilmez, atlanır.
              </p>
            </div>
            <div>
              <p className="mb-2 text-[13px] font-semibold text-ink-2">En küçük dosya boyutu</p>
              <div className="flex gap-1">
                {MIN_SIZES.map((m) => (
                  <button
                    key={m.v}
                    disabled={running}
                    onClick={() => setMinSize(m.v)}
                    aria-pressed={minSize === m.v}
                    className={cx(
                      "h-7 rounded-md px-2.5 text-[13px] font-medium",
                      minSize === m.v ? "bg-accent-soft text-accent ring-1 ring-accent/30" : "text-ink-2 hover:bg-hover",
                    )}
                  >
                    {m.l}
                  </button>
                ))}
              </div>
            </div>
            <div className="self-end">
              {running ? (
                <Button onClick={() => api.dupCancel()}>Durdur</Button>
              ) : (
                <Button variant="primary" onClick={start} disabled={roots.length === 0}>
                  {groups ? "Yeniden ara" : "Aramayı başlat"}
                </Button>
              )}
            </div>
          </div>
          {running && (
            <div className="mt-4">
              <div className="num mb-1.5 flex justify-between text-[13px]">
                <span>{PHASE[prog?.phase ?? 0]}…</span>
                <span className="text-ink-2">
                  {formatCount(prog?.filesSeen ?? 0)} dosya incelendi
                  {prog && prog.phase === 2 && prog.bytesToHash > 0 && ` · ${formatBytes(prog.bytesHashed)} / ${formatBytes(prog.bytesToHash)}`}
                </span>
              </div>
              <ProgressBar
                indeterminate={!prog || prog.phase < 2 || prog.bytesToHash === 0}
                value={prog && prog.bytesToHash ? (prog.bytesHashed * 100) / prog.bytesToHash : 0}
              />
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-4 min-h-0 flex-1 px-8 pb-24">
        {groups === null ? (
          !running && (
            <EmptyState
              icon={<DocumentCopy24Regular />}
              title="Henüz arama yapılmadı"
              body="Klasörleri seçip aramayı başlatın. Dosyalar önce boyuta, sonra içeriklerinin özetine göre karşılaştırılır."
            />
          )
        ) : groups.length === 0 ? (
          <EmptyState icon={<DocumentCopy24Regular />} title="Yinelenen dosya yok" body="Seçilen klasörlerde aynı içeriğe sahip dosya bulunmadı." />
        ) : (
          <div className="flex h-full min-h-0 flex-col">
            <div className="mb-2 flex items-center justify-between">
              <p className="num text-[13px] text-ink-2">
                {formatCount(groups.length)} grup · fazladan kopyaların kapladığı alan <span className="font-semibold text-ink">{formatBytes(wasted)}</span>
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="subtle" onClick={() => setSel(new Set())} disabled={sel.size === 0}>
                  Seçimi temizle
                </Button>
                <Button size="sm" onClick={selectAllButNewest}>
                  Her grupta en yeniyi koru, diğerlerini seç
                </Button>
              </div>
            </div>
            <GroupList groups={groups} sel={sel} setSel={setSel} />
          </div>
        )}
      </div>

      {groups && groups.length > 0 && (
        <div className="pointer-events-none absolute right-0 bottom-0 left-0 px-8 pb-5">
          <div className="pointer-events-auto flex items-center gap-4 rounded-xl border border-line-strong bg-raised px-5 py-3 shadow-[var(--shadow-pop)]">
            <p className="num flex-1 text-sm">
              <span className="font-semibold">{formatCount(sel.size)} kopya seçili</span>
              <span className="text-ink-2"> · {formatBytes(selSize)}</span>
            </p>
            <p className="max-w-[46ch] text-[12px] text-ink-3">Silmeden hemen önce seçilen her kopyanın korunan kopyayla hâlâ aynı olduğu yeniden doğrulanır.</p>
            <Button variant="danger" icon={<Delete20Regular />} disabled={sel.size === 0} onClick={remove}>
              {deleteMode === "recycleBin" ? "Geri Dönüşüm Kutusu'na taşı…" : "Seçilenleri sil…"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function GroupList({ groups, sel, setSel }: { groups: DupGroup[]; sel: Set<string>; setSel: (s: Set<string>) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({
    count: groups.length,
    getScrollElement: () => ref.current,
    estimateSize: (i) => 48 + groups[i].files.length * 40 + 12,
    overscan: 6,
  });
  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-auto">
      <div style={{ height: virt.getTotalSize(), position: "relative" }}>
        {virt.getVirtualItems().map((vi) => {
          const g = groups[vi.index];
          const kept = g.files.filter((f) => !sel.has(f.path)).length;
          return (
            <div
              key={g.id}
              ref={virt.measureElement}
              data-index={vi.index}
              style={{ position: "absolute", top: 0, left: 0, right: 0, transform: `translateY(${vi.start}px)` }}
              className="pb-3"
            >
              <Panel className="overflow-hidden">
                <div className="flex h-12 items-center gap-3 border-b border-line px-4">
                  <span className="min-w-0 flex-1 truncate font-semibold">{baseName(g.files[0].path)}</span>
                  <span className="num shrink-0 text-[13px] text-ink-2">
                    {formatCount(g.files.length)} kopya × {formatBytes(g.size)} · fazlalık{" "}
                    <span className="font-semibold text-ink">{formatBytes(g.wasted)}</span>
                  </span>
                </div>
                <ul>
                  {g.files.map((f, i) => {
                    const on = sel.has(f.path);
                    const lastKept = !on && kept === 1;
                    return (
                      <li key={f.path} className={cx("group flex h-10 items-center gap-3 px-4", on ? "bg-danger-soft" : "hover:bg-hover")}>
                        <Checkbox
                          checked={on}
                          disabled={lastKept}
                          title={lastKept ? "Her gruptan en az bir kopya korunur" : undefined}
                          onChange={(v) => {
                            const n = new Set(sel);
                            v ? n.add(f.path) : n.delete(f.path);
                            setSel(n);
                          }}
                        />
                        <span className="selectable min-w-0 flex-1 truncate text-[13px]" title={f.path}>
                          {parentPath(f.path)}\<span className="font-medium">{baseName(f.path)}</span>
                        </span>
                        {i === 0 && <span className="shrink-0 rounded bg-ok-soft px-1.5 text-[11px] font-medium text-ok">en yeni</span>}
                        <span className="num shrink-0 text-[12px] text-ink-3">{formatDate(f.mtime)}</span>
                        <IconButton label="Gezgin'de göster" className="h-7 w-7 opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => api.revealPath(f.path)}>
                          <Open20Regular />
                        </IconButton>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            </div>
          );
        })}
      </div>
    </div>
  );
}
