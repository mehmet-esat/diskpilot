import { open } from "@tauri-apps/plugin-dialog";
import { api, errorText, events } from "./api";
import { toast, useApp } from "../store";

export async function pickFolder() {
  try {
    const dir = await open({ directory: true, multiple: false, title: "Taranacak klasörü seçin" });
    if (typeof dir === "string") await beginScan(dir);
  } catch (e) {
    toast({ kind: "error", title: "Klasör seçilemedi", detail: errorText(e) });
  }
}

/** Taramayı başlatır ve Depolama gezginine geçer. */
export async function beginScan(path: string) {
  const st = useApp.getState();
  try {
    const r = await api.startScan(path);
    st.patchScan({ scanId: r.scanId, root: r.root, phase: "running", progress: null, summary: null, error: null });
    st.showExplorer(0, "flow");
  } catch (e) {
    toast({ kind: "error", title: "Tarama başlatılamadı", detail: errorText(e) });
  }
}

let installed = false;

/** Arka uç olaylarını uygulama durumuna bağlar (bir kez). */
export function installScanListeners() {
  if (installed) return;
  installed = true;
  events.scanProgress((p) => {
    const s = useApp.getState();
    if (p.scanId !== s.scan.scanId) return;
    // Bitiş olayından sonra gelebilecek gecikmiş ilerleme olaylarını yok say
    if (s.scan.phase === "done" || s.scan.phase === "cancelled" || s.scan.phase === "error") return;
    s.patchScan({
      progress: p,
      phase: p.state === "paused" ? "paused" : p.state === "cancelling" ? "cancelling" : "running",
    });
  });
  events.scanDone(async (d) => {
    const s = useApp.getState();
    if (d.scanId !== s.scan.scanId) return;
    let summary = null;
    try {
      summary = await api.scanSummary();
    } catch {
      /* özet alınamazsa aşağıda hata gösterilir */
    }
    if (useApp.getState().scan.scanId !== d.scanId) return;
    const phase = d.error ? "error" : d.cancelled ? "cancelled" : "done";
    useApp.getState().patchScan({ phase, summary, error: d.error });
    useApp.getState().bumpRevision();
    if (d.error) toast({ kind: "error", title: "Tarama tamamlanamadı", detail: d.error });
  });
}
