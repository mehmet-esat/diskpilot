import { useEffect, useState } from "react";
import {
  ArrowClockwise20Regular,
  FolderOpen20Regular,
  Search20Regular,
  Warning16Filled,
} from "@fluentui/react-icons";
import { Badge, Button, EmptyState, IconButton, Panel, Spinner } from "../components/ui";
import { api, errorText } from "../lib/api";
import { formatBytes, formatPercent } from "../lib/format";
import { SessionOverview } from "./SessionOverview";
import { beginScan, pickFolder } from "../lib/scanController";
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

  const scanning = scan.phase === "running" || scan.phase === "paused" || scan.phase === "cancelling";

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Sürücüler"
        subtitle="Alanı neyin kapladığını görmek için bir sürücü veya klasör seçin."
        actions={
          <>
            <IconButton label="Sürücüleri yenile" onClick={refresh} disabled={loading}>
              <ArrowClockwise20Regular />
            </IconButton>
            <Button icon={<FolderOpen20Regular />} disabled={scanning} onClick={pickFolder}>
              Klasör tara
            </Button>
          </>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 pb-5">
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
          <div className="grid grid-cols-[repeat(auto-fit,minmax(420px,1fr))] gap-5">
            {drives.map((d) => {
              const used = d.total - d.free;
              const freePct = d.total ? (d.free * 100) / d.total : 0;
              const current = scanning && scan.root?.toLowerCase().startsWith(d.root.toLowerCase());
              return (
                <Panel key={d.root} className="flex items-center justify-evenly gap-6 p-6">
                  <div className="flex w-[40%] max-w-[245px] flex-col items-center">
                    <img src="/drive.svg" alt="" draggable={false} className="w-[78%] max-w-[170px] drop-shadow-[0_12px_10px_#4a339329]" />
                    <strong className="num font-display text-3xl tracking-[-0.045em]">{formatBytes(d.free)}</strong>
                    <span className="text-sm text-ink-2">Boş alan</span>
                  </div>
                  <div className="min-w-0 max-w-[450px] flex-1">
                    <h2 title={driveTitle(d)} className="font-display truncate text-[21px] leading-7 font-semibold tracking-tight">{driveTitle(d)}</h2>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <Badge>{KIND[d.kind] ?? d.kind}</Badge>
                      {d.fileSystem && <Badge>{d.fileSystem}</Badge>}
                      {d.ssd != null && <Badge>{d.ssd ? "SSD" : "HDD"}</Badge>}
                    </div>
                    <div className="mt-5 h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={`Doluluk ${formatPercent(100 - freePct)}`}>
                      <div
                        className={`h-full rounded-full ${freePct < 10 ? "bg-danger" : freePct < 20 ? "bg-warn" : "fill-accent"}`}
                        style={{ width: `${100 - freePct}%` }}
                      />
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
                      size="lg"
                      disabled={scanning && !current}
                      className="mt-4 w-full"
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

        <SessionOverview />
      </div>
    </div>
  );
}
