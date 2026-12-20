import { useMemo, useRef, useState } from "react";
import { create } from "zustand";
import {
  CheckmarkCircle20Filled,
  Delete20Regular,
  Document20Regular,
  ErrorCircle20Regular,
  Folder20Filled,
  LockClosed16Regular,
  ShieldKeyhole20Regular,
  Warning16Filled,
} from "@fluentui/react-icons";
import { Dialog } from "../components/Dialog";
import { Badge, Button, Checkbox, Spinner } from "../components/ui";
import { api, errorText } from "../lib/api";
import { formatBytes, formatCount, middleEllipsis } from "../lib/format";
import type { DeleteResult, DeleteSummary } from "../lib/types";
import { toast, useApp } from "../store";

/**
 * Silme akışı (plan §2.3):
 *   1. adım — silinecekler özeti (liste, kategoriler, uyarılar, reddedilenler). Varsayılan odak "Vazgeç".
 *   2. adım — "geri alınamaz" son onayı; onay kutusu işaretlenmeden düğme etkin değil, Enter tetiklemez.
 *   3. adım — sonuç özeti (silinen, boşalan alan, başarısız olanlar ve kilitleyen programlar).
 * Arka uç, iki onay da verilmeden ve jeton geçerliyken silmez; korumalı yollar her adımda yeniden denetlenir.
 */

type Step = "summary" | "confirm" | "running" | "result";

interface FlowState {
  open: boolean;
  step: Step;
  summary: DeleteSummary | null;
  result: DeleteResult | null;
  error: string | null;
  onDone?: (r: DeleteResult, s: DeleteSummary) => void;
}

const useFlow = create<FlowState>(() => ({ open: false, step: "summary", summary: null, result: null, error: null }));

/** Hazırlanmış bir silme planıyla akışı başlatır. */
export function openDeleteFlow(summary: DeleteSummary, onDone?: (r: DeleteResult, s: DeleteSummary) => void) {
  useFlow.setState({ open: true, step: "summary", summary, result: null, error: null, onDone });
}

/** prepare çağrısını yapıp akışı açar; hazırlık hatalarını bildirir. */
export async function startDelete(
  prepare: () => Promise<DeleteSummary>,
  onDone?: (r: DeleteResult, s: DeleteSummary) => void,
): Promise<boolean> {
  try {
    const s = await prepare();
    if (s.items.length === 0 && s.refused.length > 0) {
      toast({
        kind: "warning",
        title: "Seçilen öğeler silinemez",
        detail: s.refused.slice(0, 2).map((r) => `${r.path}: ${r.reason}`).join("\n"),
      });
      await api.cancelDelete(s.token).catch(() => {});
      return false;
    }
    openDeleteFlow(s, onDone);
    return true;
  } catch (e) {
    toast({ kind: "error", title: "Silme hazırlanamadı", detail: errorText(e) });
    return false;
  }
}

const CATEGORY_LABEL: Record<string, string> = {
  temp: "Geçici dosyalar",
  appcache: "Uygulama önbellekleri",
  browser: "Tarayıcı önbellekleri",
  logs: "Günlük ve hata raporları",
  wucache: "Windows Update önbelleği",
  leftovers: "Kaldırılmış uygulama artıkları",
  recyclebin: "Geri Dönüşüm Kutusu",
  duplicates: "Yinelenen dosyalar",
};
export const categoryLabel = (c: string | null | undefined) => (c ? CATEGORY_LABEL[c] ?? c : "Seçilen öğeler");

const LIST_LIMIT = 300;

/** Arka uçtaki `known_warning` ile aynı önek: kırmızı (silinmemesi önerilen) klasör. */
const isKeepWarning = (t: string) => t.startsWith("Silinmemesi önerilir");

