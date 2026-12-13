# DiskPilot — İlerleme

Son güncelleme: 13.12.2026 (gece oturumu)

## Tamamlanan (testle doğrulandı)

Rust çekirdeği — `cargo test`: **33 test geçti, 0 başarısız** (19 birim + 14 entegrasyon). Tüm silme testleri `%TEMP%\DiskPilot-test-*` altında üretilen yapay dosyalarda çalıştı.

- **Tarayıcı (scan.rs, platform.rs):** `GetFileInformationByHandleEx(FileIdBothDirectoryInfo)` ile listeleme, hiyerarşik toplamlar (her ebeveyn = kendi dosyaları + çocuklar), kökün çocukları yalnızca üst düzey klasörler.
- **Junction / sembolik bağlantı:** izlenmez, sayılmaz, `LINK` olarak işaretlenir; ata klasöre dönen junction, birbirini gösteren junction çifti ve kök junction testleri geçti (sonsuz tarama yok).
- **Sabit bağlantılar (hard link):** bir kez sayılır, sahibi belirleyici biçimde alfabetik en küçük yol; 1–8 iş parçacığıyla 20 tekrar aynı sonucu verdi; en büyük dosyalar listesinde tek görünür.
- **Unicode, 260+ karakter uzun yollar, sonu noktayla biten adlar** doğru sayılıyor.
- **Erişim reddi:** klasör `DENIED`, üstleri `PARTIAL_BELOW` işaretleniyor; tarama sürüyor.
- **Duraklat / sürdür / iptal** ve **derinlik sınırı** testleri geçti.
- **Güvenlik denetimi (safety.rs):** Windows, Program Files, ProgramData, sürücü kökleri, profil klasörleri, sistem dosyaları reddediliyor; korunan yola giden junction reddediliyor; sonu nokta/boşlukla biten yollar reddediliyor.
- **Silme akışı (fsops.rs):** iki onay olmadan silmiyor (1. onay ve "geri alınamaz" onayı ayrı ayrı denetleniyor), jeton tek kullanımlık ve 120 sn geçerli, iki adımın herhangi birinde vazgeçince hiçbir şey silinmiyor, klasör içindeki junction silinirken hedefi korunuyor, salt okunur dosya siliniyor, kilitli dosya "kullanımda" hatasıyla raporlanıyor ve uygulama çökmüyor, her öğe JSONL geçmişine yazılıyor.
- **Temizlik kural motoru (cleanup.rs + cleanup_rules.json):** 20+ kural, her kuralın gerekçesi ve dayanağı var; hiçbir kural kişisel klasörü hedeflemiyor (testle zorlanıyor). Chrome kuralı sahte profilde yalnızca önbelleği buluyor; `Login Data`, `Cookies`, `History`, `Bookmarks` ve önbelleğe düşmüş hassas adlı dosya hariç tutuluyor; benzer adlı komşu klasör eşleşmiyor. Tarayıcı açıkken kategori kilitleniyor. Geçici dosyada 24 saat süzgeci yalnızca daraltıyor ve belge türleri her zaman hariç. Önbellek içindeki junction izlenmiyor. Yönetici gerektiren kural yönetici değilken engelleniyor.
- **Yinelenen dosyalar (duplicates.rs):** boyut → ilk+son 64 KB → tam xxh3-128; aynı boyutta ortası farklı dosya ayrılıyor; hard link yinelenen sayılmıyor; bir grubun tüm kopyaları seçilemiyor; silmeden önce yeniden doğrulama, tarama sonrası değişen dosyayı yakalıyor.
- **Kaldırılmış uygulama artıkları (leftovers.rs):** kurulu uygulamayla eşleşen, beyaz listedeki, kullanımdaki ya da son 90 günde değişen klasör aday olmuyor; yalnızca "eski" olmak yeterli değil (testle doğrulandı). Gerçek kayıt defteri envanteri okunabiliyor.

## Devam eden

- **Arayüz (React):** tüm sayfalar yazıldı — Sürücüler (kokpit göstergesi), Depolama gezgini (sanal kaydırmalı ağaç tablo, kutu haritası, halka grafik, en büyük dosyalar, dosya türleri, canlı tarama ilerlemesi), Akıllı temizlik (kategoriler, kural gerekçeleri, dosya önizleme, artıklar, Geri Dönüşüm Kutusu), Yinelenen dosyalar, Silme geçmişi, Ayarlar, iki onaylı silme penceresi, bildirimler, özel başlık çubuğu, açık/koyu tema, Mica.
  **Henüz derlenmedi, çalıştırılmadı ve görsel olarak incelenmedi** — bu yüzden "Tamamlanan"a yazılmadı. Neden: gece CPU yükü fan sesiyle kullanıcıyı uyandırdı; kullanıcı ağır işleri sabaha bırakmamı istedi.
