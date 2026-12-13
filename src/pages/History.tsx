import { useEffect, useMemo, useState } from "react";
import { ArrowClockwise20Regular, CheckmarkCircle20Filled, ErrorCircle20Regular, History24Regular } from "@fluentui/react-icons";
import { Badge, EmptyState, IconButton, Panel, Spinner } from "../components/ui";
import { api } from "../lib/api";
import { formatBytes, formatCount } from "../lib/format";
import type { HistoryEntry } from "../lib/types";
import { categoryLabel } from "../features/DeleteFlow";
import { useApp } from "../store";
import { PageHeader } from "./PageHeader";

const dayFmt = new Intl.DateTimeFormat("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });

export function History() {
  const [items, setItems] = useState<HistoryEntry[] | null>(null);
  const revision = useApp((s) => s.scan.revision);
  const logPath = useApp((s) => s.system?.logPath);

  const load = () => api.readHistory(2000).then(setItems).catch(() => setItems([]));
  useEffect(() => {
    load();
  }, [revision]);

  const days = useMemo(() => {
    const m = new Map<string, HistoryEntry[]>();
    for (const e of items ?? []) {
      const d = new Date(e.time);
      const k = Number.isNaN(d.getTime()) ? "—" : dayFmt.format(d);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return [...m.entries()];
  }, [items]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="Silme geçmişi"
        subtitle={
          <>
            DiskPilot ile silinen ya da taşınan her öğe bu bilgisayarda kaydedilir.
            {logPath && <span className="selectable mt-0.5 block text-[12px] text-ink-3">Kayıt dosyası: {logPath}</span>}
          </>
        }
        actions={
          <IconButton label="Yenile" onClick={load}>
            <ArrowClockwise20Regular />
          </IconButton>
        }
      />
      <div className="min-h-0 flex-1 overflow-auto px-8 pb-8">
        {items === null ? (
          <div className="flex h-40 items-center justify-center">
            <Spinner />
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={<History24Regular />} title="Henüz bir şey silinmedi" body="Temizlik ya da silme yaptığınızda ne zaman neyin silindiği burada listelenir." />
        ) : (
          days.map(([day, list]) => {
            const sum = list.filter((e) => e.ok).reduce((a, e) => a + e.size, 0);
            return (
              <section key={day} className="mb-6">
                <h2 className="mb-2 flex items-baseline justify-between text-[13px]">
                  <span className="font-semibold capitalize">{day}</span>
                  <span className="num text-ink-2">{formatBytes(sum)}</span>
                </h2>
                <Panel className="divide-y divide-line">
                  {list.map((e, i) => (
                    <div key={`${e.time}-${i}`} className="flex items-center gap-3 px-4 py-2">
                      <span className="text-[18px]">{e.ok ? <CheckmarkCircle20Filled className="text-ok" /> : <ErrorCircle20Regular className="text-danger" />}</span>
                      <span className="num w-12 shrink-0 text-[12px] text-ink-3">{timeFmt.format(new Date(e.time))}</span>
                      <span className="selectable min-w-0 flex-1 truncate text-[13px]" title={e.path}>
                        {e.path === "::RecycleBin::" ? "Geri Dönüşüm Kutusu boşaltıldı" : e.path}
                      </span>
                      <Badge>{categoryLabel(e.category)}</Badge>
                      {e.mode === "recycleBin" && <Badge tone="accent">Geri Dönüşüm Kutusu'na</Badge>}
                      {!e.ok && <Badge tone="danger">Başarısız</Badge>}
                      <span className="num w-24 shrink-0 text-right text-[13px]">
                        <span className="font-medium">{formatBytes(e.size)}</span>
                        {e.isDir && <span className="block text-[11px] text-ink-3">{formatCount(e.files)} dosya</span>}
                      </span>
                    </div>
                  ))}
                </Panel>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
