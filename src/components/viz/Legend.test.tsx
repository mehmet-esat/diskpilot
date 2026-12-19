import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { KnownRef, VizNode } from "../../lib/types";
import { Legend } from "./Legend";
import { SlotMap } from "./palette";

const GB = 1024 ** 3;
const n = (id: number, name: string, size: number, known: KnownRef | null = null): VizNode => ({
  id,
  name,
  path: `C:\\K\\${name}`,
  size,
  kind: "dir",
  flags: 0,
  known,
  children: [],
});
const data: VizNode = {
  ...n(0, "K", 6 * GB),
  children: [
    n(1, "Önbellek", 3 * GB, { id: "pip-cache", level: "safe", inherited: false }),
    n(2, "Belgeler", 2 * GB, { id: "personal", level: "keep", inherited: false }),
    n(3, "Bilinmeyen", 1 * GB),
  ],
};

const row = (label: string) => screen.getByText(label).closest("li")!;

describe("Legend", () => {
  it("klasör modunda renk alan klasörleri boyut sırasıyla listeler", () => {
    render(<Legend mode="folder" data={data} slots={new SlotMap()} />);
    const names = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(names[0]).toContain("Önbellek");
    expect(names[1]).toContain("Belgeler");
    expect(names[2]).toContain("Bilinmeyen");
  });

  it("güvenlik modunda dört düzeyi ve görünümdeki toplamlarını gösterir", () => {
    render(<Legend mode="safety" data={data} slots={new SlotMap()} />);
    expect(within(row("Güvenle silinir")).getByText("3 GB")).toBeInTheDocument();
    expect(within(row("Bedeli var, düşün")).getByText("0 bayt")).toBeInTheDocument();
    expect(within(row("Silme")).getByText("2 GB")).toBeInTheDocument();
    expect(within(row("Tanınmıyor")).getByText("1 GB")).toBeInTheDocument();
  });

  it("güvenlik modunda toplam, grafikte boyanan en alt kutulardan hesaplanır", () => {
    // NVIDIA tanınmıyor ama içindeki DXCache sarı: ekranda sarı görünen alan sayılmalı
    const nested: VizNode = {
      ...n(0, "Local", 30 * GB),
      children: [
        {
          ...n(1, "NVIDIA", 25 * GB),
          children: [n(11, "DXCache", 24 * GB, { id: "shader-cache", level: "caution", inherited: false }), n(12, "Diğer", 1 * GB)],
        },
        n(2, "D3DSCache", 5 * GB, { id: "shader-cache", level: "caution", inherited: false }),
      ],
    };
    render(<Legend mode="safety" data={nested} slots={new SlotMap()} />);
    expect(within(row("Bedeli var, düşün")).getByText("29 GB")).toBeInTheDocument();
    expect(within(row("Tanınmıyor")).getByText("1 GB")).toBeInTheDocument();
  });
});
