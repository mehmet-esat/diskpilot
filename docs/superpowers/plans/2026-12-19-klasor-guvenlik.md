# Klasör tanıma ve güvenlik renkleri — uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tanınan klasörlere ad, açıklama ve güvenlik düzeyi verilir. Bunlar ağaçta, grafiklerde ve silme onayında görünür. Grafiklerde renk açıklaması bulunur ve sağ tıkla silinebilir.

**Architecture:** Rust'ta yeni `known.rs` modülü `known_folders.json` dosyasını ve temizlik kurallarını tek bir sınıflandırıcıda birleştirir. `Row`, `VizNode` ve silme uyarıları bu sınıflandırıcıdan beslenir. Arayüz, açıklama kataloğunu bir kez çeker. Grafik renk modu ve lejant `SidePanel`'de, sağ tık menüsü `Explorer`'da kurulur.

**Tech Stack:** Tauri 2, Rust (serde), React 19 + TS, Canvas 2D, Vitest, Playwright (CDP 9222).

**Spec:** `docs/superpowers/specs/2026-12-19-klasor-guvenlik-design.md`

## Global Constraints
- Düzeyler: `"safe" | "caution" | "keep"`. Tanınmayan klasör `known: null` olur ve gri gösterilir.
- Kırmızı (keep) silinebilir ama uyarı gösterilir. `safety.rs` korumalı yolları değişmez.
- Bütün kullanıcı metni Türkçe.
- Silme testleri yalnızca `%TEMP%\DiskPilot-test-*` altında yapılır. Gerçek profil yalnızca salt okunur taranır (ekran görüntüsü için).
- Her ekran açık ve koyu temada incelenir. 00:00'dan sonra derleme ve test yapılmaz.

## Review Focus
- Büyük/küçük harf ve sondaki `\` farkı (`c:\users\X\appdata\local\nvidia\dxcache\`) aynı sınıfı vermeli → Task 1 testi `case_and_trailing_slash`.
- Tanımlı olmayan ortam değişkeni (ör. `%ProgramFiles(x86)%` yok) çökmemeli, o kalıp atlanmalı → Task 1 testi `missing_env_var_skipped`.
- Sürücü kökü (`C:\`) ve ağaç kökü (id 0) için sınıflandırma ve sağ tık menüsü sorunsuz çalışmalı → Task 1 testi `drive_root_no_panic`, Task 5'te kök düğüme sağ tık menü açmaz.
- "Bu klasördeki dosyalar" ve "Diğer klasörler" grafik düğümlerinde Sil seçeneği bulunmamalı. Yanlış yolu silmek kabul edilemez → Task 5 Vitest testi.
- Koyu temada sarı ve gri üzerindeki metin okunur olmalı → Task 4'te `textOn` kontrastı ve görsel inceleme.

---

### Task 1: Sınıflandırıcı (Rust)

**Files:**
- Create: `src-tauri/src/known.rs`, `src-tauri/src/known_folders.json`
- Modify: `src-tauri/src/lib.rs` (`pub mod known;`)

**Interfaces:**
- Produces:
  - `pub enum Level { Safe, Caution, Keep }` (serde lowercase)
  - `pub struct Entry { id, level, title, what, if_deleted, subtree: bool }` (serde camelCase, Serialize)
  - `pub struct KnownRef { id: String, level: Level, inherited: bool }` (Serialize camelCase)
  - `pub struct Classifier`:
    - `Classifier::new(vars: &HashMap<String,String>) -> Self`
    - `Classifier::global() -> &'static Classifier` (OnceLock, sistem ortamı)
    - `classify(&self, path: &str) -> Option<KnownRef>`
    - `entry(&self, id: &str) -> Option<&Entry>`
    - `catalog(&self) -> Vec<Entry>`
- JSON şeması: `{ "version":1, "folders":[{ "id", "level", "title", "what", "ifDeleted", "subtree", "paths":[...]?, "names":[...]? }] }`

