import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowClockwise20Regular,
  Broom24Regular,
  FolderOpen20Regular,
  Recycle20Regular,
  Search20Regular,
  Warning16Filled,
} from "@fluentui/react-icons";
import { DriveGauge } from "../components/DriveGauge";
import { Badge, Button, EmptyState, IconButton, Panel, Spinner } from "../components/ui";
import { api, errorText } from "../lib/api";
import { formatBytes, formatPercent } from "../lib/format";
import { beginScan } from "../lib/scanController";
import type { DriveInfo } from "../lib/types";
import { toast, useApp } from "../store";
import { PageHeader } from "./PageHeader";

const KIND: Record<string, string> = {
  fixed: "Yerel disk",
  removable: "Çıkarılabilir",
  network: "Ağ sürücüsü",
  ram: "RAM disk",
};

function driveTitle(d: DriveInfo) {
  const letter = d.root.replace(/\\$/, "");
  return d.label ? `${d.label} (${letter})` : `${KIND[d.kind] ?? "Sürücü"} (${letter})`;
}

export function Home() {
  const [drives, setDrives] = useState<DriveInfo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const system = useApp((s) => s.system);
  const setPage = useApp((s) => s.setPage);
  const scan = useApp((s) => s.scan);

  async function refresh() {
    setLoading(true);
    try {
      setDrives(await api.listDrives());
    } catch (e) {
      toast({ kind: "error", title: "Sürücüler okunamadı", detail: errorText(e) });
      setDrives([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function pickFolder() {
    const dir = await open({ directory: true, multiple: false, title: "Taranacak klasörü seçin" });
    if (typeof dir === "string") beginScan(dir);
  }

  const scanning = scan.phase === "running" || scan.phase === "paused";

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Sürücüler"
        subtitle="Bir sürücüyü ya da klasörü tarayın; neyin yer kapladığını klasör klasör görün."
        actions={
          <>
            <IconButton label="Sürücüleri yenile" onClick={refresh} disabled={loading}>
              <ArrowClockwise20Regular />
            </IconButton>
            <Button icon={<FolderOpen20Regular />} onClick={pickFolder}>
              Klasör tara
            </Button>
          </>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 pb-8">
        {drives === null ? (
          <div className="flex h-48 items-center justify-center text-ink-2">
            <Spinner className="mr-2" /> Sürücüler okunuyor…
          </div>
        ) : drives.length === 0 ? (
          <EmptyState
            icon={<Search20Regular />}
            title="Sürücü bulunamadı"
            body="Windows bu oturumda okunabilir bir sürücü bildirmedi. Bir klasörü doğrudan tarayabilirsiniz."
            action={<Button onClick={pickFolder}>Klasör seç</Button>}
          />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(360px,1fr))] gap-4">
            {drives.map((d) => {
              const used = d.total - d.free;
              const freePct = d.total ? (d.free * 100) / d.total : 0;
              const current = scanning && scan.root?.toLowerCase().startsWith(d.root.toLowerCase());
              return (
                <Panel key={d.root} className="flex items-center gap-5 p-5">
                  <DriveGauge total={d.total} free={d.free} size={150} />
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display truncate text-[17px] leading-6 font-semibold">{driveTitle(d)}</h2>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <Badge>{KIND[d.kind] ?? d.kind}</Badge>
                      {d.fileSystem && <Badge>{d.fileSystem}</Badge>}
                      {d.ssd != null && <Badge>{d.ssd ? "SSD" : "HDD"}</Badge>}
                    </div>
                    <dl className="num mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-[13px]">
                      <dt className="text-ink-2">Kullanılan</dt>
                      <dd className="text-right font-medium">{formatBytes(used)}</dd>
                      <dt className="text-ink-2">Toplam</dt>
                      <dd className="text-right">{formatBytes(d.total)}</dd>
                    </dl>
                    {freePct < 10 && (
                      <p className="mt-2 flex items-center gap-1 text-[12px] font-medium text-danger">
                        <Warning16Filled /> Boş alan {formatPercent(freePct)} — kritik düzeyde az
                      </p>
                    )}
                    {freePct >= 10 && freePct < 20 && (
                      <p className="mt-2 flex items-center gap-1 text-[12px] font-medium text-warn">
                        <Warning16Filled /> Boş alan azalıyor ({formatPercent(freePct)})
                      </p>
                    )}
                    <Button
                      variant={current ? "secondary" : "primary"}
                      className="mt-3 w-full"
                      onClick={() => (current ? setPage("explorer") : beginScan(d.root))}
                    >
                      {current ? "Taramayı görüntüle" : "Tara"}
                    </Button>
                  </div>
                </Panel>
              );
            })}
          </div>
        )}

        <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(360px,1fr))] gap-4">
          <button
            onClick={() => setPage("cleanup")}
            className="group flex items-center gap-4 rounded-xl border border-line bg-raised p-4 text-left shadow-[var(--shadow-card)] transition-colors hover:bg-[color-mix(in_srgb,var(--raised),var(--ink)_3%)]"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-[22px] text-accent">
              <Broom24Regular />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Akıllı temizlik</span>
              <span className="block text-[13px] text-ink-2">Önbellek, geçici dosya ve günlükleri önizleyip temizleyin.</span>
            </span>
          </button>
          <div className="flex items-center gap-4 rounded-xl border border-line bg-raised p-4 shadow-[var(--shadow-card)]">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-hover text-[22px] text-ink-2">
              <Recycle20Regular />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Geri Dönüşüm Kutusu</span>
              <span className="num block text-[13px] text-ink-2">
                {system ? (system.recycleBinItems ? `${system.recycleBinItems} öğe · ${formatBytes(system.recycleBinSize)}` : "Boş") : "—"}
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
