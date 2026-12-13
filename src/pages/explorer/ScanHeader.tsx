import { Dismiss20Regular, Info16Regular, Pause20Regular, Play20Regular, ShieldKeyhole20Regular, Warning16Filled } from "@fluentui/react-icons";
import { Button, ProgressBar } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { formatBytes, formatCount, formatDuration, middleEllipsis } from "../../lib/format";
import { NodeFlags } from "../../lib/types";
import { toast, useApp } from "../../store";

export function ScanHeader() {
  const scan = useApp((s) => s.scan);
  const isAdmin = useApp((s) => s.system?.isAdmin ?? false);
  const p = scan.progress;
  const s = scan.summary;
  const live = scan.phase === "running" || scan.phase === "paused" || scan.phase === "cancelling";

  async function restartAdmin() {
    try {
      await api.restartAsAdmin();
    } catch (e) {
      toast({ kind: "warning", title: "Yönetici olarak başlatılamadı", detail: errorText(e) });
    }
  }

  return (
    <div className="shrink-0 px-8 pt-5 pb-4">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <h1 className="font-display truncate text-[26px] leading-8 font-semibold tracking-[-0.01em]" title={scan.root ?? ""}>
            {scan.root}
          </h1>
          <p className="num mt-1 text-sm text-ink-2">
            {live && p && (
              <>
                {scan.phase === "paused" ? "Duraklatıldı" : scan.phase === "cancelling" ? "Durduruluyor…" : "Taranıyor"} ·{" "}
                {formatCount(p.files)} dosya · {formatCount(p.dirs)} klasör · {formatBytes(p.bytes)} · {formatDuration(p.elapsedMs)}
              </>
            )}
            {live && !p && "Tarama başlatılıyor…"}
            {!live && s && (
              <>
                {scan.phase === "cancelled" ? "Tarama durduruldu, sonuçlar eksik · " : ""}
                <span className="font-medium text-ink">{formatBytes(s.totalSize)}</span> · {formatCount(s.totalFiles)} dosya ·{" "}
                {formatCount(s.totalDirs)} klasör · {formatDuration(s.elapsedMs)} sürdü
              </>
            )}
          </p>
        </div>
        {live && (
          <div className="flex shrink-0 gap-2">
            {scan.phase === "paused" ? (
              <Button icon={<Play20Regular />} onClick={() => api.resumeScan()}>
                Sürdür
              </Button>
            ) : (
              <Button icon={<Pause20Regular />} onClick={() => api.pauseScan()} disabled={scan.phase === "cancelling"}>
                Duraklat
              </Button>
            )}
            <Button variant="subtle" icon={<Dismiss20Regular />} onClick={() => api.cancelScan()} disabled={scan.phase === "cancelling"}>
              Durdur
            </Button>
          </div>
        )}
      </div>

      {live && (
        <div className="mt-3">
          <ProgressBar indeterminate={scan.phase !== "paused"} value={0} />
          <p className="selectable mt-1.5 truncate text-[12px] text-ink-3" title={p?.current}>
            {p?.current ? middleEllipsis(p.current, 140) : " "}
          </p>
        </div>
      )}

      {!live && s && (s.flags & NodeFlags.PARTIAL_BELOW || !s.hardlinkDetection) ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {s.flags & NodeFlags.PARTIAL_BELOW ? (
            <div className="flex items-center gap-2 rounded-lg bg-warn-soft px-3 py-1.5 text-[13px]">
              <Warning16Filled className="text-warn" />
              <span>Bazı klasörlere erişilemedi; bu klasörlerin boyutları toplama dahil değil.</span>
              {!isAdmin && (
                <Button size="sm" variant="subtle" icon={<ShieldKeyhole20Regular />} onClick={restartAdmin}>
                  Yönetici olarak yeniden başlat
                </Button>
              )}
            </div>
          ) : null}
          {!s.hardlinkDetection && (
            <div className="flex items-center gap-2 rounded-lg bg-hover px-3 py-1.5 text-[13px] text-ink-2">
              <Info16Regular />
              Bu sürücüde sabit bağlantı denetimi yapılamıyor (NTFS/ReFS değil ya da ağ sürücüsü).
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