- [ ] **Adım 1: Başarısız testler** (`known.rs` içinde `mod tests`, sahte değişkenler `LOCALAPPDATA=C:\U\AppData\Local`, `USERPROFILE=C:\U`, `TEMP=C:\U\AppData\Local\Temp`, `APPDATA=C:\U\AppData\Roaming`, `WINDIR=C:\Windows`):
  - `exact_path`: `C:\U\AppData\Local\NVIDIA\DXCache` → caution, `inherited=false`.
  - `subtree_inherits`: `...\DXCache\abc` → caution, `inherited=true`.
  - `non_subtree_not_inherited`: `C:\U\AppData` → keep; `C:\U\AppData\Local\Bilinmeyen` → None.
  - `name_rule`: `D:\proje\node_modules` → caution; `D:\x\GPUCache` → safe.
  - `deepest_wins`: `C:\U\Documents\p\node_modules` → caution (Documents keep subtree'yi ezer).
  - `case_and_trailing_slash`: `c:\u\appdata\local\nvidia\dxcache\` → caution.
  - `missing_env_var_skipped`: değişkenler eksikken `new` çökmez.
  - `drive_root_no_panic`: `C:\` → None.
  - `cleanup_rules_merged`: `C:\U\AppData\Roaming\discord\Cache\Cache_Data` → safe (temizlik kuralından gelir). `C:\U\AppData\Local\D3DSCache` → caution.
  - `catalog_texts_nonempty`: her girdinin `title`, `what` ve `ifDeleted` alanı dolu, id'ler benzersiz.
- [ ] **Adım 2:** `cargo test --lib known` → derleme hatası/KALDI.
- [ ] **Adım 3:** Uygulama.
  - Yollar küçük harfe çevrilir, sondaki `\` atılır, parçalara bölünür.
  - Kalıplar parça parça `cleanup::wildcard` ile eşleşir.
  - Temizlik kurallarından yalnızca `include` boş ve `recursive` true olanlar alınır. Bunlar subtree olur, `defaultOff` ise caution, değilse safe; title=`app`, what=`rationale`, ifDeleted="Uygulama gerektiğinde yeniden oluşturur."
  - Yolun parçaları en derinden yukarı doğru gezilir. Her derinlikte önce bilgi dosyası yolları, sonra ad kuralları, en son temizlik kuralları denenir. İlk eşleşme kendi düğümündeyse doğrudan, üst klasördeyse yalnızca `subtree` ise "içinde" olarak döner. Subtree olmayan eşleşmede yukarı gezmeye devam edilir.
  - JSON'a ~50 girdi yazılır:
    - **keep:** Windows (subtree), Program Files ve x86 (subtree, "kurulu program: Ayarlar > Uygulamalar'dan kaldır"), ProgramData, Users, profil, AppData/Local/Roaming/LocalLow (subtree değil), Documents/Desktop/Pictures/Videos/Music/Downloads/OneDrive/Saved Games (subtree), `%LOCALAPPDATA%\Packages` (subtree değil), ad kuralları `Epic Games` ve `steamapps` (subtree).
    - **caution:** NVIDIA DXCache/GLCache, AMD DxCache/DxcCache/VkCache, D3DSCache (shader metni: "her oyun ilk açılışta gölgelendiricileri yeniden derler; büyük oyunlarda 10-30 dk bekleme ve takılma olabilir"), `.cache\huggingface`, `.ollama\models`, `.android\avd`, `%LOCALAPPDATA%\Android\Sdk`, `.gradle\caches`, `.m2\repository`, `.rustup`, `.cargo\registry`, ad kuralı `node_modules`.
    - **safe:** `%LOCALAPPDATA%\pip\cache`, `%LOCALAPPDATA%\npm-cache`, `%LOCALAPPDATA%\Yarn\Cache`, `%LOCALAPPDATA%\pnpm-cache`, `%LOCALAPPDATA%\NuGet\v3-cache`, `%LOCALAPPDATA%\CrashDumps`, `%LOCALAPPDATA%\Microsoft\Windows\INetCache`, `%LOCALAPPDATA%\Microsoft\Windows\WER`, ad kuralları `Cache_Data`, `GPUCache`, `Code Cache`, `DawnCache`, `DawnGraphiteCache`, `DawnWebGPUCache`, `GrShaderCache`, `ShaderCache`.
- [ ] **Adım 4:** `cargo test --lib known` → hepsi GEÇTİ, ardından `cargo test --lib` hepsi GEÇTİ.
- [ ] **Adım 5:** Commit `Klasör tanıma: sınıflandırıcı ve bilgi dosyası`.

### Task 2: Satırlara, grafiğe ve silme uyarısına bağlama (Rust)

**Files:** Modify `src-tauri/src/lib.rs`, `src-tauri/src/fsops.rs`; Test `src-tauri/tests/scan_tests.rs`

**Interfaces:**
- Consumes: `Classifier::global().classify`, `entry`, `catalog`
- Produces:
  - `Row.known: Option<KnownRef>`
  - `VizNode` alanlarına `path: String`, `flags: u16`, `known: Option<KnownRef>` eklenir ("files"/"other" düğümlerinde `path` üst klasörün yolu, `known` None)
  - Yeni komut `known_catalog() -> Vec<Entry>`
  - `pub fn known_warning(path: &str) -> Option<String>` (`known.rs`)

- [ ] **Adım 1: Başarısız test** `known_warning_texts` (`known.rs`):
  - keep: "Silinmemesi önerilir: {title}. {ifDeleted}"
  - caution: "Dikkat: {title}. {ifDeleted}"
  - inherited: başlık "{title} içinde"
  - safe ve None için `None` döner.
- [ ] **Adım 2:** `known_warning` yazılır. `plan_one` içinde uyarılar listesinin **başına** eklenir. `dir_row`, dosya satırları ve `viz` `known` doldurur (`viz` yolu `platform::join` ile aşağı taşır). Komut `run()` içinde kaydedilir.
- [ ] **Adım 3:** `cargo test` (lib + tests) hepsi GEÇTİ.
- [ ] **Adım 4:** Commit.

### Task 3: Arayüz verisi, ağaç rozeti, silme onayı

**Files:**
- Modify: `src/lib/types.ts`, `src/lib/api.ts`, `src/pages/explorer/TreeTable.tsx`, `src/features/DeleteFlow.tsx`
- Create: `src/components/known.tsx`
- Test: `src/components/known.test.tsx`

**Interfaces:**
- Produces:
  - TS tipleri `KnownLevel`, `KnownRef`, `KnownEntry`
  - `api.knownCatalog()`
  - `useKnownCatalog(): Map<string, KnownEntry>` (modül önbelleği, bir kez çeker)
  - `LEVEL_LABEL` = `{ safe: "Güvenle silinir", caution: "Bedeli var, düşün", keep: "Silme" }`
  - `levelColor(level: KnownLevel | null, dark: boolean): string`
  - `<KnownBadge known={KnownRef|null} />` (renkli nokta + kısa ad; inherited ise yalnızca nokta; `title` = ad + ne işe yarar + silinirse)

- [ ] **Adım 1: Başarısız Vitest testleri:**
  - `KnownBadge` caution için "NVIDIA gölgelendirici önbelleği" metnini ve `title` içinde "Silinirse" sözcüğünü gösterir.
  - inherited için metin göstermez, yalnızca nokta ve `aria-label` gelir.
  - null için hiçbir şey çizmez.
- [ ] **Adım 2:** Uygulama. Rozet `TreeRow` içinde adın yanına konur. `DeleteFlow` uyarı listesinde "Silinmemesi önerilir" ile başlayan uyarılar kırmızı (`text-danger`) ve en üstte gösterilir. Bunun için mevcut `DeleteFlow.test.tsx`'e test eklenir.
- [ ] **Adım 3:** `npm test` ve `npm run typecheck` → GEÇTİ / 0 hata.
- [ ] **Adım 4:** Commit.

### Task 4: Grafik renk modu ve lejant

**Files:**
- Modify: `src/components/viz/Treemap.tsx`, `src/components/viz/Sunburst.tsx`, `src/components/viz/palette.ts`, `src/pages/explorer/SidePanel.tsx`
- Create: `src/components/viz/Legend.tsx`
- Test: `src/components/viz/Legend.test.tsx`

**Interfaces:**
- Produces:
  - `type ColorMode = "folder" | "safety"`
  - Grafik props'una `mode: ColorMode` ve `onMenu?: (n: VizNode, x: number, y: number) => void` eklenir
  - `<Legend mode data slots />`
    - folder modunda: renk alan ilk düzey klasörler (ad + boyut) ve varsa "Diğer"
    - safety modunda: 4 düzey (Güvenle silinir / Bedeli var, düşün / Silme / Tanınmıyor) ve bu görünümdeki toplam boyutları. Toplam, ilk düzey düğümlerin boyutlarının düzeye göre toplamıdır.
  - Renk modu `localStorage` anahtarı `dp.vizColor` ile saklanır.

- [ ] **Adım 1: Başarısız testler:** Legend folder modunda düğüm adlarını sırayla listeler. Safety modunda 4 etiket ve doğru toplamlar gelir (örnek veri: 3 GB safe, 2 GB keep, 1 GB tanınmıyor → "3 GB", "2 GB", "1 GB", caution satırı "0 B").
- [ ] **Adım 2:** Uygulama.
  - Safety modunda her düğüm kendi `known` düzeyinin rengini alır. Derinlik 2'de mevcut `mix` açılması korunur.
  - İpucu (`hint`) tanınan düğümde "{title} — {ifDeleted}" olur.
  - Seçim düğmesi `Segmented` ile yalnızca kutu haritası ve halka sekmelerinde görünür.
- [ ] **Adım 3:** `npm test`, `npm run typecheck` → GEÇTİ.
- [ ] **Adım 4:** Commit.

### Task 5: Grafikte sağ tık menüsü

**Files:**
- Modify: `src/pages/explorer/Explorer.tsx` (`menuItems`'ı dışa çıkar), `SidePanel.tsx`, Treemap/Sunburst (`onContextMenu`)
- Create: `src/pages/explorer/vizMenu.ts`
- Test: `src/pages/explorer/vizMenu.test.ts`, `scripts/e2e-context-menu.mjs`

**Interfaces:**
- Produces: `vizNodeToRow(n: VizNode): Row | null`. `kind:"dir"` olan ve id 0 olmayan düğüm için Row döner, aksi halde null.
- Kural: "files" ve "other" düğümlerinde menüde yalnızca "Bu klasörün içine gir" (üst id'ye) bulunur. Sil seçeneği yoktur. Kök düğümde menü açılmaz.

- [ ] **Adım 1: Başarısız testler:**
  - `vizNodeToRow` dir düğümünde `path`, `id` ve `flags` alanlarını taşır.
  - "files", "other" ve id 0 için null döner.
- [ ] **Adım 2:** Uygulama. E2E testine eklenecekler:
  - Test ağacında kutu haritasında "Oyunlar" kutusuna sağ tık → menüde "Sil…" var.
  - Sil… → 1. onay penceresi açılır → Vazgeç → hiçbir şey silinmez.
  - Ekran görüntüsü alınır.
- [ ] **Adım 3:** `npm test`, `typecheck`, `npm run e2e` → tüm kontroller GEÇTİ.
- [ ] **Adım 4:** Commit.

### Task 6: Görsel inceleme, PROGRESS, commit
- [ ] Gerçek profil salt okunur taranır. Gezgin, kutu haritası (iki mod), halka, ipucu, sağ tık menüsü ve silme onayı 1. adım (Vazgeç ile kapatılır) açık ve koyu temada ekran görüntüsüyle incelenip düzeltilir.
- [ ] `PROGRESS.md`: Tamamlanan, test sayıları ve karar günlüğü (kırmızı uyarıyla izinli, tanınmayan gri, en derin eşleşme kazanır).
- [ ] Commit.
