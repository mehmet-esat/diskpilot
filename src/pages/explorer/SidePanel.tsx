import { useEffect, useRef, useState } from "react";
import { Open20Regular } from "@fluentui/react-icons";
import { Treemap } from "../../components/viz/Treemap";
import { Sunburst } from "../../components/viz/Sunburst";
import { SlotMap, type ColorMode } from "../../components/viz/palette";
import { Legend } from "../../components/viz/Legend";
import { Checkbox, IconButton, Segmented, SizeBar, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { formatBytes, formatCount, formatDate, formatPercent, parentPath } from "../../lib/format";
import type { ExtStat, LargeFile, Row, VizNode } from "../../lib/types";

type Tab = "treemap" | "sunburst" | "largest" | "types";

export function SidePanel({
  focus,
  revision,
  live,
  onOpen,
  selected,
  onSelectionChange,
  onVizMenu,
}: {
  focus: number;
  revision: number;
  live: boolean;
  onOpen: (id: number) => void;
  selected: Map<string, Row>;
  onSelectionChange: (m: Map<string, Row>) => void;
  onVizMenu?: (n: VizNode, x: number, y: number) => void;
}) {
  const [tab, setTab] = useState<Tab>("treemap");
  const [viz, setViz] = useState<VizNode | null>(null);
  const [largest, setLargest] = useState<LargeFile[] | null>(null);
  const [types, setTypes] = useState<ExtStat[] | null>(null);
  const [tick, setTick] = useState(0);
  const slots = useRef(new SlotMap()).current;
  const [mode, setModeState] = useState<ColorMode>(() => (localStorage.getItem("dp.vizColor") === "safety" ? "safety" : "folder"));
  const setMode = (m: ColorMode) => {
    setModeState(m);
    localStorage.setItem("dp.vizColor", m);
  };
  const chart = tab === "treemap" || tab === "sunburst";

  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => setTick((x) => x + 1), 1500);
    return () => window.clearInterval(t);
  }, [live]);

  useEffect(() => {
    if (tab === "treemap" || tab === "sunburst") {
      api.getViz(focus, tab === "treemap" ? 2 : 3).then(setViz).catch(() => setViz(null));
    }
  }, [focus, tab, revision, tick]);

  useEffect(() => {
    // En büyük dosyalar ve türler tarama bitince kesinleşir
    if (live) return;
    if (tab === "largest") api.largestFiles(300).then(setLargest).catch(() => setLargest([]));
    if (tab === "types") api.extStats().then(setTypes).catch(() => setTypes([]));
  }, [tab, revision, live]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2">
        <Segmented<Tab>
          label="Görünüm"
          value={tab}
          onChange={setTab}
          options={[
            { value: "treemap", label: "Kutu haritası" },
            { value: "sunburst", label: "Halka" },
            { value: "largest", label: "En büyükler" },
            { value: "types", label: "Türler" },
          ]}
        />
      </div>
      <div className="min-h-0 flex-1">
        {tab === "treemap" && (
          <div className="h-full p-3">
            <Treemap data={viz} onOpen={onOpen} slots={slots} mode={mode} onMenu={onVizMenu} />
          </div>
        )}
        {tab === "sunburst" && (
          <div className="h-full p-3">
            <Sunburst data={viz} onOpen={onOpen} slots={slots} mode={mode} onMenu={onVizMenu} />
          </div>
        )}
        {tab === "largest" && <Largest live={live} files={largest} selected={selected} onSelectionChange={onSelectionChange} />}
        {tab === "types" && <Types live={live} types={types} />}
      </div>
      {chart && (
        <div className="shrink-0 space-y-2 border-t border-line px-3 py-2.5">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold text-ink-2">Renk</span>
            <Segmented<ColorMode>
              label="Grafik rengi"
              value={mode}
              onChange={setMode}
              options={[
                { value: "folder", label: "Klasöre göre" },
                { value: "safety", label: "Güvenliğe göre" },
              ]}
            />
          </div>
          <Legend mode={mode} data={viz} slots={slots} />
        </div>
      )}
    </div>
  );
}

