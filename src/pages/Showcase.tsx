import { useState } from "react";
import { Delete20Regular, Folder20Filled, Play20Regular } from "@fluentui/react-icons";
import { Badge, Button, Checkbox, IconButton, Panel, ProgressBar, Segmented, SizeBar, Spinner } from "../components/ui";
import { DriveGauge } from "../components/DriveGauge";
import { Treemap } from "../components/viz/Treemap";
import { Sunburst } from "../components/viz/Sunburst";
import { SlotMap } from "../components/viz/palette";
import { toast } from "../store";
import type { VizNode } from "../lib/types";

/**
 * Bileşen vitrini (plan §4.1) — yalnızca geliştirme modunda, `?showcase` ile açılır; üretim paketinde erişilemez.
 * Buradaki örnek sayılar yalnızca bileşenlerin görünümünü incelemek içindir, uygulama verisi değildir.
 */
const sample: VizNode = {
  id: 0,
  name: "Örnek kök",
  size: 1000,
  kind: "dir",
  children: [
    { id: 1, name: "Oyunlar", size: 420, kind: "dir", children: [
      { id: 11, name: "Oyun A", size: 300, kind: "dir", children: [] },
      { id: 12, name: "Oyun B", size: 120, kind: "dir", children: [] },
    ] },
    { id: 2, name: "Videolar", size: 260, kind: "dir", children: [] },
    { id: 3, name: "Projeler", size: 140, kind: "dir", children: [
      { id: 31, name: "node_modules", size: 90, kind: "dir", children: [] },
      { id: 3, name: "Bu klasördeki dosyalar", size: 50, kind: "files", children: [] },
    ] },
    { id: 4, name: "Belgeler", size: 70, kind: "dir", children: [] },
    { id: 5, name: "İndirilenler", size: 50, kind: "dir", children: [] },
    { id: 0, name: "Diğer klasörler", size: 40, kind: "other", children: [] },
    { id: 0, name: "Bu klasördeki dosyalar", size: 20, kind: "files", children: [] },
  ],
};

export function Showcase() {
  const [c1, setC1] = useState(true);
  const [c2, setC2] = useState(false);
  const [seg, setSeg] = useState<"a" | "b" | "c">("a");
  const [slots] = useState(() => new SlotMap());
  const [slots2] = useState(() => new SlotMap());

  return (
    <div className="h-full overflow-auto px-8 py-6">
      <h1 className="font-display text-[26px] leading-8 font-semibold">Bileşen vitrini</h1>
      <p className="mt-1 text-sm text-ink-2">Yalnızca geliştirme modunda görünür.</p>

      <h2 className="mt-6 mb-2 text-[13px] font-semibold text-ink-2">Düğmeler</h2>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary">Birincil</Button>
        <Button>İkincil</Button>
        <Button variant="subtle">Sade</Button>
        <Button variant="danger" icon={<Delete20Regular />}>
          Kalıcı olarak sil
        </Button>
        <Button variant="danger-subtle" icon={<Delete20Regular />}>
          Sil…
        </Button>
        <Button variant="primary" busy>
          Çalışıyor
        </Button>
        <Button disabled>Devre dışı</Button>
        <Button size="sm" icon={<Play20Regular />}>
          Küçük
        </Button>
        <Button size="lg" variant="primary">
          Büyük
        </Button>
        <IconButton label="Simge düğmesi">
          <Folder20Filled />
        </IconButton>
      </div>

      <h2 className="mt-6 mb-2 text-[13px] font-semibold text-ink-2">Seçim ve rozetler</h2>
      <div className="flex flex-wrap items-center gap-5">
        <Checkbox checked={c1} onChange={setC1} label="Seçili" />
        <Checkbox checked={c2} onChange={setC2} label="Seçili değil" />
        <Checkbox checked={false} indeterminate onChange={() => {}} label="Kısmen" />
        <Checkbox checked disabled onChange={() => {}} label="Devre dışı" />
        <Segmented
          label="Örnek"
          value={seg}
          onChange={setSeg}
          options={[
            { value: "a", label: "Birinci" },
            { value: "b", label: "İkinci" },
            { value: "c", label: "Üçüncü" },
          ]}
        />
        <Badge>Nötr</Badge>
        <Badge tone="accent">Vurgu</Badge>
        <Badge tone="ok">Güçlü kanıt</Badge>
        <Badge tone="warn">Orta kanıt</Badge>
        <Badge tone="danger">Başarısız</Badge>
      </div>

      <h2 className="mt-6 mb-2 text-[13px] font-semibold text-ink-2">İlerleme</h2>
      <div className="grid max-w-[520px] gap-3">
        <ProgressBar value={42} />
        <ProgressBar indeterminate />
        <SizeBar pct={68} />
        <div className="flex items-center gap-2 text-sm text-ink-2">
          <Spinner /> Okunuyor…
        </div>
      </div>

      <h2 className="mt-6 mb-2 text-[13px] font-semibold text-ink-2">Bildirimler</h2>
      <div className="flex gap-2">
        <Button onClick={() => toast({ kind: "success", title: "Silme tamamlandı", detail: "3 dosya, 1,2 GB" })}>Başarı</Button>
        <Button onClick={() => toast({ kind: "error", title: "Silme hazırlanamadı", detail: "Öğe bulunamadı." })}>Hata</Button>
        <Button onClick={() => toast({ kind: "warning", title: "Yönetici olarak başlatılamadı" })}>Uyarı</Button>
      </div>

      <h2 className="mt-6 mb-2 text-[13px] font-semibold text-ink-2">Göstergeler</h2>
      <div className="flex gap-4">
        {[0.62, 0.15, 0.06].map((f) => (
          <Panel key={f} className="p-4">
            <DriveGauge total={1000 * 1024 ** 3} free={f * 1000 * 1024 ** 3} size={150} />
          </Panel>
        ))}
      </div>

      <h2 className="mt-6 mb-2 text-[13px] font-semibold text-ink-2">Görselleştirmeler</h2>
      <div className="grid grid-cols-2 gap-4">
        <Panel className="h-[320px] p-3">
          <Treemap data={sample} onOpen={() => {}} slots={slots} />
        </Panel>
        <Panel className="h-[320px] p-3">
          <Sunburst data={sample} onOpen={() => {}} slots={slots2} />
        </Panel>
      </div>
    </div>
  );
}
