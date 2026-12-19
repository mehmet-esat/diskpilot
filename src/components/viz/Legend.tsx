import type { KnownLevel, VizNode } from "../../lib/types";
import { formatBytes } from "../../lib/format";
import { LEVEL_LABEL, UNKNOWN_LABEL } from "../known";
import { cx } from "../ui";
import { levelColor, SlotMap, useIsDark, vizTheme, type ColorMode } from "./palette";

const LEVEL_HELP: Record<KnownLevel | "unknown", string> = {
  safe: "Bilinen önbellek ya da geçici dosya: silinince bir şey bozulmaz, gerekirse yeniden oluşur.",
  caution: "Silinebilir ama bedeli var: yeniden indirme, uzun derleme ya da kaybolan sanal cihaz gibi.",
  keep: "Sistem, program ya da kişisel dosyalar: silinmemesi önerilir. Yine de uyarıyla silinebilir.",
  unknown: "DiskPilot bu klasörü tanımıyor: ne olduğuna bakmadan silmeyin.",
};

interface Item {
  key: string;
  color: string;
  label: string;
  size: number;
  help?: string;
}

/** Grafik renklerinin açıklaması: hangi renk hangi klasör ya da hangi güvenlik düzeyi. */
export function Legend({ mode, data, slots }: { mode: ColorMode; data: VizNode | null; slots: SlotMap }) {
  const dark = useIsDark();
  const theme = vizTheme(dark);
  if (!data) return null;
  const kids = data.children;
  let items: Item[];

  if (mode === "folder") {
    const dirs = kids.filter((c) => c.kind === "dir").sort((a, b) => b.size - a.size);
    // Grafikle aynı kimlik → renk eşlemesi (aynı kapsamda zaten atanmışsa değişmez)
    slots.assign(`${data.id}`, dirs.map((c) => c.id));
    items = [];
    let rest = 0;
    for (const c of kids) {
      const slot = c.kind === "dir" ? slots.slot(c.id) : -1;
      if (slot >= 0) items.push({ key: `d${c.id}`, color: theme.series[slot], label: c.name, size: c.size });
      else rest += c.size;
    }
    items.sort((a, b) => b.size - a.size);
    if (rest > 0) items.push({ key: "rest", color: theme.other, label: "Diğer", size: rest, help: "Renk almayan küçük klasörler ve dosyalar" });
  } else {
    const sum: Record<KnownLevel | "unknown", number> = { safe: 0, caution: 0, keep: 0, unknown: 0 };
    // Grafikte boyanan en alt kutular: ekrandaki renkli alanla birebir aynı toplam
    const add = (v: VizNode) => {
      if (v.children.length === 0) sum[v.known?.level ?? "unknown"] += v.size;
      else v.children.forEach(add);
    };
    kids.forEach(add);
    items = (["safe", "caution", "keep"] as const).map((l) => ({
      key: l,
      color: levelColor(l, dark),
      label: LEVEL_LABEL[l],
      size: sum[l],
      help: LEVEL_HELP[l],
    }));
    items.push({ key: "unknown", color: levelColor(null, dark), label: UNKNOWN_LABEL, size: sum.unknown, help: LEVEL_HELP.unknown });
  }

  return (
    <ul aria-label="Renklerin anlamı" className="flex flex-wrap gap-x-3.5 gap-y-1 text-[12px]">
      {items.map((it) => (
        <li key={it.key} title={it.help} className={cx("flex min-w-0 items-center gap-1.5", it.size === 0 && "opacity-55")}>
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: it.color }} />
          <span className="max-w-[150px] truncate text-ink">{it.label}</span>
          <span className="num text-ink-3">{formatBytes(it.size)}</span>
        </li>
      ))}
    </ul>
  );
}
