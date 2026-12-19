# Klasör tanıma ve güvenlik renkleri — kısa tasarım (19.12.2026)

## Neden
Kullanıcı bir klasörün ne olduğunu bilmeden silip sonra bedelini ödüyor. Örneğin shader önbelleğini silince oyun açılışında 20-30 dakika bekliyor.
DiskPilot her klasör için şunları söylemeli: bu klasör ne, silinirse ne olur, silinebilir mi.
Grafiklerdeki renklerin anlamı yazmıyor. Grafikten doğrudan silme de yapılamıyor.

## Hedefler
- Tanınan klasörlere ad ve açıklama ("Ne işe yarar", "Silinirse ne olur") ile dört düzeyden biri verilir:
  - **safe**: yeşil, güvenle silinir.
  - **caution**: sarı, bedeli var, düşün.
  - **keep**: kırmızı, silme.
  - **tanınmıyor**: gri. Tanınmayan klasöre asla yeşil ya da kırmızı denmez.
- Açıklama ağaç listesinde (rozet ve ipucu), grafik ipucunda ve silme onayının 1. adımında (uyarı olarak) görünür.
- Kutu haritası ve halka için renk modu seçimi olur: "Klasöre göre" (bugünkü renkler) ve "Güvenliğe göre". İki modda da renk açıklaması (lejant) bulunur.
- Grafikte sağ tıkla ağaçtakiyle aynı menü açılır (Aç, Gezgin'de göster, İçine gir, Yolu kopyala, Sil…). Silme mevcut iki onaylı akıştan geçer.
- **Kullanıcı kararı:** Kırmızı klasörler engellenmez, uyarıyla silinebilir. Sistemin korumalı yolları (`safety.rs`) bugünkü gibi asla silinmez.

## Hedef dışı
- "Bu taramada tanınan klasörler" listesi sekmesi. Önerildi, kullanıcı istemedi.
- Uygulamaya özel kaldırma (ollama rm, Device Manager). Bunlar yalnızca açıklama metninde öneri olarak yazılır.

## Yaklaşımlar
1. **Seçilen: Rust tarafında tek bilgi dosyası** (`known_folders.json`, `include_str!`). Temizlik kuralları da buna katkı verir: `defaultOff` olan kurallar caution, diğerleri safe sayılır (dosya süzgeçli kurallar hariç). Satırlar ve grafik düğümleri sınıf bilgisiyle gelir, silme hazırlığı uyarıyı aynı kaynaktan ekler. Tek kaynak olur ve Rust testleriyle sınanır.
2. Yalnızca arayüzde bir TS tablosu. %LOCALAPPDATA% gibi değişkenleri çözmek yine Rust gerektirir, silme uyarısı da arka uçta tutarlı olmaz. Bu yüzden elendi.

## Kurallar
- Eşleştirme türleri: tam yol (ortam değişkenli, `*` tek bir parçaya uyar) ve klasör adı (ör. `Cache_Data`, `GPUCache`, `node_modules`).
- `subtree: true` ise alt klasörler de aynı sınıfı "içinde" olarak alır. `false` ise (ör. AppData) yalnızca klasörün kendisi sınıflanır.
- En derin eşleşme kazanır. Aynı derinlikte bilgi dosyası, temizlik kuralının önüne geçer.
- Açıklamalar Türkçe, kısa ve somut olur (ör. shader: "her oyun ilk açılışta gölgelendiricileri yeniden derler, büyük oyunlarda 10-30 dk sürebilir").

## Geliştiriciye kalanlar
Rozetin görünümü, renk tonları (açık/koyu temada okunur olmalı), lejant yerleşimi, başlangıçtaki ~50 konumun metinleri.
