import { NodeFlags, type Row, type VizNode } from "../../lib/types";

/**
 * Grafik düğümünü gezginin sağ tık menüsü ve silme akışı için satıra çevirir.
 * "Bu klasördeki dosyalar", "Diğer klasörler" ve tarama kökü silinebilir bir öğe değildir: null.
 */
export function vizNodeToRow(n: VizNode): Row | null {
  if (n.kind !== "dir" || n.id === 0) return null;
  return {
    kind: "dir",
    id: n.id,
    name: n.name,
    path: n.path,
    size: n.size,
    files: 0,
    dirs: 0,
    mtime: 0,
    pctParent: 0,
    pctTotal: 0,
    flags: n.flags,
    hasChildren: n.children.length > 0,
    cloudSize: 0,
    hardlinkElsewhere: 0,
    link: (n.flags & NodeFlags.LINK) !== 0,
    cloud: (n.flags & NodeFlags.CLOUD) !== 0,
    known: n.known,
  };
}
