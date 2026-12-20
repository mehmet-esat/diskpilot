# DiskPilot

[English](README.md) · **Türkçe**

DiskPilot, Windows için disk alanı çözümleyici ve temizleyicidir. Hangi klasörlerin yer kapladığını gösterir. Tanıdığı klasörlerin ne olduğunu ve silinip silinemeyeceğini açıklar. Silinebilecek önbellek, geçici dosya ve günlükleri gerekçeleriyle listeler. Yinelenen dosyaları ve kaldırılmış programlardan kalan klasörleri bulur. Silmeden önce iki kez onay ister ve her silmeyi kayda yazar.

**Tauri 2** (Rust) ve **React 19** ile yazıldı. Kurulum dosyası yaklaşık 3,6 MB, uygulama yaklaşık 35 MB bellekle açılır.

---

## İçindekiler

- [Öne çıkanlar](#öne-çıkanlar)
- [Kurulum](#kurulum)
- [Kullanım](#kullanım)
- [Güvenlik renkleri](#güvenlik-renkleri)
- [Güvenlik ilkeleri](#güvenlik-ilkeleri)
- [Klavye kısayolları](#klavye-kısayolları)
- [DiskPilot verileri nerede tutar](#diskpilot-verileri-nerede-tutar)
- [Performans](#performans)
- [Mimari](#mimari)
- [Geliştirme](#geliştirme)
- [Testler](#testler)
- [Bilinen sınırlamalar](#bilinen-sınırlamalar)

---

## Öne çıkanlar

- **Hızlı tarama.** `GetFileInformationByHandleEx(FileIdBothDirectoryInfo)` kullanır ve klasörleri paralel gezer. 824 GB'lık, 1,66 milyon dosyalı C: sürücüsünün tamamı 19,1 saniyede tarandı. En yüksek bellek kullanımı 167 MB oldu.
- **Akış görünümü.** Gezginin varsayılan görünümüdür. Her klasör bir şerit olarak çizilir. Şeridin başlangıçtaki kalınlığı o öğenin kapladığı alanı gösterir. Şeride tıklayınca klasörün içine girilir.
- **Ayrıntılar görünümü.** Aynı konum için klasör ağacı, kutu haritası, halka grafiği, en büyük dosyalar ve dosya türleri.
- **Klasör tanıma.** Yaklaşık 35 bilinen konum ve ad kuralı var: Windows, Program Files, AppData, gölgelendirici önbellekleri, Hugging Face ve Ollama modelleri, Android SDK ve AVD, Gradle, `node_modules`, pip, npm, Yarn, NuGet ve Cargo önbellekleri, Chromium önbellekleri ve dahası. Her birinde ne işe yaradığı ve silinirse ne olacağı yazar.
- **Akıllı temizlik.** Yalnızca belgelenmiş önbellek, geçici dosya ve günlük konumlarını hedefleyen 20'den fazla kural. Her kuralın gerekçesi ve dayanağı görünür.
- **Kaldırılmış uygulama artıkları.** Klasör yalnızca kanıt varsa önerilir: Windows kayıtları programın kaldırıldığını gösteriyorsa. Klasörün eski olması tek başına yetmez.
- **Yinelenen dosyalar.** Önce boyutu, sonra ilk ve son 64 KB'ı, en son tam xxh3-128 özetini karşılaştırır. Sabit bağlantılar (hard link) yinelenen sayılmaz.
- **Komut paleti (Ctrl K).** Herhangi bir sayfaya ya da klasöre atlar. Klasörler boyuta göre süzülebilir, örneğin `önbellek 1gb`.
- **İki adımlı silme.** Önce bir özet, sonra "geri alınamaz" onayı gelir. Korunan yollar asla silinmez.
- **Açık ve koyu tema**, Windows 11 Mica zemini ile.

## Kurulum

| Paket | Nasıl |
|---|---|
| **Kurulum dosyası** | `DiskPilot_1.0.0_x64-setup.exe`'yi çalıştırın. Yalnızca sizin kullanıcınıza kurulur ve yönetici izni istemez. Kurulumdan sonra Başlat menüsünde ve Windows aramasında "DiskPilot" adıyla çıkar. Kaldırmak için: Ayarlar → Uygulamalar → DiskPilot. |
| **Taşınabilir sürüm** | `DiskPilot_1.0.0_x64_portable.zip`'i açıp `DiskPilot.exe`'yi çalıştırın. Hiçbir şey kurulmaz. |

**Gereksinimler:** Windows 10 ya da 11 (64 bit) ve Microsoft Edge WebView2 çalışma zamanı. WebView2 Windows 11'de yerleşik gelir.

Paketleri kendiniz derlemek için [Geliştirme](#geliştirme) bölümüne bakın.

## Kullanım

Sayfalar arasında pencerenin altındaki **gezinme çubuğuyla** geçilir. Ayarlar, başlık çubuğundaki dişli düğmesiyle açılır. Her sayfaya komut paletinden de (**Ctrl K**) ulaşılır.

### Sürücüler

Her sürücünün dolu ve boş alanını bir göstergede gösterir. Boş alan azaldığında uyarır. Buradan bir sürücüyü ya da seçtiğiniz bir klasörü tarayabilirsiniz. Bir tarama yaptıktan sonra, son taramanın en büyük klasörleri ve akıllı temizliğin durumu da bu sayfada görünür.

### Depolama gezgini

- **Akış.** Varsayılan görünüm. Klasörler, bulunduğunuz klasördeki dosyalar ve küçük klasörleri bir araya toplayan "diğer klasörler" satırı (en çok sekiz satır) diskten çıkan renkli şeritler olarak çizilir. Bir klasöre girmek için şeridine ya da satırına tıklayın, geri dönmek için üstteki yolu kullanın. Tam karşılaştırma için boyut ve yüzde her zaman yazılıdır.
- **Ayrıntılar.** Aynı konumun başka biçimleri:
  - **Ağaç.** Toplam boyuta göre sıralıdır. Dosya sayısını, üst klasör içindeki payı ve bütün taramadaki payı gösterir. Klavyeyle kullanılabilir.
  - **Kutu haritası** ve **Halka.** *Klasöre göre* ya da *güvenliğe göre* renklendirilebilir. Hangi rengin ne anlama geldiğini alttaki açıklama gösterir.
  - **En büyük dosyalar** ve **Dosya türleri.**
- Ağaçta ya da grafikte bir klasöre **sağ tıklayınca** şu seçenekler çıkar: Dosya Gezgini'nde aç, Dosya Gezgini'nde göster, içine gir, yolu kopyala, sil. Silme her zaman iki adımlı akıştan geçer.
- Tarama **duraklatılabilir, sürdürülebilir ve iptal edilebilir.**

### Akıllı temizlik

DiskPilot belgelenmiş konumları tarar: geçici dosyalar, tarayıcı önbellekleri, uygulama önbellekleri, günlükler ve hata dökümleri, Windows Update önbelleği ve Geri Dönüşüm Kutusu. Her kategori açılıp dosyaları tek tek görülebilir ve seçilebilir. Dosyaların neden listelendiği de orada yazar. Bazı kategoriler **varsayılan olarak seçili gelmez** ve bir rozetle belirtilir. Örneğin GPU gölgelendirici önbelleği silinirse oyunlarda takılma olabilir.

**Kaldırılmış uygulama artıkları** aynı sayfada listelenir:

- *Güçlü kanıt* (seçili gelir): Windows programın çalıştığını kaydetmiş ama program dosyası artık yok. Ya da Program Files'taki klasörün kaldırıcı kaydı yok ve 30 günden uzun süredir dokunulmamış.
- *Orta kanıt* (asla seçili gelmez): oyun kaydı olabilecek içerik, AppData'daki taşınabilir programlar, ProgramData, son 30 günde değişmiş klasörler, kaldırıldığı doğrulanamayan klasörler.
- Şunlar hiç listelenmez: kurulu bir uygulamayla eşleşen her şey (Programlar ve Özellikler, Mağaza paketleri, Başlat menüsü, görev çubuğu ve masaüstü kısayolları, MuiCache ve Compatibility Assistant kayıtları). Kullanımda olan ya da son 2 günde değişen klasörler ve 200 binden fazla öğe içeren klasörler de listelenmez.

### Yinelenen dosyalar

Bir ya da birkaç klasör seçin. İçeriği aynı olan dosyalar gruplanır. Bir grubun bütün kopyaları aynı anda seçilemez. Her dosya silinmeden hemen önce yeniden doğrulanır.

### Silme geçmişi

Silinen her öğe; tarihi, boyutu ve sonucuyla (silindi, atlandı, hata, kullanımda).

### Ayarlar

- Tema: sistem, açık ya da koyu.
- Silme yöntemi: **kalıcı silme** (varsayılan) ya da **Geri Dönüşüm Kutusu'na taşıma**.
- Yönetici olarak yeniden başlatma. `Windows\Temp`, sistem hata raporları ve Windows Update önbelleği gibi sistem konumları için gerekir.

## Güvenlik renkleri

Tanınan her klasör dört düzeyden birini alır. Bu düzey ağaçta, grafik kutularında, ipuçlarında ve silme onayında görünür.

| Renk | Düzey | Anlamı |
|---|---|---|
| 🟢 Yeşil | **Güvenle silinir** | Önbellek, geçici dosya, günlük. Programlar gerektiğinde yeniden oluşturur. |
| 🟡 Sarı | **Bedeli var, düşün** | Silinebilir ama sonra bedelini ödersiniz: yeniden indirme, önbelleğin baştan kurulması, ilk açılışta takılma. |
| 🔴 Kırmızı | **Silme** | Windows, kurulu programlar, kişisel klasörler. Kendi kararınızla, kırmızı uyarıyı gördükten sonra yine de silebilirsiniz. Korunan yollar ise hiçbir koşulda silinmez. |
| ⚪ Gri | **Tanınmıyor** | DiskPilot bu klasörü tanımıyor. Karar vermeden önce içine bakın. |

Birden çok kural eşleşirse en derin eşleşme kazanır. Tanınan bir klasörün içindekiler üst klasörün düzeyini alır. Grafik yazılarının rengi, iki temada da her düzeyde en az 4,5:1 kontrast verecek biçimde seçilir.

## Güvenlik ilkeleri

1. **Silme her zaman iki kez onaylanır.** 1. adım silinecekleri, toplam boyutu ve öğe sayısını özetler. 2. adımda "geri alınamaz" kutusunu işaretlemeniz gerekir. Onay jetonu tek kullanımlıktır ve 120 saniyede geçersiz olur. Adımların birinde vazgeçerseniz hiçbir şey silinmez. Sonuç özeti nelerin silindiğini, atlandığını ya da hata verdiğini gösterir.
2. **Korunan yollar asla silinmez:** Windows, Program Files, ProgramData kökü, sürücü kökleri, kullanıcı profil klasörlerinin kendileri ve sistem dosyaları. Korunan bir yeri gösteren junction da reddedilir. Bir klasör silinirken içindeki junction'ların hedeflerine dokunulmaz.
3. **Temizlik kuralları yalnızca belgelenmiş konumları hedefler.** Bir dosya yalnızca eski ya da büyük olduğu için gereksiz sayılmaz. Tarayıcıların şifre, çerez, geçmiş ve yer imi dosyaları, belgeler ve sistem dosyaları hiçbir kurala uymaz (testlerle doğrulanır). Açık olan bir tarayıcının önbelleği temizlenmez.
4. **Döngü ve çift sayım yok.** Junction ve sembolik bağlantılar izlenmez. Sabit bağlantılı dosyalar bir kez sayılır; dosyanın hangi yolda sayılacağı her taramada aynı kuralla seçilir.
5. **Her silme kayda geçer.** Silinen her öğe `deletions.jsonl` dosyasına eklenir (aşağıya bakın).
6. **Tarama salt okunurdur.** Tarama diskte hiçbir şeyi değiştirmez.

## Klavye kısayolları

| Tuşlar | İşlev |
|---|---|
| **Ctrl K** | Komut paletini açar |
| **↑ / ↓**, **Enter** | Palet sonuçları arasında gezer, seçileni çalıştırır |
| `<kelimeler> <n>kb\|mb\|gb\|tb` | Palet süzgeci. Örneğin `önbellek 500mb`, adı eşleşen ve en az bu boyuttaki klasörleri gösterir. Türkçe harfleri tam yazmak gerekmez: `onbellek` de `önbellek`i bulur. |
| **↑ / ↓ / ← / →** | Klasör ağacında gezer, klasörü daraltır ya da genişletir |
| **Enter** / **Boşluk** (ağaç) | Klasörün içine girer / satırı seçer ya da seçimi kaldırır |
| **Delete** (ağaç) | Seçilenler için iki adımlı silmeyi başlatır |
| **Esc** | Pencereleri, menüleri ve paleti kapatır |

## DiskPilot verileri nerede tutar

| Ne | Nerede |
|---|---|
| Silme kaydı | `%LOCALAPPDATA%\com.diskpilot.app\deletions.jsonl` |
| Ayarlar (tema, silme yöntemi) ve grafik renk modu | Uygulamanın WebView yerel depolaması |

DiskPilot telemetri göndermez ve internete bağlanmaz.

## Performans

Geliştirme bilgisayarında release derlemesiyle, salt okunur ölçüldü:

| Hedef | Dosya | Süre | En yüksek bellek |
|---|---|---|---|
| C:\ tamamı (824 GB) | 1.658.487 | 19,1 sn (≈ 86.600 dosya/sn) | 167 MB |
| C:\Users | 990.734 | 2,6 sn | 99 MB |
| C:\Windows | 217.189 | 2,1 sn | 50 MB |

Silme (`%TEMP%` altındaki yapay dosyalarla): 20.000 dosya yaklaşık 0,3 saniyede hazırlanıyor, 1,1–1,3 saniyede siliniyor. 1. onay penceresi hemen açılıyor.

## Mimari

```
DiskPilot/
├─ src/                      React 19 + TypeScript arayüz (Vite, Tailwind CSS 4, Zustand, Motion)
│  ├─ App.tsx                pencere kabuğu, tema eşitleme, Ctrl K
│  ├─ store.ts               uygulama durumu (sayfa, tarama, seçim, ayarlar)
│  ├─ components/            TitleBar, Dock, CommandPalette, Dialog, ContextMenu, DriveGauge, tanıma rozetleri
│  │  └─ viz/                Treemap, Sunburst, Legend, palet (canvas grafikleri)
│  ├─ features/              DeleteFlow (iki adımlı silme), temizlik özeti
│  ├─ lib/                   Tauri API bağları, tarama denetleyicisi, biçimlendirme, komut arama
│  └─ pages/                 Home, Cleanup, Duplicates, History, Settings, explorer/ (Akış, ağaç, yan panel)
├─ src-tauri/                Rust arka uç (Tauri 2)
│  └─ src/
│     ├─ scan.rs             paralel tarayıcı, hiyerarşik toplamlar, sabit bağlantılar
│     ├─ platform.rs         Win32 çağrıları: klasör listeleme, sürücüler, kabuk, yönetici olarak başlatma
│     ├─ safety.rs           korunan yol denetimi
│     ├─ fsops.rs            tek kullanımlık jetonla silme, JSONL geçmişi
│     ├─ cleanup.rs          kural motoru (+ cleanup_rules.json)
│     ├─ known.rs            klasör tanıma (+ known_folders.json)
│     ├─ leftovers.rs        kaldırılmış uygulama artıkları, kurulu uygulama envanteri
│     └─ duplicates.rs       boyut → kısmi özet → tam xxh3-128
└─ scripts/                  uçtan uca testler, ekran görüntüsü betikleri, taşınabilir paket
```

Arayüz arka uçla yalnızca Tauri komutları üzerinden konuşur. Diski değiştiren her işlem `safety.rs` denetiminden ve `fsops.rs`'teki jetonlu akıştan geçer.

## Geliştirme

Gerekenler: Node.js, Rust (stable, MSVC araç zinciri) ve Windows için [Tauri 2 ön koşulları](https://v2.tauri.app/start/prerequisites/).

```powershell
npm install
npm run tauri dev        # geliştirme sürümünü çalıştırır
npm run typecheck        # TypeScript denetimi
npm test                 # arayüz birim testleri (Vitest)
npm run e2e              # gerçek uygulamada uçtan uca testler (aşağıya bakın)
npm run tauri build      # kurulum dosyası: src-tauri\target\release\bundle\nsis\
npm run portable         # taşınabilir zip: src-tauri\target\release\bundle\portable\
```

Rust testleri `src-tauri` klasöründe çalışır:

```powershell
cargo test --release                                             # birim + entegrasyon testleri
cargo test --release --test perf_delete -- --ignored --nocapture # silme hızı (yapay dosyalarla)
cargo test --release --test perf_scan -- --ignored --nocapture   # C: taraması (salt okunur)
```

## Testler

- **Rust:** 38 birim ve 15 entegrasyon testi. Kapsadıkları: tarayıcı (junction döngüleri, sabit bağlantılar, Unicode ve 260 karakterden uzun yollar, erişim reddi, duraklat/sürdür/iptal), korunan yollar, silme jetonları, temizlik kuralları, artıklar, yinelenenler ve klasör tanıma.
- **Arayüz:** 9 dosyada 54 Vitest testi (silme akışı, komut arama, akış yerleşimi, renk açıklaması, tanıma rozetleri, biçimlendirme ve diğerleri).
- **Uçtan uca:** `npm run e2e`, `%TEMP%\DiskPilot-test-e2e` altında bir test ağacı kurar. Geliştirme sürümü açık değilse kendisi başlatır ve gerçek WebView2 penceresini CDP üzerinden kullanır. Sağ tık menüsünü, klasörün Dosya Gezgini'nde açılmasını, grafikte sağ tıklamayı, ipucu ve menü konumlarını ve iki adımlı kalıcı silmenin tamamını denetler. Yalnızca kendi başlattığı süreci kapatır.

**Silme içeren bütün testler yalnızca `%TEMP%\DiskPilot-test-*` altında üretilen yapay dosyalarda çalışır.** Gerçek sürücüler yalnızca salt okunur taranır.

İlerleme, ayrıntılı test sonuçları ve karar günlüğü: [PROGRESS.md](PROGRESS.md).

## Bilinen sınırlamalar

- Kalıcı silme (varsayılan) geri alınamaz.
- Windows Update önbelleği, `Windows\Temp` ve sistem hata raporları yönetici izni gerektirir. Ayarlar'dan *Yönetici olarak yeniden başlat*ı kullanın.
- Kullanımdaki (kilitli) dosyalar silinemez. Sonuç özetinde "kullanımda" olarak raporlanır.
- OneDrive gibi eşitleme klasörlerinde yalnızca bulutta duran dosyalar boyuta katılmaz ve asla indirilmez.
- Artık taramasında 200 binden fazla öğe içeren klasörler güvenle değerlendirilemediği için atlanır.
- Kurulum dosyası geliştirme bilgisayarında denendi (kurulum, açılış, üstüne kurulum, kaldırma); temiz bir Windows kurulumunda henüz denenmedi.
- Arayüz yalnızca Türkçedir.
