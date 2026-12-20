import { ArrowRight20Regular, Broom24Regular, DocumentCopy20Regular, Folder20Regular, Recycle20Regular } from "@fluentui/react-icons";
import { Panel } from "../components/ui";
import { useCleanupStatus } from "../features/cleanupSummary";
import { formatBytes, formatCount, middleEllipsis } from "../lib/format";
import { useRootFolders } from "../lib/useRootFolders";
import { useApp } from "../store";

export function SessionOverview() {
  const { running, found } = useCleanupStatus();
  const scan = useApp((s) => s.scan);
  const system = useApp((s) => s.system);
  const show = useApp((s) => s.showExplorer);
  const setPage = useApp((s) => s.setPage);
  const folders = useRootFolders();
  const progress = scan.phase === "paused" ? "Duraklatıldı" : scan.phase === "cancelling" ? "Durduruluyor…" : "Taranıyor…";
  const ready = scan.scanId != null && scan.phase !== "error";

  return (
    <div className="mt-5 grid grid-cols-[1.2fr_1fr_1fr] gap-5">
      <Panel className="flex min-w-0 flex-col p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold tracking-tight">Son tarama</h2>
          {ready && (
            <button className="flex items-center gap-1 rounded text-[13px] font-medium text-accent hover:underline" onClick={() => show(0, "flow")}>
              Akış’ı aç <ArrowRight20Regular />
            </button>
          )}
        </div>
        {ready ? (
          <>
            <p title={scan.root ?? ""} className="mt-1 truncate text-[13px] text-ink-2">{middleEllipsis(scan.root ?? "", 44)}</p>
            {!scan.summary ? (
              <p className="my-auto text-sm text-ink-2">{progress} {scan.progress && formatCount(scan.progress.files) + " dosya"}</p>
            ) : (
              <div className="mt-3">
                {scan.phase === "cancelled" && <p className="text-xs text-warn">Tarama durduruldu, sonuçlar eksik.</p>}
                {folders?.dirs.slice(0, 3).map((folder) => (
                  <button
                    key={folder.id}
                    title={folder.path}
                    onClick={() => show(folder.id, "flow")}
                    className="flex h-9 w-full items-center gap-2 rounded-lg px-1.5 text-[13px] hover:bg-hover"
                  >
                    <Folder20Regular className="shrink-0 text-accent" />
                    <span className="flex-1 truncate text-left">{folder.name}</span>
                    <span className="num font-semibold">{formatBytes(folder.size)}</span>
                  </button>
                ))}
                {!folders?.dirs.length && <p className="text-ink-2">{folders?.error || (folders ? "Boyutu ölçülen alt klasör yok." : "Klasörler okunuyor…")}</p>}
              </div>
            )}
          </>
        ) : (
          <div className="my-auto flex items-start gap-3 py-4">
            <Folder20Regular className="shrink-0 text-accent" />
            <p className="text-sm leading-6 text-ink-2">
              {scan.error || "Bir sürücüyü veya klasörü taradığınızda en büyük üç klasör burada görünür."}
            </p>
          </div>
        )}
      </Panel>
      <button
        className="group relative flex min-h-[200px] flex-col items-start overflow-hidden rounded-xl bg-linear-to-br from-[#7956dc] to-[#4d2ea6] p-5 text-left text-white shadow-[var(--shadow-card)] hover:brightness-105"
        onClick={() => setPage("cleanup")}
      >
        <span className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight"><Broom24Regular /> Akıllı temizlik</span>
        {running || found == null ? (
          <span className="my-auto py-3 text-sm leading-6 text-white/90">{running ? "Temizlik taraması sürüyor…" : "Önbellekleri, günlükleri ve geçici dosyaları inceleyin."}</span>
        ) : (
          <span className="my-auto py-2"><strong className="num block font-display text-3xl tracking-tight">{formatBytes(found)}</strong>Son taramada bulunan alan</span>
        )}
        <span className="flex w-full items-center justify-between border-t border-white/25 pt-3 text-sm font-semibold">
          {running ? "Taramaya dön" : found == null ? "Temizliği aç" : "Sonuçları incele"}
          <ArrowRight20Regular className="transition-transform group-hover:translate-x-1" />
        </span>
      </button>
      <div className="grid grid-rows-2 gap-4">
        <button className="glass-card rim flex items-center gap-3 rounded-xl p-4 text-left hover:text-accent" onClick={() => setPage("duplicates")}>
          <DocumentCopy20Regular className="shrink-0 text-accent" />
          <span><span className="block font-semibold">Yinelenen dosyalar</span>
            <span className="mt-1 block text-[13px] text-ink-2">Aynı içeriğe sahip dosyaları bulun.</span></span>
        </button>
        <Panel className="flex items-center gap-3 p-4">
          <Recycle20Regular className="shrink-0 text-accent" />
          <div><h2 className="font-semibold">Geri Dönüşüm Kutusu</h2>
            <p className="num mt-1 text-[13px] text-ink-2">
              {system ? (system.recycleBinItems ? `${formatCount(system.recycleBinItems)} öğe · ${formatBytes(system.recycleBinSize)}` : "Boş") : "—"}
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
