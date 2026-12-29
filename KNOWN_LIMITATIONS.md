# Bilinen sınırlar

## Henüz kanıtlanmayanlar

- İki gerçek simülatörle ve farklı ağlar üzerinden ortak uçuşu geliştiriciler denedi. Aşağıdaki kontrol sayıları ise tek bilgisayarda, bir uçta gerçek uçak diğer uçta sahte uçak ile yapılan ölçümlerden gelir.
- AP, A/THR, LOC ve APPR'nin kurulması ve devreye girmesi denendi. LOC ve APPR yakalaması, otomatik iniş ve pas geçme denenmedi.
- 431 kontrolün hepsi gerçek uçak ile sahte uçak arasında iki yönde denendi ve çalıştı. Basışlarda komutun karşı uçağa ulaştığı ölçüldü; her düğmenin uçaktaki sonucu ayrıca incelenmedi.
- 1.2 ile gelen motor gücü, A/THR, tablet, yer ekipmanı ve MCDU düzeltmeleri henüz iki gerçek simülatörle uçulmadı.
- LOC, ILS frekansı ayarlı değilken kurulu kalmaz: uçak düğmeyi kendisi söndürür. 1.2'de ILS'li bir yaklaşma denenmedi.
- Motor arızaları eşitlenmez ve denenmedi.
- Tüm kullanıcılar için kurulu sürümün uygulama içinden güncellenmesi yönetici izni ister; bu yol gerçek bir izin penceresiyle denenmedi. Yalnızca kendin için kurulumda denendi.
- Ses modları gerçek mikrofon ve kulaklıkla dinlenmedi; sinyal ölçümleriyle sınandı.
- Kabin çağrı düğmelerinin iki uçakta da basıldığı görüldü; zil sesi dinlenmedi.
- Otomatik internet bağlantısını geliştiriciler farklı ağlar üzerinden denedi. Her ağ ve modem türünde çalışacağı garanti edilemez.
- Ditching, tahliye seçici ve FADEC yer gücü gibi düğmelerde yalnızca konumun yerine oturduğu görüldü; uçuştaki etkileri denenmedi.

## Uçağın izin vermedikleri

- Uçak gaz kolunun yerini hiçbir değişkende bildirmez. CoFly kolu hareketlerinden izler; oturum başında iki kolu bir kez oynatmak gerekir. İzleyen pilotun kokpitinde kolun görüntüsü motor gücünden bir süre farklı kalabilir; güç uçuran pilotunkidir.
- İzleyen uçakta A/THR açıkken CoFly onun motor komutunu durdurur. A/THR ışığı ve FMA açık kalır.
- Havada yunuslama trimini uçağın kendi uçuş kontrol bilgisayarı yönetir ve dışarıdan yazılan değeri geri alır. Bu yüzden trim yalnızca yerde eşitlenir.
- Yangın kolu çekilince motor veya APU iki uçakta da gerçekten durur. Kolu geri itmek yeniden çalıştırmaz.
- Autobrake yalnızca hidrolik basınç varken kurulur. Basınç yokken uçak değeri hemen sıfırlar; bu gerçek uçağın davranışıdır. İki uçakta basınç farklıysa autobrake Tanılama'da fark olarak görünür.
- FMS'in içi okunamaz ve yazılamaz. Uçuş planı MCDU tuşları tekrarlanarak paylaşılır; bu nedenle iki uçağın aynı AIRAC verisiyle ve aynı durumdan başlaması gerekir.
- İki pilot aynı MCDU'ya aynı anda yazarsa tuşlar iki uçakta farklı sıraya girebilir. Her pilot kendi MCDU'sunu kullanmalı.
- SimBrief'ten MCDU'ya yalnızca INIT A alanları yazılır: kalkış/varış, uçuş numarası, cost index, seyir irtifası. Rota, yakıt ve performans elle girilir. Uçağın kendi SimBrief aktarımı kullanılırsa iki pilot da ayrı ayrı yapmalıdır.
- Tabletin açık sayfası, güç düğmesi, yazılan metinler ve iniş performansı ekranı hiçbir değişkende görünmez; eşitlenemez. Tabletin uçağa yazdığı değerler eşitlenir: yük, yakıt, kapılar, yer ekipmanı, uçak ayarları ve kalkış performansı.
- Tepsiler, kolçaklar ve koltuk hareketi uçakta yalnızca görseldir; dışarıya değişken veya çalışan bir olay vermez. Eşitlenemez.
- Pushback ve DCDU tuşları eşitlenmez. IDG ayırma, acil jeneratör testi, RAT, söndürücü tüpleri ve tahliye komutu geri alınamadığı için bilinçli olarak eşitlenmez. Tam liste: [AIRCRAFT_SUPPORT.md](AIRCRAFT_SUPPORT.md).
- Ekran parlaklığı ve ses paneli kişisel ayar sayılır, bilinçli olarak eşitlenmez.

