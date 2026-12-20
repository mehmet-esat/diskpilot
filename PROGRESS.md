# DiskPilot — İlerleme

Son güncelleme 20.12.2026 · Akış görünümü (`master`)

## 20.12.2026 · Akış

- **Tamamlanan** — Sürücü kartları, açık ve koyu tema, alt gezinme ve varsayılan Akış görünümü gerçek WebView2 penceresinde incelendi. Ayrıntılar aynı konumda ağaç, harita, halka, en büyükler ve türleri açıyor. Başlık silme sonrası yenileniyor.
- **Kararlar** — Tek seviyeli tarama görünümünden en çok sekiz satır üretiliyor. Dosyalar ve diğer klasörler yalnızca ayrıntılara geçiyor. Akış sağ tık menüsü, Ayrıntılar'da bırakılan seçimi silme isteğine eklemiyor. Klasör açma komutu özel dosya yöneticisi kayıtlarından bağımsız olarak Windows Gezgini'ni çağırıyor.
- **Test sonuçları** — TypeScript ve Vite geçti. Vitest 48/48, Rust 38 birim ve 15 entegrasyon, WebView2 33/33 kontrol geçti. Açık ve koyu tema için 38 görüntü alındı. Akış ayrıca 1000 × 660 boyutunda kontrol edildi. Silme denemeleri geçici yapay ağaçlarla sınırlı tutuldu.
- **Devam eden ve eksik kalan** — Kullanıcının tasarım değerlendirmesi bekleniyor. Kurulu kopya değiştirilmedi.
- **Test edilmeyenler ve bilinen sınırlar** — Beş isteğe bağlı Rust ölçüm/tanı testi çalıştırılmadı. Şeritler sağ uçta komşu satırı kapatmayacak şekilde daraltılır. Kesin karşılaştırma için boyut ve yüzde gösterilir.

## Tamamlanan (testle doğrulandı)

Rust çekirdeği — `cargo test --release`: **38 test geçti, 0 başarısız** (24 birim + 14 entegrasyon; 4 ölçüm/tanı testi `--ignored` ile ayrıca çalıştırılır). Tüm silme testleri `%TEMP%\DiskPilot-test-*` altında üretilen yapay dosyalarda çalıştı.