function Waiting() {
  return (
    <div className="flex h-full items-center justify-center px-6 text-center text-sm text-ink-2">
      Bu liste tarama bittiğinde hazırlanır.
    </div>
  );
}

function Largest({
  live,
  files,
  selected,
  onSelectionChange,
}: {
  live: boolean;
  files: LargeFile[] | null;
  selected: Map<string, Row>;
  onSelectionChange: (m: Map<string, Row>) => void;
}) {
  if (live) return <Waiting />;
  if (!files)
    return (
      <div className="flex h-full items-center justify-center text-ink-2">
        <Spinner />
      </div>
    );
  if (files.length === 0) return <p className="p-6 text-sm text-ink-2">Dosya bulunamadı.</p>;
  return (
    <ul className="h-full overflow-auto py-1">
      {files.map((f) => {
        const on = selected.has(f.path);
        return (
          <li key={f.path} className={"group flex items-center gap-3 px-3 py-1.5 " + (on ? "bg-accent-soft" : "hover:bg-hover")}>
            <Checkbox
              checked={on}
              onChange={(v) => {
                const m = new Map(selected);
                if (v)
                  m.set(f.path, {
                    kind: "file",
                    id: f.node,
                    name: f.name,
                    path: f.path,
                    size: f.size,
                    files: 1,
                    dirs: 0,
                    mtime: f.mtime,
                    pctParent: 0,
                    pctTotal: 0,
                    flags: 0,
                    hasChildren: false,
                    cloudSize: 0,
                    hardlinkElsewhere: 0,
                    link: false,
                    cloud: false,
                    known: null,
                  });
                else m.delete(f.path);
                onSelectionChange(m);
              }}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium" title={f.path}>
                {f.name}
              </p>
              <p className="truncate text-[12px] text-ink-3" title={f.path}>
                {parentPath(f.path)} · {formatDate(f.mtime)}
              </p>
            </div>
            <span className="num shrink-0 text-[13px] font-medium">{formatBytes(f.size)}</span>
            <IconButton label="Gezgin'de göster" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => api.revealPath(f.path)}>
              <Open20Regular />
            </IconButton>
          </li>
        );
      })}
    </ul>
  );
}

function Types({ live, types }: { live: boolean; types: ExtStat[] | null }) {
  if (live) return <Waiting />;
  if (!types)
    return (
      <div className="flex h-full items-center justify-center text-ink-2">
        <Spinner />
      </div>
    );
  const total = types.reduce((a, t) => a + t.size, 0);
  const max = types[0]?.size ?? 1;
  return (
    <div className="h-full overflow-auto px-4 py-3">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12px] text-ink-2">
            <th className="pb-2 font-semibold">Uzantı</th>
            <th className="w-[38%] pb-2 font-semibold">
              <span className="sr-only">Pay</span>
            </th>
            <th className="pb-2 text-right font-semibold">Boyut</th>
            <th className="pb-2 text-right font-semibold">Adet</th>
          </tr>
        </thead>
        <tbody>
          {types.slice(0, 60).map((t) => (
            <tr key={t.ext} className="border-t border-line">
              <td className="py-1.5 font-medium">{t.ext ? `.${t.ext}` : "(uzantısız)"}</td>
              <td className="py-1.5 pr-3">
                <div className="flex items-center gap-2" title={formatPercent((t.size * 100) / Math.max(1, total))}>
                  <SizeBar pct={(t.size * 100) / Math.max(1, max)} className="flex-1" />
                </div>
              </td>
              <td className="num py-1.5 text-right">{formatBytes(t.size)}</td>
              <td className="num py-1.5 text-right text-ink-2">{formatCount(t.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {types.length > 60 && <p className="mt-2 text-[12px] text-ink-3">İlk 60 tür gösteriliyor ({formatCount(types.length)} tür var).</p>}
    </div>
  );
}
