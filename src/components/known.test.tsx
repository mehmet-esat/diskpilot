import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { KnownEntry } from "../lib/types";

const catalog: KnownEntry[] = [
  {
    id: "shader-cache",
    level: "caution",
    title: "NVIDIA gölgelendirici önbelleği",
    what: "Ekran kartının derlediği gölgelendiriciler.",
    ifDeleted: "Oyunlar ilk açılışta yeniden derler.",
    subtree: true,
  },
];
vi.mock("../lib/api", () => ({ api: { knownCatalog: vi.fn(async () => catalog) } }));

import { KnownBadge } from "./known";

describe("KnownBadge", () => {
  it("tanınan klasörde kısa adı ve açıklamayı gösterir", async () => {
    render(<KnownBadge known={{ id: "shader-cache", level: "caution", inherited: false }} />);
    const badge = await screen.findByText("NVIDIA gölgelendirici önbelleği");
    const host = badge.closest("[title]")!;
    expect(host.getAttribute("title")).toContain("Silinirse: Oyunlar ilk açılışta yeniden derler.");
    expect(host.getAttribute("title")).toContain("Ne işe yarar: Ekran kartının derlediği gölgelendiriciler.");
  });

  it("tanınan klasörün içindeyse yalnızca nokta gösterir", async () => {
    render(<KnownBadge known={{ id: "shader-cache", level: "caution", inherited: true }} />);
    const dot = await screen.findByLabelText("NVIDIA gölgelendirici önbelleği içinde");
    expect(dot).toBeInTheDocument();
    expect(screen.queryByText("NVIDIA gölgelendirici önbelleği")).toBeNull();
  });

  it("tanınmayan klasörde hiçbir şey çizmez", () => {
    const { container } = render(<KnownBadge known={null} />);
    expect(container.innerHTML).toBe("");
  });
});
