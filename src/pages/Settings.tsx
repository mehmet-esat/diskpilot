import type { ReactNode } from "react";
import { Desktop20Regular, ShieldKeyhole20Regular, WeatherMoon20Regular, WeatherSunny20Regular } from "@fluentui/react-icons";
import { Button, Panel, Segmented } from "../components/ui";
import { Logo } from "../components/Logo";
import { api, errorText } from "../lib/api";
import { toast, useApp, type ThemePref } from "../store";
import { PageHeader } from "./PageHeader";

function Row({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-6 px-5 py-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {desc && <p className="mt-0.5 max-w-[64ch] text-[13px] text-ink-2">{desc}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Settings() {
  const { theme, setTheme, deleteMode, setDeleteMode, system } = useApp();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader title="Ayarlar" />
      <div className="min-h-0 flex-1 overflow-auto px-8 pb-8">
        <Panel className="divide-y divide-line">
          <Row title="Tema" desc="Sistem seçeneği Windows'un açık/koyu ayarını izler.">
            <Segmented<ThemePref>
              label="Tema"
              value={theme}
              onChange={setTheme}
              options={[
                { value: "system", label: "Sistem", icon: <Desktop20Regular className="text-[16px]" /> },
                { value: "light", label: "Açık", icon: <WeatherSunny20Regular className="text-[16px]" /> },
                { value: "dark", label: "Koyu", icon: <WeatherMoon20Regular className="text-[16px]" /> },
              ]}
            />
          </Row>
          <Row
            title="Silme yöntemi"
            desc={
              deleteMode === "permanent"
                ? "Silinenler doğrudan ve kalıcı olarak silinir; her silmeden önce özet ve “geri alınamaz” onayı istenir."
                : "Silinenler Geri Dönüşüm Kutusu'na taşınır; alan, kutu boşaltılınca açılır. Her silmeden önce özet ve onay istenir."
            }
          >
            <Segmented
              label="Silme yöntemi"
              value={deleteMode}
              onChange={setDeleteMode}
              options={[
                { value: "permanent", label: "Kalıcı sil" },
                { value: "recycleBin", label: "Geri Dönüşüm Kutusu'na taşı" },
              ]}
            />
          </Row>
          <Row
            title="Yönetici izni"
            desc={
              system?.isAdmin
                ? "DiskPilot yönetici olarak çalışıyor: sistem klasörleri taranabilir ve sistem temizlik konumlarına erişilebilir."
                : "Bazı sistem klasörleri ve temizlik konumları yalnızca yönetici izniyle okunup temizlenebilir."
            }
          >
            {system?.isAdmin ? (
              <span className="text-[13px] font-medium text-ok">Etkin</span>
            ) : (
              <Button
                icon={<ShieldKeyhole20Regular />}
                onClick={() => api.restartAsAdmin().catch((e) => toast({ kind: "warning", title: "Yönetici olarak başlatılamadı", detail: errorText(e) }))}
              >
                Yönetici olarak yeniden başlat
              </Button>
            )}
          </Row>
        </Panel>

        <h2 className="mt-8 mb-2 text-[13px] font-semibold text-ink-2">Güvenlik ilkeleri</h2>
        <Panel className="px-5 py-4 text-[13px] leading-6 text-ink-2">
          <ul className="list-disc space-y-1 pl-5">
            <li>Windows, Program Files, ProgramData, sürücü kökleri ve kullanıcı profil klasörleri hiçbir zaman silinmez.</li>
            <li>Akıllı temizlik yalnızca belgelenmiş önbellek, geçici dosya ve günlük konumlarını hedefler; bir dosya yalnızca eski olduğu için listelenmez.</li>
            <li>Kayıtlı şifreler, çerezler, tarayıcı geçmişi, yer imleri ve belge türleri temizlik kurallarından her zaman hariç tutulur.</li>
            <li>Bağlantı (junction / sembolik bağlantı) silinirken yalnızca bağlantının kendisi kaldırılır; hedefindeki dosyalara dokunulmaz.</li>
            <li>Her silme işlemi önce özet, sonra son onay ister ve bu bilgisayardaki silme geçmişine kaydedilir.</li>
          </ul>
        </Panel>

        <h2 className="mt-8 mb-2 text-[13px] font-semibold text-ink-2">Hakkında</h2>
        <Panel className="flex items-center gap-4 px-5 py-4">
          <Logo size={40} />
          <div className="text-[13px]">
            <p className="text-[15px] font-semibold">DiskPilot</p>
            <p className="num text-ink-2">
              Sürüm {system?.version ?? "—"} · Temizlik kuralları sürüm {system?.rulesVersion ?? "—"}
            </p>
            <p className="text-ink-3">Hiçbir veri bilgisayarınızdan dışarı gönderilmez.</p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
