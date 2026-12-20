import { describe, expect, it } from "vitest";
import type { VizNode } from "../../lib/types";
import { flowBands, flowItems } from "./flow";
import { vizNodeToRow } from "./vizMenu";

function node(id: number, size: number, kind: VizNode["kind"] = "dir"): VizNode {
  return { id, size, kind, name: String(id), path: String(id), flags: 0, children: [], known: null };
}

describe("Akış dağılımı", () => {
  it("sekiz klasörün tümünü boyuta göre gösterir", () => {
    const children = Array.from({ length: 8 }, (_, i) => node(i + 1, i + 1));
    const shown = flowItems({ ...node(0, 36), children });
    expect(shown.map((n) => n.size)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(children[0].size).toBe(1);
  });

  it("arka uçtaki kalanı katlar ve dosyaları ayrı tutar, toplamları silinebilir yapmaz", () => {
    const dirs = Array.from({ length: 10 }, (_, i) => node(i + 1, i + 1));
    const children = [...dirs, node(0, 2, "other"), node(0, 41, "files")];
    const items = flowItems({ ...node(0, 98), children });
    expect(items).toHaveLength(8);
    expect(items.reduce((n, r) => n + r.size, 0)).toBe(98);
    expect(items.find((n) => n.kind === "other")?.size).toBe(12);
    expect(items[0].kind).toBe("files");
    expect(items.filter((r) => vizNodeToRow(r))).toHaveLength(6);
  });

  it("sıfır baytlık boş konum için şerit oluşturmaz", () => {
    expect(flowBands(flowItems({ ...node(0, 0), children: [node(1, 0)] }))).toEqual([]);
  });

  it("tek dosya grubunda ve aşırı farklı boyutlarda geçerli çizim üretir", () => {
    for (const children of [[node(0, 42, "files")], [node(1, 2 ** 42), node(2, 1)]]) {
      const bands = flowBands(children);
      expect(bands).toHaveLength(children.length);
      for (const band of bands) expect(band.path).not.toMatch(/NaN|Infinity/);
    }
  });
});
