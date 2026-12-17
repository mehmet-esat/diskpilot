# DiskPilot

DiskPilot, Windows için disk alanı çözümleyici ve temizleyicidir. Diskte yer kaplayan klasörleri boyuta göre sıralar ve haritada gösterir. Güvenle silinebilecek önbellek, geçici dosya ve günlükleri gerekçeleriyle listeler. Yinelenen dosyaları ve kaldırılmış programlardan kalan klasörleri bulur. Her silme iki onaydan geçer ve kayda yazılır.

Tauri 2 (Rust) ve React ile yazıldı. Kurulum yaklaşık 3,6 MB; uygulama yaklaşık 35 MB bellekle açılır.

## Kurulum

- **Kurulum dosyası:** `DiskPilot_1.0.0_x64-setup.exe`'yi çalıştırın. Kurulum yalnızca sizin kullanıcınıza yapılır ve yönetici izni istemez. Uygulama Başlat menüsünde ve Windows aramasında "DiskPilot" adıyla çıkar. Kaldırmak için Ayarlar → Uygulamalar → DiskPilot.
- **Taşınabilir sürüm:** `DiskPilot_1.0.0_x64_portable.zip`'i açıp `DiskPilot.exe`'yi çalıştırın; kurulum gerekmez.
- **Gereksinim:** Windows 10/11 (64 bit) ve Microsoft Edge WebView2 çalışma zamanı. WebView2 Windows 11'de yerleşiktir.

## Kullanım

