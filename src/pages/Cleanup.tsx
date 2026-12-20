import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Apps20Regular,
  ArrowClockwise20Regular,
  Box20Regular,
  Broom24Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  DocumentText20Regular,
  Globe20Regular,
  LockClosed16Regular,
  Recycle20Regular,
  ShieldKeyhole20Regular,
  Sparkle20Regular,
  Archive20Regular,
  Warning16Filled,
  Info16Regular,
} from "@fluentui/react-icons";
import { AnimatePresence, motion } from "motion/react";
import { Badge, Button, Checkbox, cx, EmptyState, Panel, ProgressBar, Spinner } from "../components/ui";
import { Dialog } from "../components/Dialog";
import { api, errorText } from "../lib/api";
import { formatBytes, formatCount, formatDate, formatRelative, splitBytes } from "../lib/format";
import type { CleanupFile, CleanupScanResult, Leftover } from "../lib/types";
import { summarizeCleanup, useCleanupStatus, type CleanupChoices } from "../features/cleanupSummary";
import { categoryLabel, startDelete } from "../features/DeleteFlow";
import { toast, useApp } from "../store";
import { PageHeader } from "./PageHeader";

const ORDER = ["temp", "browser", "appcache", "logs", "wucache"];
/** Varsayılan seçili kategoriler. Windows Update önbelleği ve artıklar bilinçli olarak seçili gelmez. */
const DEFAULT_ON = new Set(["temp", "browser", "appcache", "logs"]);

const META: Record<string, { icon: ReactNode; desc: string }> = {
  temp: { icon: <DocumentText20Regular />, desc: "Programların işi bitince silmesi gereken geçici dosyalar. Son 24 saatte değişenler korunur." },
  browser: { icon: <Globe20Regular />, desc: "Tarayıcıların yeniden indirebileceği önbellek. Şifreler, çerezler, geçmiş ve yer imleri hedeflenmez." },
  appcache: { icon: <Apps20Regular />, desc: "Uygulamaların kendiliğinden yeniden oluşturduğu önbellek klasörleri." },
  logs: { icon: <Archive20Regular />, desc: "Hata raporları, çökme dökümleri ve eski sistem günlükleri." },
  wucache: { icon: <Box20Regular />, desc: "İndirilmiş Windows güncelleme dosyaları. Güncelleme sürerken temizlenmez." },
};

/** Sayfadan çıkıp dönünce sonuç ve seçimler kaybolmasın (uygulama açık kaldıkça). */
type Saved = CleanupChoices & { res: CleanupScanResult };
let saved: Saved | null = null;
/** Sayfadan çıkılırken süren tarama; dönünce sonucu beklenir. */
let pending: Promise<CleanupScanResult> | null = null;

