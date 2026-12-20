import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeleteResult, DeleteSummary } from "../lib/types";

// Arka uç çağrıları taklit edilir; gerçek dosya silinmez.
const calls: string[] = [];
vi.mock("../lib/api", () => ({
  api: {
    confirmDeleteFirst: vi.fn(async () => {
      calls.push("confirm_first");
    }),
    cancelDelete: vi.fn(async () => {
      calls.push("cancel");
    }),
    executeDelete: vi.fn(async (_t: string, ack: boolean): Promise<DeleteResult> => {
      calls.push(`execute:${ack}`);
      return { deletedFiles: 3, deletedDirs: 1, deletedBytes: 3 * 1024 * 1024, freedBytes: 3 * 1024 * 1024, failures: [], refused: [] };
    }),
  },
  errorText: (e: unknown) => String(e),
}));

import { DeleteFlowHost, openDeleteFlow } from "./DeleteFlow";

const summary: DeleteSummary = {
  token: "t1",
  mode: "permanent",
  items: [
    { path: "C:\\Test\\cache", isDir: true, size: 2 * 1024 * 1024, files: 2, dirs: 1, category: "appcache", warnings: [] },
    { path: "C:\\Test\\a.tmp", isDir: false, size: 1024 * 1024, files: 1, dirs: 0, category: "temp", warnings: [] },
  ],
  refused: [{ path: "C:\\Windows", reason: "Windows sistem klasörü korunuyor." }],
  totalSize: 3 * 1024 * 1024,
  totalFiles: 3,
  totalDirs: 1,
  expiresInMs: 120000,
};

describe("iki onaylı silme akışı", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it("taşıma modunda kutunun kalıcı olarak boşalacağını iki aşamada da açıklar", async () => {
    render(<DeleteFlowHost />);
    act(() => openDeleteFlow({
      ...summary, mode: "recycleBin",
      items: [summary.items[0], { ...summary.items[1], path: "::RecycleBin::", category: "recyclebin" }],
    }));
    expect(await screen.findByText(/kalıcı olarak boşaltılacak/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Devam et" }));
    expect(await screen.findByText(/kutuları boşaltılacak/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Kutuyu boşalt ve taşı" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Geri alınamayacağını anlıyorum" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(calls).toEqual(["confirm_first", "cancel"]);
  });

  it("yalnızca kutuyu boşaltmak kalıcı silme uyarısı gerektirir", async () => {
    render(<DeleteFlowHost />);
    act(() => openDeleteFlow({
      ...summary, mode: "recycleBin",
      items: [{ ...summary.items[0], path: "::RecycleBin::", category: "recyclebin" }],
    }));
    fireEvent.click(await screen.findByRole("button", { name: "Devam et" }));
    expect(await screen.findByRole("button", { name: "Kalıcı olarak sil" })).toBeDisabled();
    expect(screen.queryByText(/taşınacak/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
  });

  it("özet → son onay → sonuç; onay kutusu olmadan silmez, Enter tetiklemez", async () => {
    render(<DeleteFlowHost />);
    act(() => openDeleteFlow(summary));

    // 1. adım: özet
    expect(await screen.findByText("Silinecekleri gözden geçirin")).toBeInTheDocument();
    expect(screen.getAllByText("3 MB").length).toBeGreaterThan(0);
    expect(screen.getByText(/Korunduğu için silinmeyecek/)).toBeInTheDocument();
    expect(screen.getByText("Uygulama önbellekleri")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Vazgeç" })).toHaveFocus());

    fireEvent.click(screen.getByRole("button", { name: "Devam et" }));

    // 2. adım: son onay
    expect(await screen.findByText(/kalıcı olarak silinecek\. Bu işlem geri alınamaz\./)).toBeInTheDocument();
    const del = screen.getByRole("button", { name: /Kalıcı olarak sil/ });
    expect(del).toBeDisabled();
    fireEvent.click(del);
    expect(calls).toEqual(["confirm_first"]);

    fireEvent.click(screen.getByRole("checkbox"));
    expect(del).toBeEnabled();
    fireEvent.keyDown(del, { key: "Enter" });
    expect(calls).toEqual(["confirm_first"]);

    fireEvent.click(del);
    expect(await screen.findByText("Silme tamamlandı")).toBeInTheDocument();
    expect(calls).toEqual(["confirm_first", "execute:true"]);
    expect(screen.getByText("Boşalan alan")).toBeInTheDocument();
  });

  it("ilk adımda vazgeçilirse jeton iptal edilir ve silme çağrılmaz", async () => {
    render(<DeleteFlowHost />);
    act(() => openDeleteFlow({ ...summary, token: "t2" }));
    fireEvent.click(await screen.findByRole("button", { name: "Vazgeç" }));
    expect(calls).toEqual(["cancel"]);
  });

  it("silinmemesi önerilen öğe uyarı listesinin en üstünde ve kırmızı", async () => {
    render(<DeleteFlowHost />);
    act(() =>
      openDeleteFlow({
        ...summary,
        token: "t3",
        items: [
          { ...summary.items[0], warnings: ["Dikkat: Shader önbelleği. Oyunlar yeniden derler."] },
          { ...summary.items[1], path: "C:\\U\\Documents", warnings: ["Silinmemesi önerilir: Kişisel dosyalar. Geri gelmez."] },
        ],
      }),
    );
    const keep = await screen.findByText(/Silinmemesi önerilir: Kişisel dosyalar/);
    const items = screen.getAllByRole("listitem").filter((li) => /Dikkat:|Silinmemesi/.test(li.textContent ?? ""));
    expect(items[0].textContent).toContain("Silinmemesi önerilir");
    expect(keep.className).toContain("text-danger");
  });
});
