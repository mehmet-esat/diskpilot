import { describe, expect, it } from "vitest";
import type { VizNode } from "../../lib/types";
import { vizNodeToRow } from "./vizMenu";

const node = (over: Partial<VizNode>): VizNode => ({
  id: 5,
  name: "DXCache",
  path: "C:\\U\\AppData\\Local\\NVIDIA\\DXCache",
  size: 1234,
  kind: "dir",
  flags: 2,
  known: { id: "shader-cache", level: "caution", inherited: false },
  children: [],
  ...over,
});

describe("vizNodeToRow", () => {
  it("klasör düğümünü silme ve menü için satıra çevirir", () => {
    const r = vizNodeToRow(node({}))!;
    expect(r.kind).toBe("dir");
    expect(r.id).toBe(5);
    expect(r.path).toBe("C:\\U\\AppData\\Local\\NVIDIA\\DXCache");
    expect(r.size).toBe(1234);
    expect(r.flags).toBe(2);
    expect(r.known?.id).toBe("shader-cache");
    expect(r.link).toBe(false);
  });

  it("bağlantı bayrağını taşır", () => {
    expect(vizNodeToRow(node({ flags: 4 }))!.link).toBe(true);
  });

  it("toplu düğümler ve tarama kökü satıra çevrilmez (silinemez)", () => {
    expect(vizNodeToRow(node({ kind: "files" }))).toBeNull();
    expect(vizNodeToRow(node({ kind: "other" }))).toBeNull();
    expect(vizNodeToRow(node({ id: 0 }))).toBeNull();
  });
});