## Avatarlar

MSFS 2024, eklentilerin başka bir oyuncunun avatarını oluşturmasına izin vermez. Kendi avatarının konumu okunabilir. CoFly bu konumu diğer pilota gönderir ve istenirse o noktada yüklü bir simülatör nesnesi gösterir (Ayarlar, Genel). Standart kurulumda insan modeli olan bir nesne bulunmadığından bu özellik kapalı gelir. Kokpitte diğer pilot görünmez.

## Bağlantı

- Otomatik bağlantı, CoFly'a ait olmayan ücretsiz servislere dayanır: buluşma için herkese açık Nostr aktarıcıları, adres bulma için STUN (Google, Cloudflare), yedek yol için SSH tünelleri (Serveo, Pinggy). Hiçbirinin çalışma garantisi yoktur ve kurallarını değiştirebilirler. Biri kapalıysa sıradaki denenir. Tamamen bağımsız olmak isteyen kendi relay'ini kurabilir.
- Yedek yol doğrudan bağlantıdan yavaştır: ölçülen gidiş dönüş yaklaşık 250 ms. Pinggy tüneli 60 dakikada bir kapanır; bağlantı kendiliğinden yenisiyle kurulur ve bu sırada kısa bir kopma olur.
- Bu servisler IP adresini ve şifreli verinin boyutunu görür; tünel adresinin içinde oturumu açanın IP adresi yer alır. Kodu ve kokpit verisini göremezler. Ayarlar, Bağlantı bölümünden kapatılabilir.
- Dışarı giden 443 (wss), 22 (ssh) ve UDP trafiğini tümüyle engelleyen kurumsal ağlarda bağlantı kurulamayabilir.
- Relay içeriği okuyamaz. Kötü niyetli bir relay araya girip katılma kodunu çevrimdışı tahmin etmeyi deneyebilir; kod oturumla birlikte geçersizleştiği için bu çok yüksek işlem gücü ister. Yine de güvenilen bir relay kullanılmalı.
- Doğrudan bağlantıda IP adresi diğer pilota görünür ve genel STUN sunucuları (Google, Cloudflare) kullanılır. Ayarlar'dan kapatılabilir.
- MSFS yerleşik ATC'nin mesaj metinlerini ve fareyle seçilen yanıtları eklentilere vermez. Yalnızca klavyeyle verilen menü yanıtları (0 ile 9) taşınır. İki simülatörün ATC'si birbirinden habersizdir ve farklı talimat verebilir; ATC'yle tek pilot konuşmalı, izinler ortak nota yazılmalı. ATIS metni okunamaz.
- İntercom yalnızca mürettebat arasındadır.

## Kurulum

- **Kurulum dosyası ve uygulama imzalı değildir.** İmzalama desteği hazırdır, ancak güvenilir bir otoriteden alınmış kod imzalama sertifikası gerekir ve elimizde yoktur. Windows SmartScreen uyarı gösterebilir, Smart App Control açıksa uygulamayı engelleyebilir. Seçenekler: [INSTALLATION.md](INSTALLATION.md#kod-imzalama).
- Uygulama içi güncelleme GitHub'ın verdiği SHA-256 değerine dayanır. Dosya imzasız olduğu için yayıncı kimliği ayrıca doğrulanamaz.