- **Tarayıcı (scan.rs, platform.rs):** `GetFileInformationByHandleEx(FileIdBothDirectoryInfo)` ile listeleme, hiyerarşik toplamlar (her ebeveyn = kendi dosyaları + çocuklar), kökün çocukları yalnızca üst düzey klasörler.
- **Junction / sembolik bağlantı:** izlenmez, sayılmaz, `LINK` olarak işaretlenir; ata klasöre dönen junction, birbirini gösteren junction çifti ve kök junction testleri geçti (sonsuz tarama yok).
- **Sabit bağlantılar (hard link):** bir kez sayılır, sahibi belirleyici biçimde alfabetik en küçük yol; 1–8 iş parçacığıyla 20 tekrar aynı sonucu verdi; en büyük dosyalar listesinde **ve dosya türleri istatistiğinde** tek sayılır (türlerdeki çift sayım görsel incelemede bulundu, düzeltildi, teste eklendi).
- **Unicode, 260+ karakter uzun yollar, sonu noktayla biten adlar** doğru sayılıyor.
- **Erişim reddi:** klasör `DENIED`, üstleri `PARTIAL_BELOW` işaretleniyor; tarama sürüyor.
- **Duraklat / sürdür / iptal** ve **derinlik sınırı** testleri geçti.
- **Güvenlik denetimi (safety.rs):** Windows, Program Files, ProgramData, sürücü kökleri, profil klasörleri, sistem dosyaları reddediliyor; korunan yola giden junction reddediliyor.
- **Silme akışı (fsops.rs):** iki onay olmadan silmiyor, jeton tek kullanımlık ve 120 sn geçerli, iki adımın birinde vazgeçince hiçbir şey silinmiyor, klasör içindeki junction silinirken hedefi korunuyor, salt okunur dosya siliniyor, kilitli dosya "kullanımda" hatasıyla raporlanıyor, her öğe JSONL geçmişine yazılıyor.
- **Temizlik kural motoru:** 20+ kural, her kuralda gerekçe ve dayanak; kişisel klasör hedeflenmiyor; tarayıcı şifre/çerez/geçmiş/yer imi dosyaları hariç; yönetici gerektiren kural engelleniyor. Silinince oyunlarda takılmaya yol açabilen **GPU gölgelendirici önbelleği artık varsayılan olarak seçili gelmiyor** (bu bilgisayarda 38 GB'tı; "Seçili gelmez" rozetiyle gösteriliyor).
- **Yinelenen dosyalar:** boyut → ilk+son 64 KB → tam xxh3-128; hard link yinelenen sayılmıyor; bir grubun tüm kopyaları seçilemiyor; silmeden önce yeniden doğrulama. Kullanıcının bilerek eklediği klasör bir sistem klasörünün (ör. AppData) içindeyse artık atlanmıyor (test eklendi).
- **Kaldırılmış uygulama artıkları (17.12 yenilendi):** eski kural (son 90 günde değişen hiçbir klasör aday olmaz) bu bilgisayarda hiçbir şey göstermiyordu: 58 eşleşmeyen klasörün hepsi 90 günden gençti. Ayrıca "client", "native", "launcher" gibi genel kelimeler artıkları kurulu uygulamalara bağlıyordu. Yeni kanıt temelli kurallar:
  - Kurulu uygulama envanterine eklenenler: Başlat menüsü, görev çubuğu ve masaüstü kısayolları; Windows'un "çalıştırılan programlar" kayıtları (MuiCache, Compatibility Assistant), salt okunur okunur. Bu kayıtlarda dosyası hâlâ duran program kurulu sayılır. Dosyası artık olmayan program "kaldırılmış" kanıtıdır, ama aynı adlı program taranan başka bir klasörde duruyorsa bu kanıt geçersiz sayılır.
  - Genel kelimeler eşleşmede kullanılmıyor; geliştirme aracı önbellekleri (electron, tauri, playwright, gradle…), Windows bileşenleri ve "Backup", "Cache" gibi genel adlar hiç listelenmiyor.
  - Son 2 günde değişen ya da kullanımdaki klasör listelenmez. 200 binden çok öğeli klasör güvenle değerlendirilemediği için atlanır.
  - **Güçlü kanıt (seçili gelir):** program dosyasının silindiği Windows kayıtlarından görülüyor, ya da Program Files'ta kaldırıcı kaydı olmayan ve 30 günden uzun süredir dokunulmamış klasör. **Yaş tek başına güçlü kanıt değildir.**
  - **Orta kanıt (seçili gelmez, "Seçili gelmez" rozeti):** oyun kaydı olabilecek içerik, AppData'da program dosyası (taşınabilir program olabilir), ProgramData, son 30 günde değişmiş ya da kaldırıldığı doğrulanamamış klasör.
  - Bu bilgisayarda (salt okunur tanı): 1930 envanter adı, 183 silinmiş program kaydı; 37 aday, 6'sı güçlü kanıtlı (ör. kaldırılmış MiniTool klasörleri, dlss5-swapper, Tailscale). Oyun kayıtları (VALORANT, PAYDAY3, Godot) orta kanıtta, seçili değil.
  - Testler: `leftovers::tests` 11/11 (kurulu uygulama asla aday olmaz, genel kelimeler artığı gizlemez, yaş tek başına güçlü kanıt değil, silinmiş program kanıtı, başka yerde duran program, oyun kaydı/taşınabilir program/ProgramData asla seçili gelmez, kullanımdaki klasör, kayıt adlarından yol ayrıştırma). Ekran açık/koyu temada incelendi (`docs/screenshots/e2e/kalintilar-*.png`).
- **Arayüz — görsel inceleme (§4.1):** gerçek uygulamada (WebView2 + CDP) tüm ekranlar açık ve koyu temada 1280×800'de, ana ekranlar 1000×660 (en küçük pencere) boyutunda görüntülendi ve incelendi; 34 + 4 ekran görüntüsü `docs/screenshots/` altında (git dışı). Gerçek pencere ayrıca ekrandan yakalanıp Mica'nın açık/koyu temada doğru çizildiği doğrulandı. Konsol hatası yok.
- **Uçtan uca kalıcı silme (scripts/e2e-delete.mjs):** gerçek uygulamada test ağacındaki `Silinecek` klasörü seçildi → 1. onay özeti → "geri alınamaz" onayı → silme. **7/7 kontrol geçti:** özet hedef yolu gösteriyor, onay kutusu işaretlenmeden düğme kapalı, klasör diskten kalktı, kardeş klasörlere dokunulmadı, ağaç güncellendi, silme geçmişine yazıldı.
- **Kurulum dosyası:** `npm run tauri build` → `src-tauri/target/release/bundle/nsis/DiskPilot_1.0.0_x64-setup.exe` (3,55 MB). Bu bilgisayarda duman testi geçti: sessiz kurulum (çıkış 0, kullanıcı başına, yönetici izni gerekmez) → uygulama 250 ms'de görünür, önde ve normal boyutta açıldı (35 MB bellek) → üstüne yeniden kurulum → sessiz kaldırma (klasör, kaldırma kaydı, Başlat menüsü kısayolu temizlendi).
- **Uygulama simgesi:** DiskPilot logosundan üretildi (`src-tauri/app-icon.svg` → `npx tauri icon`).
- **Gerçek kurulum (17.12):** Claude uygulamasının kabuğu %LOCALAPPDATA% yazımlarını sanallaştırdığı için önceki kurulumlar Başlat menüsünde boş simgeyle çıkıyordu. Kurulum Terminal panelinden yapıldı: gerçek `%LOCALAPPDATA%\DiskPilot\diskpilot.exe`, Başlat menüsü kısayolu ve kaldırma kaydı doğrulandı.
- **Silme hızı (14.12):** 1. onay penceresi hemen açılıyor (öznitelik ve boyut tek çağrıda, korumalı yol denetimi önbellekli, hazırlık paralel); silme paralel, günlük tek açılışta tamponlu. `perf_delete` (release): 20 000 dosya hazırlık 299–323 ms, silme 1,1–1,3 sn (önceden dosya başına ~57 ms); 30 000 dosyalık tek klasör hazırlık 23 ms, silme 1,17 sn.
- **Depolama gezgini sağ tık menüsü:** Dosya Gezgini'nde aç, Dosya Gezgini'nde göster, bu klasörün içine gir, yolu kopyala, sil (iki onaylı akış). Uçtan uca 11/11 kontrol; **aç ve göster düğmeleri gerçek uygulamada doğrulandı**: test, açılan Dosya Gezgini penceresinin doğru klasörü gösterdiğini Shell.Application üzerinden denetleyip yalnızca kendi açtığı pencereyi kapatıyor.
- **Sıvı cam arayüz (14.12):** saydam bulanık paneller, ışık halkası kenarlar, kayan cam seçim baloncuğu (kenar çubuğu, bölümlü düğmeler), hap biçimli düğmeler, renkli gradyan çubuklar. 34 ekran açık ve koyu temada yeniden incelendi, konsol hatası yok.
- **Performans (17.12, release, salt okunur):**
  - C:\ tamamı: 1 658 487 dosya, 249 105 klasör, 824 GB → **19,1 sn** (86 653 dosya/sn; 500 bin dosya ≈ 5,8 sn, hedef < 15 sn ✔). Tüm işlemin en yüksek belleği **167 MB**, hedefteki 500 binin 3,3 katı dosya için.
  - C:\Users: 990 734 dosya → 2,6 sn, en yüksek bellek 99 MB (500 bin dosya için hedef < 150 MB ✔).
  - C:\Windows: 217 189 dosya → 2,1 sn, 50 MB.
- **README:** kurulum, kullanım, güvenlik ilkeleri, bilinen sınırlamalar, geliştirme komutları.
- **`npm run e2e`:** test ağacını kurar; uygulama açık değilse geliştirme sürümünü kendisi başlatır; sağ tık menüsü ve iki onaylı silme testlerini çalıştırır (`--shots` ile ekran görüntüleri); yalnızca kendi başlattığı süreci kapatır. Son çalıştırma: 18/18 kontrol geçti.
- **Taşınabilir sürüm:** `npm run portable` → `DiskPilot_1.0.0_x64_portable.zip` (2,2 MB: DiskPilot.exe + BENIOKU.txt). %TEMP% altında açıldı, pencere 4 sn içinde göründü (34 MB), kapatıldı.

- **Klasör tanıma ve güvenlik renkleri (19.12, `klasor-guvenlik` dalı):** kullanıcı isteği: klasörün ne olduğu yazsın, silinebilirliği renkle görünsün, grafik renkleri açıklansın, grafikten sağ tıkla silinebilsin.
  - `known.rs` + `known_folders.json`: 35 bilinen konum ya da ad kuralı (Windows, Program Files, kişisel klasörler, AppData, shader önbellekleri, Hugging Face/Ollama modelleri, Android AVD/SDK, Gradle, node_modules, pip/npm/Yarn/NuGet/Cargo önbellekleri, Chromium önbellekleri…). Bunlara temizlik kurallarından gelenler eklenir. Düzeyler: yeşil "Güvenle silinir", sarı "Bedeli var, düşün", kırmızı "Silme"; tanınmayanlar gri "Tanınmıyor". En derin eşleşme kazanır; `subtree` olan girdinin içindekiler "içinde" sayılır.
  - Ağaçta adın yanında rozet (renkli nokta + kısa ad; içindeyse yalnızca nokta). Üzerine gelince "Ne işe yarar / Silinirse" yazar.
  - Grafikler: "Renk: Klasöre göre / Güvenliğe göre" seçimi (hatırlanır) ve altta renk açıklaması. Klasör modunda hangi renk hangi klasör, güvenlik modunda her düzeyin ekranda boyanan toplamı gösterilir. İpucunda tanınan klasörün açıklaması bulunur.
  - Grafikte sağ tık: ağaçtakiyle aynı menü. "Bu klasördeki dosyalar" / "Diğer klasörler" için yalnızca "içine gir" çıkar, kök için menü açılmaz. Silme iki onaylı akıştan geçer.
  - Silme onayı: sarı ve kırmızı klasörlerin açıklaması uyarıların en üstünde. Kırmızılar kırmızı yazıyla gösterilir ve kullanıcı kararıyla uyarıyla silinebilir. Korumalı yollar değişmedi, yine asla silinmez.
  - **Bu sırada bulunan eski hata:** `.rim` cam sınıfının katmansız `position: relative` kuralı Tailwind'in `fixed`/`absolute` sınıflarını eziyordu. Sağ tık menüsü sayfayı ~230 px kaydırıp pencere genişliğine yayılıyordu, grafik ipucu da grafiğin altında görünmez kalıyordu. Kural `@layer components` içine alındı, iki durum için e2e kontrolü eklendi.
  - **Bağımsız gözden geçirme sonrası düzeltmeler:** (1) grafik etiket rengi artık WCAG kontrastına göre seçiliyor; bütün güvenlik tonlarında ≥ 4,5:1 (önceden koyu temada sarı üstünde beyaz 2,6:1'di); koyu tema yeşili açıldı. (2) Sınıflandırma hızlandı: kalıplar önceden derleniyor, ağaç ve grafik çocukları üst klasörün kapsamından artımlı sınıflanıyor. 30 000 dosyalık klasör ~930 ms yerine 10 ms. (3) Sürücü köküne çözülen ortam değişkeni (ör. TEMP=D:\) artık bütün sürücüyü "Güvenle silinir" yapamıyor.
  - Testler: `known::*` 14, `prepare_warns_for_known_folder_first` (entegrasyon), Vitest `KnownBadge` 3, `Legend` 3, `vizNodeToRow` 3, silme onayı sıralaması 1; e2e'de grafik sağ tık, ipucu konumu, menü konumu ve renk açıklaması kontrolleri. Görsel inceleme: kullanıcı klasörü salt okunur tarandı, açık ve koyu temada 8'er ekran (`docs/screenshots/known/`). Konsol hatası yok.

## Devam eden

- Yok.

## Eksik kalan

- Yok. (§9'un "temiz ortamda kurulum" maddesi, aşağıda "Test edilemeyen" olarak kayıtlı.)

## Test edilemeyen (neden)

- **Akıllı temizlikte gerçek silme:** gerçek önbellek/geçici dosyaları siler; kullanıcının açık izni olmadan yapılmadı. Silme yolu explorer silmesiyle aynı `fsops` kodudur (uçtan uca test edildi); kural eşleştirme sahte köklerle test edildi.
- **Geri Dönüşüm Kutusu'nu boşaltma:** gerçek kullanıcı verisi; yalnızca boyut sorgusu denendi.
- **Windows Update önbelleği, Windows\Temp, sistem hata raporları:** yönetici izni ve sistem konumu gerektirir.
- **Yönetici olarak yeniden başlatma (kurulu sürümde):** UAC onayını yalnızca kullanıcı verebilir; kullanıcının denemesi gerekiyor. Geliştirme sürümünde düğme artık açıklayıcı bir hata gösteriyor (dev sunucusu kapandığı için yönetici penceresi boş kalıyordu).
- **Temiz ortamda kurulum (Windows Sandbox):** kullanıcı kararıyla ertelendi (sistem ayarı değiştirilmeyecek).

## Bilinen sorunlar

- Zoom önbelleği kuralı eklenmedi: belgelenmiş, güvenli bir konum doğrulanamadı.
- Silme geçmişi geliştirme ve kurulu sürümde ortak dosyadadır (`%LOCALAPPDATA%\com.diskpilot.app\deletions.jsonl`); uçtan uca testin 2 kaydı (test klasörü `Silinecek`) orada görünür.
- Tam C:\ taramasında (1,66 milyon dosya) işlemin en yüksek belleği 167 MB'tır; 150 MB hedefi 500 bin dosya içindir ve orada sağlanıyor (990 bin dosyada 99 MB).
- Kaldırılmış uygulama artıklarında kural sezgiseldir: Windows'un kayıtlarında görünmeyen, kurulum kaydı bırakmayan taşınabilir bir programın ayar klasörü "orta kanıt" olarak listelenebilir. Bu yüzden orta kanıtlılar hiçbir zaman seçili gelmez.
- Tauri, `com.diskpilot.app` kimliğinin `.app` ile bitmesi için macOS uyarısı veriyor; Windows'u etkilemez.

## Test sonuçları (19.12.2026)

| Paket | Geçen | Başarısız | Not |
|---|---|---|---|
| Rust birim (lib) | 38 | 0 | cleanup, duplicates, known (14), leftovers (11), safety |
| Rust entegrasyon (tests/scan_tests.rs) | 15 | 0 | ~10,6 sn |
| Rust ölçüm (`--ignored`) | perf_delete 2, perf_scan 1, known::perf_children 1 | 0 | sınıflandırma: 30 000 dosya 10 ms (kapsamla), 20 ms (tam yol) |
| Vitest | 44 | 0 | format, silme akışı, rozet, renk açıklaması, grafik menüsü, etiket kontrastı (24) |
| TypeScript (`tsc --noEmit`) | — | 0 hata | |
| E2E (`npm run e2e`, gerçek uygulama) | 26 kontrol | 0 | sağ tık menüsü + grafik 19, silme 7 |
| Kurulum duman testi | kur / aç / güncelle / kaldır | 0 | 17.12 (yeni özellik henüz kurulu sürümde değil) |
| Taşınabilir zip | aç / kapat | 0 | 17.12 |

## Karar günlüğü

- **Boyut birimi:** 1 KB = 1024 bayt, etiketler KB/MB/GB — Windows Gezgini ile aynı sayıları göstermek için.
- **Klasör renkleri:** dataviz referans paletinin 8 rengi sabit sırada; 9. ve sonraki klasörler nötr gri. Renk klasöre bağlı.
- **Görselleştirme Canvas 2D ile:** on binlerce dikdörtgende SVG yavaşlar; d3-hierarchy yalnızca yerleşim için.
- **Ağaç tabloda çoklu seçim onay kutularıyla:** yıkıcı bir işlem için seçimin açıkça görünür olması.
- **Tarama sürerken silme kapalı:** canlı anlık görüntü ile silme yarışmasın diye.
- **Pencere görünmez başlar, ilk çizimde gösterilir;** arayüz gösteremezse Rust 3 sn sonra gösterir. İlk gösterimde pencere simge durumundaysa geri açılıp öne alınır (kurulu sürüm arka plandan başlatılınca simge durumunda açılıyordu).
- **Gece CPU kuralı:** kullanıcı uyurken derleme/test/paketleme yapılmaz (kullanıcı isteği).
- **Gezgin tablosu kapsayıcı genişliğine göre sütun gizler** (< 540 px: Pay gizli, < 720 px: Değiştirme gizli): dar pencerede klasör adları tek harfe düşüyordu.
- **GPU gölgelendirici önbelleği varsayılan seçili değil:** Windows'un kendi Disk Temizleme'si de sunar ama silinmesi oyunlarda ilk açılışta takılmaya yol açar; kullanıcı bilerek seçmeli.
- **Temizlik sonucu sayfa değişiminde saklanır:** tarama birkaç saniye sürüyor; sayfadan çıkıp dönmek yeniden tarama gerektirmemeli.
- **Geliştirme sürümünde "Yönetici olarak yeniden başlat" kapalı:** dev sunucusu, ilk pencere kapanınca kapanıyor.
- **İnceleme/test derlemeleri ayrı klasörde** (`.target-review`, `.target-test`): kullanıcının açık penceresinin exe'si kilitli olduğu için aynı klasörde yeniden derleme başarısız oluyordu.
- **Ekran görüntülerinde Mica yerine düz arka plan:** CDP, Windows'un çizdiği Mica'yı yakalayamaz (saydam alanlar beyaz çıkar); gerçek pencere ayrıca ekrandan doğrulandı.
- **Silme paralel (rayon):** tek tek silme 20 000 dosyada ~19 dakika sürüyordu (kullanıcı şikâyeti); paralel silme ve tek açılışta tamponlu günlük ile 1,1–1,3 sn.
- **Sıvı cam tasarım dili:** kullanıcı eski arayüzü "çok klasik" buldu. Mica'ya güvenilmiyor; arka plan uygulamanın kendi aurora gradyanı, paneller yarı saydam ve bulanık.
- **Kurulum Terminal panelinden:** Claude uygulamasının kabuğu %LOCALAPPDATA% ve %APPDATA% yazımlarını kendi paket klasörüne yönlendiriyor; gerçek kurulum yalnızca sanallaştırılmamış bir kabukta yapılabiliyor.
- **Artıklarda yaş tek başına güçlü kanıt değil (17.12):** kullanıcı artıkların temizlik sekmesinde silinmesini istedi. Ama kurulum kaydı bırakmayan programların ayarları da uzun süre değişmeden durabilir. Bu yüzden yalnızca "program dosyası silinmiş" kaydı ya da Program Files'ta kaldırıcısız eski klasör seçili gelir; diğerleri kanıtlarıyla listelenir ama kullanıcı seçer.
- **Taşınabilir zip'teki dosya adı ASCII (BENIOKU.txt):** PowerShell 5.1'in Compress-Archive'ı Türkçe karakterli dosya adını bozuyordu.
- **Klasör güvenlik düzeyleri (19.12):** kırmızı ("Silme") klasörler engellenmez, uyarıyla silinebilir (kullanıcı kararı: kendi videolarını ya da indirilenlerini silmek isteyebilir). Sistemin korumalı yolları ayrı ve değişmedi.
- **Tanınmayan klasör gri:** bilmediğimiz klasöre "güvenli" ya da "silme" demek yanıltıcı olur.
- **Shader önbelleği sarı:** kullanıcı bilmeden silip oyunda 20-30 dk derleme beklemişti.
- **En derin eşleşme kazanır:** Belgeler içindeki `node_modules` "kişisel dosya" değil, "proje paketleri"dir.
- **Grafikteki "Bu klasördeki dosyalar" / "Diğer klasörler" üst klasörün sınıfını "içinde" olarak alır:** yoksa DXCache'in kendi dosyaları güvenlik modunda gri görünüyordu.
- **Renk açıklamasındaki toplamlar ekranda boyanan en alt kutulardan hesaplanır:** ilk düzeyden hesaplanınca Local görünümünde sarı alan 47 GB iken açıklama 23 GB diyordu (görsel incelemede bulundu, teste eklendi).
- **Grafik etiket rengi kontrasta göre (19.12):** eski parlaklık eşiği sarı ve yeşil üstünde beyaz yazı seçiyordu (2,5–2,6:1). Artık koyu ve beyaz yazıdan kontrastı yüksek olan seçilir; klasör modunda da bazı kutularda yazı koyulaştı.
- **Tek parçalı kalıp yok sayılır:** sürücü köküne çözülen bir değişken bütün sürücüyü yeşile boyamasın diye.