- Tauri yapılandırması (pencere 1280×820, çerçevesiz, Mica, CSP, NSIS kurulum ayarları) yazıldı, derlenmedi.

## Sabah yapılacaklar (CPU yoğun, sırayla)

1. `npx tsc --noEmit` → tür hatalarını düzelt.
2. `npx vitest run` → biçimlendirme ve silme akışı arayüz testleri.
3. `cargo test` (lib.rs değişiklikleri sonrası) ve `npm run tauri dev` ile gerçek uygulamayı aç.
4. Her ekranı açık/koyu temada 1280×800, 1920×1080, 1024×700'de ekran görüntüsüyle incele; hataları düzelt (`docs/screenshots/`).
5. Uçtan uca: `%TEMP%\DiskPilot-test-*` altında yapay ağaç üret, uygulamada tara, sil, sonucu doğrula.
6. `npm run tauri build` → NSIS kurulum dosyası; yerel kurulum/kaldırma duman testi.

- Bileşen vitrini (plan §4.1) yazıldı: geliştirme sunucusunda `?showcase` ile açılır, üretim paketinde erişilemez. Henüz görüntülenmedi.
- `scripts/make-test-tree.ps1`: uçtan uca test için `%TEMP%\DiskPilot-test-e2e` altında yinelenen dosyalar, hard link, junction döngüsü, Türkçe adlar ve 260+ karakterlik yol içeren yapay ağaç üretir (`-Remove` ile kaldırır). Henüz çalıştırılmadı.

## Eksik kalan

- Uygulama simgesi hâlâ Tauri şablonundaki simge; DiskPilot logosundan `.ico`/`.png` üretilecek (`npx tauri icon`).
- E2E testleri (Playwright + WebView2 CDP) yazılmadı.

## Test edilemeyen (neden)

- **Geri Dönüşüm Kutusu'nu boşaltma:** gerçek kullanıcı verisine dokunacağı için gerçek boşaltma test edilmeyecek; yalnızca boyut sorgusu ve akış bağlantısı denenecek.
- **Windows Update önbelleği, Windows\Temp, sistem hata raporları:** yönetici izni ve sistem konumu gerektirir; yalnızca sahte köklerle kural motoru testi yapıldı.
- **Windows Sandbox / temiz ortam kurulum testi:** kullanıcı kararıyla ertelendi (Sandbox bu bilgisayarda etkin değil, sistem ayarı değiştirilmeyecek).

## Bilinen sorunlar

- Arayüz derlenmediği için olası tür/derleme hataları bilinmiyor.
- Zoom önbelleği kuralı eklenmedi: belgelenmiş, güvenli bir konum doğrulanamadı.

## Test sonuçları

| Paket | Geçen | Başarısız | Not |
|---|---|---|---|
| Rust birim (lib) | 19 | 0 | cleanup, duplicates, leftovers, safety |
| Rust entegrasyon (tests/scan_tests.rs) | 14 | 0 | ~10,5 sn |
| Vitest | — | — | yazıldı, çalıştırılmadı |

## Karar günlüğü

- **Boyut birimi:** 1 KB = 1024 bayt, etiketler KB/MB/GB — Windows Gezgini ile aynı sayıları göstermek için.
- **Klasör renkleri:** dataviz referans paletinin 8 rengi sabit sırada; 9. ve sonraki klasörler nötr gri. Renk klasöre bağlı (silme sonrası kalanların rengi değişmez).
- **Görselleştirme Canvas 2D ile:** on binlerce dikdörtgende SVG yavaşlar; d3-hierarchy yalnızca yerleşim için.
- **Ağaç tabloda çoklu seçim onay kutularıyla:** silme gibi yıkıcı bir işlem için seçimin açıkça görünür olması tercih edildi.
- **Tarama sürerken silme kapalı:** canlı anlık görüntü ile silme yarışmasın diye.
- **Pencere görünmez başlar, ilk çizimde gösterilir;** arayüz gösteremezse Rust 3 sn sonra gösterir (beyaz ekran yanıp sönmesi ve "açılmayan pencere" riskine karşı).
- **Gece CPU kuralı:** kullanıcı uyurken derleme/test/paketleme yapılmaz, sabaha bırakılır (kullanıcı isteği).
