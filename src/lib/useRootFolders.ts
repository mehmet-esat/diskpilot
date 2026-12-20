import { useEffect, useState } from "react";
import { api, errorText } from "./api";
import { NodeFlags, type VizNode } from "./types";
import { useApp } from "../store";

// Kökün tek seviyelik, en fazla 48 klasörlük grafik verisi yeterli.
// Tam ağacı, dosya listesini veya başka konumları taramayız.
export function useRootFolders() {
  const scanId = useApp((s) => s.scan.summary?.scanId);
  const revision = useApp((s) => s.scan.revision);
  const [snapshot, setSnapshot] = useState<{ id: number; revision: number; dirs: VizNode[]; error?: string }>();
  useEffect(() => {
    if (scanId == null) return;
    let current = true;
    api.getViz(0, 1).then((root) => {
      const dirs = root.children.filter((n) => n.kind === "dir" && !(n.flags & NodeFlags.LINK));
      if (current) setSnapshot({ id: scanId, revision, dirs });
    }).catch((e) => {
      if (current) setSnapshot({ id: scanId, revision, dirs: [], error: errorText(e) });
    });
    return () => { current = false; };
  }, [scanId, revision]);
  return snapshot && snapshot.id === scanId && snapshot.revision === revision ? snapshot : undefined;
}