export function DeleteFlowHost() {
  const st = useFlow();
  const bumpRevision = useApp((s) => s.bumpRevision);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);

  const s = st.summary;
  const bin = useMemo(() => s?.items.find((it) => it.path === "::RecycleBin::"), [s]);
  const permanent = s?.mode !== "recycleBin" || (!!bin && s.items.length === 1);
  const mixed = !!bin && !permanent;
  const irreversible = permanent || mixed;
  const itemCount = s?.items.length ?? 0;

  const groups = useMemo(() => {
    const m = new Map<string, { size: number; count: number }>();
    for (const it of s?.items ?? []) {
      const k = it.category ?? "";
      const g = m.get(k) ?? { size: 0, count: 0 };
      g.size += it.size;
      g.count += it.isDir ? it.files : 1;
      m.set(k, g);
    }
    return [...m.entries()].sort((a, b) => b[1].size - a[1].size);
  }, [s]);

  // "Silinmemesi önerilir" uyarısı taşıyanlar en üstte
  const warnings = useMemo(() => {
    const list = (s?.items ?? []).filter((i) => i.warnings.length > 0);
    const keep = (i: { warnings: string[] }) => (i.warnings.some(isKeepWarning) ? 0 : 1);
    return list.sort((a, b) => keep(a) - keep(b));
  }, [s]);

  function close() {
    if (st.step === "running") return;
    if (s && st.step !== "result") api.cancelDelete(s.token).catch(() => {});
    setAck(false);
    useFlow.setState({ open: false });
  }

  async function toConfirm() {
    if (!s) return;
    setBusy(true);
    try {
      await api.confirmDeleteFirst(s.token);
      setAck(false);
      useFlow.setState({ step: "confirm", error: null });
    } catch (e) {
      useFlow.setState({ error: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function execute() {
    if (!s || !ack) return;
    useFlow.setState({ step: "running", error: null });
    try {
      const r = await api.executeDelete(s.token, true);
      useFlow.setState({ step: "result", result: r });
      bumpRevision();
      st.onDone?.(r, s);
      // Ağaç güncellendikten sonra üst bilgiyi de aynı taramadan yenile.
      const { scan } = useApp.getState();
      if (scan.summary) {
        api.scanSummary().then((summary) => {
          const current = useApp.getState();
          if (summary && summary.scanId === current.scan.scanId && current.scan.revision === scan.revision) {
            current.patchScan({ summary });
          }
        }).catch(() => toast({ kind: "warning", title: "Tarama özeti güncellenemedi" }));
      }
    } catch (e) {
      useFlow.setState({ step: "confirm", error: errorText(e) });
    }
  }

  if (!s) return null;

  const totalFilesText = `${formatCount(s.totalFiles)} dosya${s.totalDirs ? `, ${formatCount(s.totalDirs)} klasör` : ""}`;

  // ----------------------------------------------------------- 1. adım
  if (st.step === "summary") {
    return (
      <Dialog
        open={st.open}
        onClose={close}
        width={640}
        initialFocus={cancelRef}
        title={mixed ? "Temizliği gözden geçirin" : permanent ? "Silinecekleri gözden geçirin" : "Geri Dönüşüm Kutusu'na taşınacaklar"}
        footer={
          <>
            <span className="mr-auto text-[13px] text-ink-3">1 / 2 · Onay 2 dakika geçerlidir</span>
            <Button ref={cancelRef} onClick={close}>
              Vazgeç
            </Button>
            <Button variant="primary" onClick={toConfirm} busy={busy} disabled={itemCount === 0}>
              Devam et
            </Button>
          </>
        }
      >
        <div className="flex items-end justify-between gap-4 rounded-lg bg-sunken px-4 py-3.5">
          <div>
            <p className="text-[13px] text-ink-2">{mixed ? "Toplam seçim" : permanent ? "Kalıcı olarak silinecek" : "Taşınacak"}</p>
            <p className="num font-display text-[28px] leading-9 font-semibold">{formatBytes(s.totalSize)}</p>
          </div>
          <p className="num pb-1 text-right text-sm text-ink-2">
            {formatCount(itemCount)} seçili öğe
            <br />
            {totalFilesText}
          </p>
        </div>

        {groups.length > 1 && (
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
            {groups.map(([k, g]) => (
              <li key={k} className="flex items-center justify-between px-3.5 py-2 text-sm">
                <span>{categoryLabel(k || null)}</span>
                <span className="num text-ink-2">
                  {formatCount(g.count)} dosya · <span className="font-medium text-ink">{formatBytes(g.size)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}

        {warnings.length > 0 && (
          <div className="mt-4 rounded-lg border border-warn/30 bg-warn-soft px-3.5 py-3 text-[13px]">
            <p className="flex items-center gap-1.5 font-semibold text-warn">
              <Warning16Filled /> Dikkat edilmesi gerekenler
            </p>
            <ul className="mt-1.5 space-y-1 text-ink">
              {warnings.slice(0, 6).map((w) => (
                <li key={w.path}>
                  <span className="font-medium">{middleEllipsis(w.path, 60)}</span>
                  {" — "}
                  {w.warnings.map((t, i) => (
                    <span key={i} className={isKeepWarning(t) ? "font-medium text-danger" : "text-ink-2"}>
                      {i > 0 && " "}
                      {t}
                    </span>
                  ))}
                </li>
              ))}
              {warnings.length > 6 && <li className="text-ink-2">ve {warnings.length - 6} öğe daha</li>}
            </ul>
          </div>
        )}

        {s.refused.length > 0 && (
          <div className="mt-4 rounded-lg border border-line px-3.5 py-3 text-[13px]">
            <p className="flex items-center gap-1.5 font-semibold">
              <ShieldKeyhole20Regular className="text-accent" /> Korunduğu için silinmeyecek ({formatCount(s.refused.length)})
            </p>
            <ul className="mt-1.5 space-y-1">
              {s.refused.slice(0, 5).map((r) => (
                <li key={r.path} className="text-ink-2">
                  <span className="text-ink">{middleEllipsis(r.path, 56)}</span> — {r.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {bin && (
          <p className="mt-3 rounded-lg bg-danger-soft px-4 py-3 font-medium text-danger">
            Tüm sürücülerdeki Geri Dönüşüm Kutusu kalıcı olarak boşaltılacak ({formatBytes(bin.size)}).
            {mixed && " Diğer öğeler daha sonra kutuya taşınacak."}
          </p>
        )}
        <h3 className="mt-5 mb-2 text-[13px] font-semibold text-ink-2">Öğeler</h3>
        <ul className="max-h-[240px] overflow-auto rounded-lg border border-line">
          {s.items.slice(0, LIST_LIMIT).map((it) => (
            <li key={it.path} className="flex items-center gap-2.5 border-b border-line px-3 py-1.5 text-[13px] last:border-b-0">
              <span className="text-[18px] text-ink-3">{it.isDir ? <Folder20Filled className="text-accent/70" /> : <Document20Regular />}</span>
              <span className="selectable min-w-0 flex-1 truncate" title={it.path}>
                {it.path === "::RecycleBin::" ? "Geri Dönüşüm Kutusu (tüm sürücüler)" : it.path}
              </span>
              {it.isDir && <span className="num shrink-0 text-ink-3">{formatCount(it.files)} dosya</span>}
              <span className="num w-20 shrink-0 text-right font-medium">{formatBytes(it.size)}</span>
            </li>
          ))}
          {s.items.length > LIST_LIMIT && (
            <li className="px-3 py-2 text-[13px] text-ink-2">ve {formatCount(s.items.length - LIST_LIMIT)} öğe daha (toplama dahil)</li>
          )}
        </ul>
        {st.error && <p className="mt-3 text-sm text-danger">{st.error}</p>}
      </Dialog>
    );
  }

  // ----------------------------------------------------------- 2. adım
  if (st.step === "confirm" || st.step === "running") {
    const running = st.step === "running";
    return (
      <Dialog
        open={st.open}
        onClose={close}
        width={520}
        initialFocus={cancelRef}
        closeOnEscape={!running}
        tone={irreversible ? "danger" : "default"}
        title={irreversible ? "Son onay" : "Taşımayı onaylayın"}
        footer={
          <>
            <span className="mr-auto text-[13px] text-ink-3">2 / 2</span>
            <Button ref={cancelRef} onClick={close} disabled={running}>
              Vazgeç
            </Button>
            <Button
              variant={irreversible ? "danger" : "primary"}
              icon={<Delete20Regular />}
              disabled={!ack}
              busy={running}
              // Enter ile tetiklenmez: yalnızca tıklama ya da Boşluk tuşu
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
              onClick={execute}
            >
              {mixed ? "Kutuyu boşalt ve taşı" : permanent ? "Kalıcı olarak sil" : "Geri Dönüşüm Kutusu'na taşı"}
            </Button>
          </>
        }
      >
        <div className={irreversible ? "rounded-lg border border-danger/35 bg-danger-soft px-4 py-3.5" : "rounded-lg bg-sunken px-4 py-3.5"}>
          <p className={irreversible ? "text-[15px] leading-6 font-semibold text-danger" : "text-[15px] leading-6 font-semibold"}>
            {mixed && bin
              ? `Önce tüm sürücülerin kutuları boşaltılacak (${formatBytes(bin.size)}). Bu işlem geri alınamaz.`
              : permanent
              ? `${formatCount(itemCount)} öğe, ${formatBytes(s.totalSize)} kalıcı olarak silinecek. Bu işlem geri alınamaz.`
              : `${formatCount(itemCount)} öğe, ${formatBytes(s.totalSize)} Geri Dönüşüm Kutusu'na taşınacak.`}
          </p>
          <p className="mt-1 text-[13px] text-ink-2">
            {mixed && bin
              ? `Ardından kalan ${formatCount(itemCount - 1)} öğe (${formatBytes(s.totalSize - bin.size)}) kutuya taşınacak.`
              : permanent
              ? "Silinen dosyalar Geri Dönüşüm Kutusu'na gitmez ve DiskPilot ile geri getirilemez."
              : "Taşınan öğeleri Geri Dönüşüm Kutusu'ndan geri yükleyebilirsiniz; alan, kutu boşaltılınca açılır."}
          </p>
        </div>
        <div className="mt-4">
          <Checkbox
            checked={ack}
            onChange={setAck}
            disabled={running}
            label={irreversible ? "Geri alınamayacağını anlıyorum" : "Bu öğelerin taşınacağını anlıyorum"}
          />
        </div>
        {running && (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-2">
            <Spinner /> {mixed ? "Temizleniyor…" : permanent ? "Siliniyor…" : "Taşınıyor…"} Bu pencere iş bitince sonucu gösterecek.
          </p>
        )}
        {st.error && <p className="mt-3 text-sm text-danger">{st.error}</p>}
      </Dialog>
    );
  }

  // ----------------------------------------------------------- sonuç
  const r = st.result!;
  const ok = r.failures.length === 0;
  return (
    <Dialog
      open={st.open}
      onClose={close}
      width={560}
      title={ok ? (mixed ? "Temizlik tamamlandı" : permanent ? "Silme tamamlandı" : "Taşıma tamamlandı") : "Bazı öğeler silinemedi"}
      footer={
        <Button variant="primary" onClick={close} autoFocus>
          Kapat
        </Button>
      }
    >
      <div className="flex items-start gap-3 rounded-lg bg-sunken px-4 py-3.5">
        <span className="mt-0.5 text-[22px]">{ok ? <CheckmarkCircle20Filled className="text-ok" /> : <ErrorCircle20Regular className="text-warn" />}</span>
        <dl className="num grid flex-1 grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          <dt className="text-ink-2">{mixed ? "İşlenen" : permanent ? "Silinen" : "Taşınan"}</dt>
          <dd className="font-medium">
            {formatCount(r.deletedFiles)} dosya{r.deletedDirs ? `, ${formatCount(r.deletedDirs)} klasör` : ""} · {formatBytes(r.deletedBytes)}
          </dd>
          {r.freedBytes != null && (
            <>
              <dt className="text-ink-2">Boşalan alan</dt>
              <dd className="font-medium">{formatBytes(Math.max(0, r.freedBytes))}</dd>
            </>
          )}
          {r.failures.length > 0 && (
            <>
              <dt className="text-ink-2">Başarısız</dt>
              <dd className="font-medium text-danger">{formatCount(r.failures.length)} öğe</dd>
            </>
          )}
        </dl>
      </div>
      {r.failures.length > 0 && (
        <ul className="mt-4 max-h-[260px] space-y-1.5 overflow-auto">
          {r.failures.slice(0, 200).map((f) => (
            <li key={f.path} className="rounded-lg border border-line px-3 py-2 text-[13px]">
              <p className="selectable truncate font-medium" title={f.path}>
                {f.path}
              </p>
              <p className="text-ink-2">{f.reason}</p>
              {f.lockedBy.length > 0 && (
                <p className="mt-1 flex flex-wrap items-center gap-1.5">
                  <LockClosed16Regular className="text-ink-3" />
                  {f.lockedBy.map((p) => (
                    <Badge key={p} tone="warn">
                      {p}
                    </Badge>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {r.failures.some((f) => f.lockedBy.length > 0) && (
        <p className="mt-3 text-[13px] text-ink-2">Kullanımdaki dosyalar için ilgili programı kapatıp yeniden deneyebilirsiniz.</p>
      )}
    </Dialog>
  );
}