export function Cleanup() {
  const deleteMode = useApp((s) => s.deleteMode);
  const [res, setRes] = useState<CleanupScanResult | null>(saved?.res ?? null);
  const [scanning, setScanning] = useState(pending !== null);
  const [cats, setCats] = useState<Set<string>>(saved?.cats ?? new Set());
  const [excludedRules, setExcludedRules] = useState<Set<string>>(saved?.excludedRules ?? new Set());
  const [excludedPaths, setExcludedPaths] = useState<Map<string, CleanupFile>>(saved?.excludedPaths ?? new Map());
  const [recycle, setRecycle] = useState(saved?.recycle ?? false);
  const [leftSel, setLeftSel] = useState<Set<string>>(saved?.leftSel ?? new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [files, setFiles] = useState<{ category: string; rule: string | null; title: string } | null>(null);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Seçim değiştikçe saklanır
  useEffect(() => {
    if (res) saved = { res, cats, excludedRules, excludedPaths, recycle, leftSel };
  }, [res, cats, excludedRules, excludedPaths, recycle, leftSel]);

  async function wait(p: Promise<CleanupScanResult>) {
    setScanning(true);
    try {
      const r = await p;
      // Varsayılan seçimler; sayfa bu sırada kapandıysa da saklanır, dönünce gösterilir
      const s: Saved = {
        res: r,
        cats: new Set(r.categories.filter((c) => DEFAULT_ON.has(c.id) && c.size > 0).map((c) => c.id)),
        excludedRules: new Set(r.categories.flatMap((c) => c.rules.filter((x) => x.defaultOff).map((x) => x.id))),
        excludedPaths: new Map(),
        // Kutuyu boşaltmak, taşıma modunda da kalıcıdır.
        recycle: false,
        // Güçlü kanıtlı kalıntılar seçili gelir; orta kanıtlılar kullanıcı seçmedikçe silinmez
        leftSel: new Set(r.leftovers.filter((l) => l.confidence === "high").map((l) => l.path)),
      };
      saved = s;
      useCleanupStatus.setState({ found: summarizeCleanup(r).available });
      if (mounted.current) {
        setRes(s.res);
        setCats(s.cats);
        setExcludedRules(s.excludedRules);
        setExcludedPaths(s.excludedPaths);
        setRecycle(s.recycle);
        setLeftSel(s.leftSel);
      }
    } catch (e) {
      toast({ kind: "error", title: "Temizlik taraması tamamlanamadı", detail: errorText(e) });
    } finally {
      if (pending === p) {
        pending = null;
        useCleanupStatus.setState({ running: false });
      }
      if (mounted.current) setScanning(false);
    }
  }

  // Sayfadan çıkılırken süren tarama varsa, dönüldüğünde onun sonucu beklenir
  useEffect(() => {
    if (pending) void wait(pending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run() {
    if (pending) return;
    useCleanupStatus.setState({ running: true });
    pending = api.cleanupScan();
    await wait(pending);
  }

  const categories = useMemo(
    () => (res ? [...res.categories].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)) : []),
    [res],
  );

  const totals = useMemo(() => res && summarizeCleanup(res, {
    cats, excludedRules, excludedPaths, recycle, leftSel,
  }), [res, cats, excludedRules, excludedPaths, recycle, leftSel]);

  async function clean() {
    if (!res || scanning || pending) return;
    await startDelete(
      () =>
        api.cleanupPrepare(
          {
            categories: [...cats],
            excludedRules: [...excludedRules],
            excludedPaths: [...excludedPaths.keys()],
            recycleBin: recycle && res.recycleBinItems > 0,
            leftovers: [...leftSel],
          },
          deleteMode,
        ),
      () => {
        // Sonuçlar arka uçta güncellendi; ekranı tazelemek için yeniden tara
        run();
      },
    );
  }

  if (!res || !totals) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader
          title="Akıllı temizlik"
          subtitle="Yalnızca belgelenmiş önbellek, geçici dosya ve günlük konumları taranır. Hiçbir şey siz onaylamadan silinmez."
        />
        <div className="flex flex-1 items-center justify-center pb-16">
          {scanning ? (
            <div className="w-[360px] text-center">
              <Spinner size={28} className="mx-auto text-accent" />
              <p className="mt-4 font-semibold">Temizlenebilir alanlar aranıyor…</p>
              <p className="mt-1 text-[13px] text-ink-2">Önbellek konumları ve kurulu uygulamalar listesi okunuyor.</p>
              <ProgressBar indeterminate className="mt-5" />
              <Button variant="subtle" className="mt-4" onClick={() => api.cleanupCancel()}>
                Durdur
              </Button>
            </div>
          ) : (
            <EmptyState
              icon={<Broom24Regular />}
              title="Temizlenebilir alanları bulun"
              body="Tarama sadece okur. Sonuçta neyin neden temizlenebileceğini, kaç dosya ve ne kadar yer olduğunu göreceksiniz."
              action={
                <Button variant="primary" size="lg" onClick={run}>
                  Taramayı başlat
                </Button>
              }
            />
          )}
        </div>
      </div>
    );
  }

  const { selected: total, available: totalAvailable, skippedRecent } = totals;
  const big = splitBytes(total);
  const selectedShare = totalAvailable ? (total / totalAvailable) * 100 : 0;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <PageHeader
        title="Akıllı temizlik"
        subtitle={scanning ? "Sonuçlar güncelleniyor…" : `${formatBytes(totalAvailable)} temizlenebilir alan bulundu. Dosyaları ve öneri nedenlerini inceleyin.`}
        actions={
          <>
            <ol aria-label="Temizlik adımları" className="mr-4 flex items-center gap-2 text-[13px]">
              <li className="rounded-full bg-ok-soft px-3 py-1.5 font-medium text-ok">{scanning ? "Taranıyor…" : "✓ Tarandı"}</li>
              <li aria-current="step" className="rounded-full bg-accent-soft px-3 py-1.5 font-semibold text-accent">2. İncele</li>
              <li className="text-ink-2">3. Onayla</li>
            </ol>
            <Button icon={<ArrowClockwise20Regular />} onClick={run} busy={scanning}>
              Yeniden tara
            </Button>
          </>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 pb-3">
        <div className="mb-4 flex items-center gap-6 rounded-xl border border-line bg-pane px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-accent">Seçili · {formatBytes(total)}</span>
              <span className="text-ink-2">Seçim dışında · {formatBytes(totalAvailable - total)}</span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
              <div className="fill-accent h-full rounded-full transition-[width]" style={{ width: `${selectedShare}%` }} />
            </div>
          </div>
          <span className="flex max-w-[36%] items-center gap-2 border-l border-line pl-5 text-[13px] text-ink-2">
            <LockClosed16Regular className="shrink-0 text-ok" />
            {skippedRecent ? `${formatCount(skippedRecent)} yeni dosya korundu.` : "Yeni dosyalar için süre sınırları uygulanır."}
          </span>
        </div>
        {!res.isAdmin && res.categories.some((c) => c.rules.some((r) => r.blocked?.startsWith("Yönetici"))) && (
          <div className="mb-4 flex items-center gap-3 rounded-lg bg-hover px-4 py-2.5 text-[13px]">
            <ShieldKeyhole20Regular className="shrink-0 text-[18px] text-accent" />
            <span className="flex-1 text-ink-2">Bazı sistem konumları (Windows geçici dosyaları, hata raporları, güncelleme önbelleği) yalnızca yönetici izniyle temizlenebilir.</span>
            <Button size="sm" onClick={() => api.restartAsAdmin().catch((e) => toast({ kind: "warning", title: "Yönetici olarak başlatılamadı", detail: errorText(e) }))}>
              Yönetici olarak yeniden başlat
            </Button>
          </div>
        )}

        <Panel className="divide-y divide-line overflow-hidden">
          {categories.map((c) => {
            const m = META[c.id] ?? { icon: <Sparkle20Regular />, desc: "" };
            const on = cats.has(c.id);
            const expanded = open === c.id;
            const usable = c.rules.filter((r) => !r.blocked);
            const selSize = totals.byCategory.get(c.id) ?? 0;
            return (
              <div key={c.id} className={cx(on && selSize > 0 && "bg-accent-soft")}>
                <div className="flex items-center gap-4 px-4 py-3.5">
                  <Checkbox
                    label={<span className="sr-only">{categoryLabel(c.id)}</span>}
                    checked={on}
                    indeterminate={on && selSize < c.size}
                    disabled={!usable.some((r) => r.size > 0)}
                    onChange={(v) => {
                      const n = new Set(cats);
                      v ? n.add(c.id) : n.delete(c.id);
                      setCats(n);
                    }}
                  />
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-[20px] text-accent">{m.icon}</span>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(expanded ? null : c.id)} aria-expanded={expanded}>
                    <span className="flex items-center gap-2">
                      <span className="font-semibold">{categoryLabel(c.id)}</span>
                      {c.id === "wucache" && <Badge>Seçili gelmez</Badge>}
                    </span>
                    <span className="block truncate text-[13px] text-ink-2">{m.desc}</span>
                  </button>
                  <span className="num w-28 shrink-0 text-right">
                    <span className="block font-semibold">{formatBytes(on ? selSize : c.size)}</span>
                    <span className="block text-[12px] text-ink-3">{formatCount(c.count)} dosya</span>
                  </span>
                  <button
                    onClick={() => setOpen(expanded ? null : c.id)}
                    aria-label={expanded ? "Ayrıntıları gizle" : "Ayrıntıları göster"}
                    className="rounded p-1.5 text-ink-3 hover:bg-hover hover:text-ink"
                  >
                    {expanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                  </button>
                </div>
                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
                      <ul className="mx-4 mb-4 divide-y divide-line rounded-lg border border-line bg-sunken">
                        {c.rules.map((r) => (
                          <li key={r.id} className="flex items-start gap-3 px-3.5 py-3">
                            <Checkbox
                              className="mt-0.5"
                              label={<span className="sr-only">{r.app}</span>}
                              indeterminate={on && !r.blocked && !excludedRules.has(r.id) && (totals.byRule.get(r.id) ?? 0) < r.size}
                              checked={on && !excludedRules.has(r.id) && !r.blocked}
                              disabled={!on || !!r.blocked || r.size === 0}
                              onChange={(v) => {
                                const n = new Set(excludedRules);
                                v ? n.delete(r.id) : n.add(r.id);
                                setExcludedRules(n);
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="flex items-center gap-2 text-sm font-medium">
                                {r.app}
                                {r.defaultOff && !r.blocked && <Badge>Seçili gelmez</Badge>}
                                {r.blocked && (
                                  <Badge tone="warn" icon={<LockClosed16Regular />}>
                                    Şu an temizlenemez
                                  </Badge>
                                )}
                              </p>
                              {r.blocked && <p className="mt-0.5 text-[13px] text-warn">{r.blocked}</p>}
                              <p className="mt-0.5 text-[13px] text-ink-2">{r.rationale}</p>
                              <p className="mt-0.5 text-[12px] text-ink-3">Dayanak: {r.reference}</p>
                              {r.skippedRecent > 0 && (
                                <p className="mt-0.5 text-[12px] text-ink-3">{formatCount(r.skippedRecent)} yeni dosya güvenlik için atlandı.</p>
                              )}
                            </div>
                            <div className="num shrink-0 text-right text-[13px]">
                              <p className="font-medium">{formatBytes(totals.byRule.get(r.id) ?? r.size)}</p>
                              <p className="text-ink-3">{formatCount(r.count)} dosya</p>
                              {r.count > 0 && (
                                <button
                                  className="mt-1 text-[12px] font-medium text-accent hover:underline"
                                  onClick={() => setFiles({ category: c.id, rule: r.id, title: r.app })}
                                >
                                  Dosyaları gör
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}

          <div className="flex items-center gap-4 px-4 py-3.5">
            <Checkbox label={<span className="sr-only">Geri Dönüşüm Kutusu’nu boşalt</span>} checked={recycle && res.recycleBinItems > 0} disabled={res.recycleBinItems === 0} onChange={setRecycle} />
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-[20px] text-accent">
              <Recycle20Regular />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Geri Dönüşüm Kutusu</p>
              <p className="truncate text-[13px] text-ink-2">
                {res.recycleBinItems > 0 ? "Tüm sürücülerdeki mevcut öğeler kalıcı olarak silinir." : "Geri Dönüşüm Kutusu boş."}
              </p>
            </div>
            <span className="num w-28 shrink-0 text-right">
              <span className="block font-semibold">{formatBytes(res.recycleBinSize)}</span>
              <span className="block text-[12px] text-ink-3">{formatCount(res.recycleBinItems)} öğe</span>
            </span>
            <span className="w-[30px]" />
          </div>
        </Panel>

        <Leftovers items={res.leftovers} selected={leftSel} onChange={setLeftSel} />
      </div>

      {/* Alt eylem çubuğu */}
      <div className="shrink-0 px-8 pt-2 pb-1">
        <div className="flex items-center gap-4 glass-card rim rounded-[22px] px-5 py-3">
          <div className="flex-1">
            <p className="text-[13px] text-ink-2">Seçilenler</p>
            <p aria-live="polite" aria-atomic="true" className="num font-display text-[22px] leading-7 font-semibold">
              {big.value} <span className="text-[15px] font-medium text-ink-2">{big.unit}</span>
            </p>
          </div>
          <div className="max-w-[54ch] text-[13px] text-ink-2">
            <p>{deleteMode === "recycleBin"
              ? "Dosyalar kutuya taşınır. Alan, kutu boşaltılınca açılır."
              : "Kalıcı silme için iki onay gerekir. Önce özeti inceleyin."}</p>
            {recycle && <p className="font-semibold text-danger">Kutudaki mevcut öğeler kalıcı olarak silinecek.</p>}
          </div>
          <Button variant="primary" size="lg" disabled={scanning || total === 0} onClick={clean}>
            Seçimi gözden geçir
          </Button>
        </div>
      </div>

      {files && (
        <FilesDialog
          {...files}
          excluded={excludedPaths}
          onToggle={(file, on) => {
            const n = new Map(excludedPaths);
            const path = file.path.toLowerCase();
            on ? n.delete(path) : n.set(path, file);
            setExcludedPaths(n);
          }}
          onClose={() => setFiles(null)}
        />
      )}
    </div>
  );
}

function Leftovers({ items, selected, onChange }: { items: Leftover[]; selected: Set<string>; onChange: (s: Set<string>) => void }) {
  return (
    <section className="mt-8">
      <h2 className="font-display text-[17px] leading-6 font-semibold">Kaldırılmış uygulama artıkları</h2>
      <p className="mt-1 max-w-[80ch] text-[13px] text-ink-2">
        Kaldırılmış programlardan kalan ve artık hiçbir programın kullanmadığı klasörler. Güçlü kanıtlı olanlar seçili gelir; orta kanıtlılar
        (oyun kaydı, taşınabilir program ya da yakın zamanda kullanılmış olabilir) siz seçmedikçe silinmez. Her birinin kanıtı altında yazar.
      </p>
      {items.length === 0 ? (
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-hover px-4 py-3 text-[13px] text-ink-2">
          <Info16Regular /> Kanıtlanabilir bir artık klasör bulunamadı.
        </div>
      ) : (
        <Panel className="mt-3 divide-y divide-line">
          {items.map((l) => (
            <div key={l.path} className="flex items-start gap-4 px-4 py-3">
              <Checkbox
                className="mt-0.5"
                checked={selected.has(l.path)}
                onChange={(v) => {
                  const n = new Set(selected);
                  v ? n.add(l.path) : n.delete(l.path);
                  onChange(n);
                }}
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2">
                  <span className="selectable truncate text-sm font-medium" title={l.path}>
                    {l.path}
                  </span>
                  <Badge tone={l.confidence === "high" ? "ok" : "warn"}>{l.confidence === "high" ? "Güçlü kanıt" : "Orta kanıt"}</Badge>
                  {l.confidence !== "high" && <Badge>Seçili gelmez</Badge>}
                </p>
                <ul className="mt-1 space-y-0.5 text-[12px] text-ink-2">
                  {l.evidence.map((e) => (
                    <li key={e}>• {e}</li>
                  ))}
                </ul>
                <p className="mt-1 text-[12px] text-ink-3">Son değişiklik: {formatDate(l.newestMtime)} ({formatRelative(l.newestMtime)})</p>
              </div>
              <span className="num w-28 shrink-0 text-right">
                <span className="block font-semibold">{formatBytes(l.size)}</span>
                <span className="block text-[12px] text-ink-3">{formatCount(l.files)} dosya</span>
              </span>
            </div>
          ))}
        </Panel>
      )}
    </section>
  );
}

const PAGE = 200;

function FilesDialog({
  category,
  rule,
  title,
  excluded,
  onToggle,
  onClose,
}: {
  category: string;
  rule: string | null;
  title: string;
  excluded: Map<string, CleanupFile>;
  onToggle: (file: CleanupFile, on: boolean) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<CleanupFile[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  async function load(offset: number) {
    setLoading(true);
    try {
      const p = await api.cleanupFiles(category, rule, offset, PAGE);
      setTotal(p.total);
      setItems((prev) => (offset === 0 ? p.items : [...(prev ?? []), ...p.items]));
    } catch (e) {
      if (!offset) setItems([]);
      toast({ kind: "error", title: "Dosyalar okunamadı", detail: errorText(e) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, rule]);

  return (
    <Dialog
      open
      onClose={onClose}
      width={720}
      title={`${title}: temizlenecek dosyalar`}
      footer={
        <Button variant="primary" onClick={onClose}>
          Tamam
        </Button>
      }
    >
      <p className="mb-3 text-[13px] text-ink-2">
        En büyükten küçüğe {formatCount(total)} dosya. İşaretini kaldırdığınız dosyalar temizlenmez.
      </p>
      {items === null ? (
        <div className="flex h-32 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <ul className="max-h-[440px] overflow-auto rounded-lg border border-line">
          {items.map((f) => {
            const on = !excluded.has(f.path.toLowerCase());
            return (
              <li key={f.path} className={cx("flex items-center gap-3 border-b border-line px-3 py-1.5 last:border-b-0", !on && "opacity-60")}>
                <Checkbox label={<span className="sr-only">{f.path}</span>} checked={on} onChange={(v) => onToggle(f, v)} />
                <span className="selectable min-w-0 flex-1 truncate text-[13px]" title={f.path}>
                  {f.path}
                </span>
                <span className="num shrink-0 text-[12px] text-ink-3">{formatDate(f.mtime)}</span>
                <span className="num w-20 shrink-0 text-right text-[13px] font-medium">{formatBytes(f.size)}</span>
              </li>
            );
          })}
          {items.length < total && (
            <li className="p-2 text-center">
              <Button size="sm" variant="subtle" busy={loading} onClick={() => load(items.length)}>
                {formatCount(Math.min(PAGE, total - items.length))} dosya daha göster
              </Button>
            </li>
          )}
        </ul>
      )}
      {excluded.size > 0 && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-ink-2">
          <Warning16Filled className="text-warn" /> Hariç tuttuğunuz dosyalar seçili toplamdan düşüldü.
        </p>
      )}
    </Dialog>
  );
}
