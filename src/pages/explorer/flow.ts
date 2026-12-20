import type { VizNode } from "../../lib/types";

const colors = ["#8965ee", "#5d9df6", "#35bbb6", "#fb9f65", "#ee81a5", "#bb8ce4", "#adb957", "#9da9bb"];

// Dosya toplamını ayrı tut. Kalan küçük klasörler tek satırda ayrıntılara yönlendirir.
export function flowItems(root: VizNode): VizNode[] {
  const files = root.children.filter((n) => n.kind === "files" && n.size > 0);
  const dirs = root.children.filter((n) => n.kind === "dir" && n.size > 0).sort((a, b) => b.size - a.size);
  const other = root.children.find((n) => n.kind === "other");
  const limit = colors.length - files.length;
  if (other || dirs.length > limit) {
    const rest = dirs.splice(limit - 1);
    const size = rest.reduce((sum, n) => sum + n.size, other?.size ?? 0);
    if (size) dirs.push({ ...root, name: "Diğer klasörler", size, kind: "other", known: null, flags: 0, children: [] });
  }
  return [...dirs, ...files].sort((a, b) => b.size - a.size);
}

// Ortak başlangıç ve eşit aralıklı bitişler. Tek büyük klasör komşu satırı kapatmasın.
export function flowBands(items: VizNode[]) {
  const total = items.reduce((s, n) => s + n.size, 0);
  const height = items.length * 100;
  const span = Math.min(278, height * 0.72);
  let y = (height - span) / 2;
  return items.map((node, i) => {
    const width = total ? (node.size / total) * span : 0;
    const endWidth = Math.min(88, width * 0.68);
    const end = i * 100 + (100 - endWidth) / 2;
    const path = `M0 ${y} C190 ${y} 275 ${end} 500 ${end} v${endWidth} C275 ${end + endWidth} 190 ${y + width} 0 ${y + width}Z`;
    y += width;
    return { node, path, color: colors[i] };
  });
}
