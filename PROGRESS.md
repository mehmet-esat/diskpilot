# DiskPilot — İlerleme

Son güncelleme: 13.12.2026 12:10 · Şu anki aşama: son kontroller (§9)

## Tamamlanan (testle doğrulandı)

Rust çekirdeği — `cargo test`: **33 test geçti, 0 başarısız** (19 birim + 14 entegrasyon). Tüm silme testleri `%TEMP%\DiskPilot-test-*` altında üretilen yapay dosyalarda çalıştı.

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
- **Kaldırılmış uygulama artıkları:** kurulu uygulamayla eşleşen, beyaz listedeki, kullanımdaki ya da son 90 günde değişen klasör aday olmuyor.
- **Arayüz — görsel inceleme (§4.1):** gerçek uygulamada (WebView2 + CDP) tüm ekranlar açık ve koyu temada 1280×800'de, ana ekranlar 1000×660 (en küçük pencere) boyutunda görüntülendi ve incelendi; 34 + 4 ekran görüntüsü `docs/screenshots/` altında (git dışı). Gerçek pencere ayrıca ekrandan yakalanıp Mica'nın açık/koyu temada doğru çizildiği doğrulandı. Konsol hatası yok.
- **Uçtan uca kalıcı silme (scripts/e2e-delete.mjs):** gerçek uygulamada test ağacındaki `Silinecek` klasörü seçildi → 1. onay özeti → "geri alınamaz" onayı → silme. **7/7 kontrol geçti:** özet hedef yolu gösteriyor, onay kutusu işaretlenmeden düğme kapalı, klasör diskten kalktı, kardeş klasörlere dokunulmadı, ağaç güncellendi, silme geçmişine yazıldı.
- **Kurulum dosyası:** `npm run tauri build` → `src-tauri/target/release/bundle/nsis/DiskPilot_1.0.0_x64-setup.exe` (3,55 MB). Bu bilgisayarda duman testi geçti: sessiz kurulum (çıkış 0, kullanıcı başına, yönetici izni gerekmez) → uygulama 250 ms'de görünür, önde ve normal boyutta açıldı (35 MB bellek) → üstüne yeniden kurulum → sessiz kaldırma (klasör, kaldırma kaydı, Başlat menüsü kısayolu temizlendi).
- **Uygulama simgesi:** DiskPilot logosundan üretildi (`src-tauri/app-icon.svg` → `npx tauri icon`).

## Devam eden (§9 için kalanlar)

- **Performans ölçümü:** release sürümüyle C: taraması (salt okunur) süresi ve bellek kullanımı henüz ölçülmedi (hedef: 500 bin dosya < 15 sn, çekirdek bellek < 150 MB).
- **README:** kurulum, kullanım, güvenlik ilkeleri, bilinen sınırlamalar henüz yazılmadı.
- **E2E'nin `npm` betiği olarak toplanması:** `scripts/shots.mjs`, `shots-small.mjs`, `e2e-delete.mjs` var; tek komutla çalışan bir `npm run e2e` henüz yok.
- **Gezgin'de göster / aç düğmeleri** gerçek uygulamada elle denenmedi.

## Eksik kalan

- Taşınabilir exe ayrıca paketlenmedi (release exe `target/release/diskpilot.exe` tek başına çalışır ama WebView2 gerektirir; ayrı bir zip hazırlanmadı).

## Test edilemeyen (neden)

- **Akıllı temizlikte gerçek silme:** gerçek önbellek/geçici dosyaları siler; kullanıcının açık izni olmadan yapılmadı. Silme yolu explorer silmesiyle aynı `fsops` kodudur (uçtan uca test edildi); kural eşleştirme sahte köklerle test edildi.
- **Geri Dönüşüm Kutusu'nu boşaltma:** gerçek kullanıcı verisi; yalnızca boyut sorgusu denendi.
- **Windows Update önbelleği, Windows\Temp, sistem hata raporları:** yönetici izni ve sistem konumu gerektirir.
- **Yönetici olarak yeniden başlatma (kurulu sürümde):** UAC onayını yalnızca kullanıcı verebilir; kullanıcının denemesi gerekiyor. Geliştirme sürümünde düğme artık açıklayıcı bir hata gösteriyor (dev sunucusu kapandığı için yönetici penceresi boş kalıyordu).
- **Temiz ortamda kurulum (Windows Sandbox):** kullanıcı kararıyla ertelendi (sistem ayarı değiştirilmeyecek).

## Bilinen sorunlar

- Zoom önbelleği kuralı eklenmedi: belgelenmiş, güvenli bir konum doğrulanamadı.
- Silme geçmişi geliştirme ve kurulu sürümde ortak dosyadadır (`%LOCALAPPDATA%\com.diskpilot.app\deletions.jsonl`); uçtan uca testin 2 kaydı (test klasörü `Silinecek`) orada görünür.
- Tauri, `com.diskpilot.app` kimliğinin `.app` ile bitmesi için macOS uyarısı veriyor; Windows'u etkilemez.

## Test sonuçları (13.12.2026)

| Paket | Geçen | Başarısız | Not |
|---|---|---|---|
| Rust birim (lib) | 19 | 0 | cleanup, duplicates, leftovers, safety |
| Rust entegrasyon (tests/scan_tests.rs) | 14 | 0 | ~10,5 sn |
| Vitest (format + silme akışı arayüzü) | 10 | 0 | ~2 sn |
| TypeScript (`tsc --noEmit`) | — | 0 hata | |
| E2E silme (gerçek uygulama) | 7 kontrol | 0 | scripts/e2e-delete.mjs |
| Kurulum duman testi | kur / aç / güncelle / kaldır | 0 | NSIS, kullanıcı başına |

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
