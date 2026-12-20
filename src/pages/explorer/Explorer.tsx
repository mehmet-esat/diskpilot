import { useCallback, useEffect, useState } from "react";
import {
  ChevronRight16Regular,
  Copy20Regular,
  DataTreemap24Regular,
  Delete20Regular,
  Dismiss16Regular,
  DocumentArrowRight20Regular,
  FolderArrowRight20Regular,
  FolderOpen20Regular,
  Open20Regular,
} from "@fluentui/react-icons";
import { ContextMenu, type MenuItem } from "../../components/ContextMenu";
import { Button, Checkbox, EmptyState, Segmented } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { formatBytes, formatCount, middleEllipsis } from "../../lib/format";
import type { Crumb, DeleteRequestItem, Row, VizNode } from "../../lib/types";
import { vizNodeToRow } from "./vizMenu";
import { startDelete } from "../../features/DeleteFlow";
import { toast, useApp } from "../../store";
import { FlowView } from "./FlowView";
import { ScanHeader } from "./ScanHeader";
import { SidePanel } from "./SidePanel";
import { TreeTable } from "./TreeTable";

export function Explorer() {
  const scan = useApp((s) => s.scan);
  const setPage = useApp((s) => s.setPage);
  const deleteMode = useApp((s) => s.deleteMode);
  const view = useApp((s) => s.view);
  const setView = useApp((s) => s.setView);
  const focus = useApp((s) => s.focus);
  const setFocus = useApp((s) => s.setFocus);
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const [showFiles, setShowFiles] = useState(true);
  const [selected, setSelected] = useState<Map<string, Row>>(new Map());
  // Satır menüsü; grafikteki toplu düğümlerde (row yok) yalnızca "içine gir" (enterId)
  const [menu, setMenu] = useState<{ row?: Row; enterId?: number; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const live = scan.phase === "running" || scan.phase === "paused" || scan.phase === "cancelling";

  // Klasör kimlikleri yalnızca geçerli taramaya aittir.
  useEffect(() => {
    setCrumbs([]);
    setMenu(null);
    setSelected(new Map());
  }, [scan.scanId]);

  useEffect(() => {
    if (scan.scanId == null) return;
    let current = true;
    api
      .getNode(focus)
      .then((d) => { if (current) setCrumbs(d.crumbs); })
      .catch(() => {
        // Odaktaki klasör silinmişse köke dön
        if (current && focus !== 0) setFocus(0);
      });
    return () => { current = false; };
  }, [focus, scan.scanId, scan.revision, setFocus]);

  if (scan.scanId == null) {
    return (
      <EmptyState
        icon={<DataTreemap24Regular />}
        title="Henüz tarama yok"
        body="Bir sürücüyü ya da klasörü taradığınızda klasörler burada boyutlarına göre sıralanır."
        action={
          <Button variant="primary" onClick={() => setPage("home")}>
            Sürücüleri göster
          </Button>
        }
      />
    );
  }

  const selRows = [...selected.values()];
  const selSize = selRows.reduce((a, r) => a + r.size, 0);
  // İç içe seçimde (klasör + içindeki dosya) boyut iki kez sayılmasın: yalnızca en üstteki seçili öğeler
  const tops = selRows.filter((r) => !selRows.some((o) => o !== r && o.kind === "dir" && r.path.toLowerCase().startsWith(o.path.toLowerCase() + "\\")));
  const topSize = tops.reduce((a, r) => a + r.size, 0);

  async function deleteRows(rows: Row[]) {
    if (rows.length === 0) return;
    if (live) {
      toast({ kind: "info", title: "Tarama sürerken silinemez", detail: "Taramanın bitmesini bekleyin ya da durdurun." });
      return;
    }
    const items: DeleteRequestItem[] = rows.map((r) =>
      r.kind === "dir" ? { path: r.path, node: r.id, partial: (r.flags & 2) !== 0 } : { path: r.path, parentNode: r.id },
    );
    await startDelete(
      () => api.prepareDelete(items, deleteMode),
      (res) => {
        // Silinenler seçimden çıkar; silinemeyenler ve bu işleme dahil olmayan seçimler kalır
        const failed = new Set(res.failures.map((f) => f.path.toLowerCase()));
        const asked = new Set(rows.map((r) => r.path.toLowerCase()));
        setSelected((m) => {
          const n = new Map(m);
          for (const k of [...n.keys()]) {
            const kl = k.toLowerCase();
            const inAsked = [...asked].some((a) => kl === a || kl.startsWith(a + "\\"));
            if (inAsked && !failed.has(kl)) n.delete(k);
          }
          return n;
        });
      },
    );
  }
  const deleteSelected = () => deleteRows(tops);

  function openVizMenu(n: VizNode, x: number, y: number) {
    const row = vizNodeToRow(n);
    if (row) setMenu({ row, x, y });
    // "Bu klasördeki dosyalar" / "Diğer klasörler": yalnızca o klasöre girilebilir (zaten odaktaysa menü yok)
    else if (n.kind !== "dir" && n.id !== focus) setMenu({ enterId: n.id, x, y });
  }

  async function reveal(path: string) {
    try {
      await api.revealPath(path);
    } catch (e) {
      toast({ kind: "error", title: "Dosya Gezgini açılamadı", detail: errorText(e) });
    }
  }

  async function openItem(path: string) {
    try {
      await api.openPath(path);
    } catch (e) {
      toast({ kind: "error", title: "Açılamadı", detail: errorText(e) });
    }
  }

  function menuItems(r: Row): MenuItem[] {
    const isDir = r.kind === "dir";
    // Sağ tıklanan satır seçimin parçasıysa ve birden çok öğe seçiliyse silme tüm seçime uygulanır
    const applyToSelection = view === "details" && selected.has(r.path) && tops.length > 1;
    const delLabel = deleteMode === "recycleBin" ? "Geri Dönüşüm Kutusu'na taşı…" : "Sil…";
    return [
      isDir
        ? { label: "Dosya Gezgini'nde aç", icon: <FolderOpen20Regular />, onSelect: () => openItem(r.path) }
        : { label: "Aç", icon: <DocumentArrowRight20Regular />, onSelect: () => openItem(r.path) },
      { label: "Dosya Gezgini'nde göster", icon: <Open20Regular />, onSelect: () => reveal(r.path) },
      ...(isDir && !r.link ? [{ label: "Bu klasörün içine gir", icon: <FolderArrowRight20Regular />, onSelect: () => setFocus(r.id) }] : []),
      {
        label: "Yolu kopyala",
        icon: <Copy20Regular />,
        onSelect: () =>
          navigator.clipboard.writeText(r.path).then(
            () => toast({ kind: "success", title: "Yol kopyalandı" }),
            () => toast({ kind: "error", title: "Yol kopyalanamadı" }),
          ),
      },
      { kind: "separator" },
      {
        label: applyToSelection ? `Seçili ${formatCount(tops.length)} öğeyi ${deleteMode === "recycleBin" ? "taşı…" : "sil…"}` : delLabel,
        icon: <Delete20Regular />,
        danger: true,
        disabled: live,
        onSelect: () => deleteRows(applyToSelection ? tops : [r]),
      },
    ];
  }

  const location = (
    <nav aria-label="Konum" className={`flex min-w-0 items-center gap-0.5 overflow-hidden text-[13px] ${view === "flow" ? "justify-center" : "flex-1"}`}>
      {crumbs.map((c, i) => (
        <span key={c.id} className="flex min-w-0 items-center gap-0.5">
          {i > 0 && <ChevronRight16Regular className="shrink-0 text-ink-3" />}
          <button
            title={c.name}
            onClick={() => setFocus(c.id)}
            className={
              "truncate rounded px-1.5 py-0.5 " + (i === crumbs.length - 1 ? "font-semibold text-ink" : "text-ink-2 hover:bg-hover hover:text-ink")
            }
            aria-current={i === crumbs.length - 1 ? "location" : undefined}
          >
            {middleEllipsis(c.name, 62)}
          </button>
        </span>
      ))}
    </nav>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ScanHeader
        flow={view === "flow"}
        location={location}
        switcher={
          <Segmented<"flow" | "details">
            label="Gezgin düzeni"
            value={view}
            onChange={setView}
            options={[
              { value: "flow", label: "Akış" },
              { value: "details", label: selected.size ? `Ayrıntılar (${selected.size})` : "Ayrıntılar" },
            ]}
          />
        }
      />

      {view === "flow" ? (
        <FlowView
          key={`${scan.scanId}-${focus}-${scan.revision}`}
          focus={focus}
          live={live}
          revision={scan.revision}
          onOpen={setFocus}
          onDetails={(files) => {
            if (files) setShowFiles(true);
            setView("details");
          }}
          onMenu={openVizMenu}
        />
      ) : (
        <div className="flex min-h-0 flex-1 gap-4 px-8 py-1">
          <section className="flex min-w-0 flex-[1.55] flex-col overflow-hidden glass-card rim rounded-xl">
            <div className="flex h-11 shrink-0 items-center gap-3 border-b border-line px-3">
              {location}
              <Checkbox checked={showFiles} onChange={setShowFiles} label="Dosyaları göster" className="shrink-0 text-ink-2" />
            </div>

            <div className="min-h-0 flex-1">
              <TreeTable
                focus={focus}
                revision={scan.revision}
                live={live}
                showFiles={showFiles}
                selected={selected}
                onSelectionChange={setSelected}
                onOpen={setFocus}
                onDeleteKey={deleteSelected}
                onRowMenu={(row, x, y) => setMenu({ row, x, y })}
              />
            </div>

            {selected.size > 0 && (
              <div className="flex h-12 shrink-0 items-center gap-2 border-t border-line bg-sunken px-3">
                <button
                  aria-label="Seçimi temizle"
                  title="Seçimi temizle"
                  onClick={() => setSelected(new Map())}
                  className="rounded p-1 text-ink-3 hover:bg-hover hover:text-ink"
                >
                  <Dismiss16Regular />
                </button>
                <span className="num text-[13px]">
                  <span className="font-semibold">{formatCount(tops.length)} öğe seçili</span>
                  <span className="text-ink-2"> · {formatBytes(topSize || selSize)}</span>
                </span>
                <div className="flex-1" />
                {tops.length === 1 && (
                  <Button size="sm" variant="subtle" icon={<Open20Regular />} onClick={() => reveal(tops[0].path)}>
                    Gezgin'de göster
                  </Button>
                )}
                <Button size="sm" variant="danger-subtle" icon={<Delete20Regular />} onClick={deleteSelected} disabled={live}>
                  {deleteMode === "recycleBin" ? "Geri Dönüşüm Kutusu'na taşı…" : "Sil…"}
                </Button>
              </div>
            )}
          </section>

          <section className="flex min-w-[340px] flex-1 flex-col overflow-hidden glass-card rim rounded-xl">
            <SidePanel
              focus={focus}
              revision={scan.revision}
              live={live}
              onOpen={setFocus}
              selected={selected}
              onSelectionChange={setSelected}
              onVizMenu={openVizMenu}
            />
          </section>
        </div>
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={
            menu.row
              ? menuItems(menu.row)
              : [{ label: "Bu klasörün içine gir", icon: <FolderArrowRight20Regular />, onSelect: () => setFocus(menu.enterId ?? focus) }]
          }
          onClose={closeMenu}
        />
      )}
    </div>
  );
}