| Ekran | Ne yapar |
|---|---|
| **Sürücüler** | Sürücülerin doluluğunu gösterir. Bir sürücüye ya da istediğiniz klasöre tarama başlatır. |
| **Depolama gezgini** | Klasörleri toplam boyuta göre azalan sırada ağaç olarak gösterir: boyut, dosya sayısı, üst klasör içindeki ve toplam içindeki pay. Ayrıca kutu haritası, halka grafiği, en büyük dosyalar ve dosya türleri görünümleri var. Sağ tıklayınca Dosya Gezgini'nde açma ya da gösterme, klasörün içine girme, yolu kopyalama ve silme seçenekleri çıkar. Taramayı duraklatabilir, sürdürebilir ve iptal edebilirsiniz. |
| **Akıllı temizlik** | Belgelenmiş önbellek, geçici dosya, günlük, tarayıcı önbelleği ve Windows Update önbelleği konumlarını tarar. Her kuralın gerekçesi ve dayanağı görünür; kategoriler açılıp dosya dosya seçilebilir. Kaldırılmış uygulama artıkları da burada listelenir. |
| **Yinelenen dosyalar** | Seçtiğiniz klasörlerde içeriği bire bir aynı dosyaları bulur: önce boyuta, sonra baş ve son 64 KB'a, sonra tam xxh3-128 özetine bakılır. Bir grubun tüm kopyaları aynı anda seçilemez. |
| **Silme geçmişi** | Silinen her öğe; tarihi, boyutu ve sonucuyla. |
| **Ayarlar** | Tema (sistem, açık, koyu), silme yöntemi (kalıcı silme ya da Geri Dönüşüm Kutusu'na taşıma), yönetici olarak yeniden başlatma. |

## Güvenlik ilkeleri

- **Silme her zaman onaylıdır.** Varsayılan yöntem doğrudan kalıcı silmedir. Ayarlar'dan Geri Dönüşüm Kutusu'na taşıma seçilebilir; o zaman alan, kutu boşaltılınca açılır. Kalıcı silmede 1. onay silinecekleri, toplam boyutu ve öğe sayısını özetler. 2. onayda "geri alınamaz" kutusunu işaretlemeniz gerekir. Sonuç özeti nelerin silindiğini, atlandığını ya da hata verdiğini gösterir. Onaylardan birinde vazgeçerseniz hiçbir şey silinmez.
- **Korunan yollar asla silinmez:** Windows, Program Files, ProgramData kökü, sürücü kökleri, kullanıcı profil klasörlerinin kendileri ve sistem dosyaları. Korunan bir yeri gösteren junction da reddedilir. Bir klasör silinirken içindeki junction'ın hedefine dokunulmaz.
- **Temizlik kuralları yalnızca belgelenmiş konumları hedefler.** Bir dosya yalnızca eski ya da büyük olduğu için gereksiz sayılmaz. Tarayıcıların şifre, çerez, geçmiş ve yer imi dosyaları, belgeler ve sistem dosyaları hiçbir kurala uymaz (testle doğrulanır). Bir tarayıcı açıksa onun önbelleği temizlenmez. Silinince oyunlarda takılmaya yol açabilen GPU gölgelendirici önbelleği seçili gelmez.
- **Kaldırılmış uygulama artıkları kanıtla listelenir.** Kurulu uygulamalar listesinde (Programlar ve Özellikler, Mağaza paketleri, Başlat menüsü ve masaüstü kısayolları, Windows'un "çalıştırılan programlar" kayıtları) karşılığı olan, bir programın ya da hizmetin kullandığı ya da son 2 günde değişen klasör hiç listelenmez. Yalnızca güçlü kanıtlı olanlar seçili gelir. Güçlü kanıt şunlardan biridir:
  - Windows bu programın çalıştığını kaydetmiş ama program dosyası artık diskte yok.
  - Klasör Program Files'ta, kaldırıcı kaydı yok ve uzun süredir dokunulmamış.

  Oyun kaydı, taşınabilir program ya da ProgramData verisi olabilecek klasörler siz seçmedikçe silinmez.
- **Junction ve sembolik bağlantılar izlenmez,** bu yüzden tarama döngüye girmez. Sabit bağlantılı (hard link) dosyalar bir kez sayılır.
- Her silme `%LOCALAPPDATA%\com.diskpilot.app\deletions.jsonl` dosyasına yazılır.

## Bilinen sınırlamalar

- Kalıcı silme (varsayılan) geri alınamaz.
- Windows Update önbelleği, Windows\Temp ve sistem hata raporları yönetici izni gerektirir. Bu kategoriler için uygulamayı Ayarlar'dan yönetici olarak yeniden başlatın.
- Kullanımdaki (kilitli) dosyalar silinemez; sonuç özetinde "kullanımda" diye raporlanır.
- OneDrive gibi bulut eşitleme klasörlerinde yalnızca bulutta duran dosyalar boyuta katılmaz ve indirilmez.
- Kaldırılmış uygulama artıklarında 200 binden fazla öğe içeren çok büyük klasörler güvenle değerlendirilemediği için listelenmez.
- Temiz bir Windows kurulumunda (Windows Sandbox) deneme yapılmadı; kurulum, açılış, güncelleme ve kaldırma geliştirme bilgisayarında denendi.

## Geliştirme

```powershell
npm install
npm run tauri dev        # geliştirme sürümü
npm test                 # arayüz birim testleri (Vitest)
npm run typecheck        # TypeScript denetimi
npm run e2e              # uçtan uca testler (Playwright, gerçek uygulama; yalnızca %TEMP%\DiskPilot-test-e2e)
npm run tauri build      # kurulum dosyası: src-tauri\target\release\bundle\nsis\
npm run portable         # taşınabilir zip: src-tauri\target\release\bundle\portable\
```

Rust testleri `src-tauri` klasöründe çalışır:

```powershell
cargo test --release                                             # birim + entegrasyon testleri
cargo test --release --test perf_delete -- --ignored --nocapture # silme hızı (yapay dosyalarla)
cargo test --release --test perf_scan -- --ignored --nocapture   # C: taraması (salt okunur)
```

Silme içeren bütün testler `%TEMP%\DiskPilot-test-*` altında üretilen yapay dosyalarda çalışır. Gerçek sürücüler yalnızca salt okunur taranır.

İlerleme, test sonuçları ve karar günlüğü: [PROGRESS.md](PROGRESS.md).
