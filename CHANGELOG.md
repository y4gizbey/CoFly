# Değişiklikler

## 1.1.1

İki pilot da bu sürümü kullanmalı.

- Gaz kolları motor çalışırken de doğru eşitleniyor. Önceki sürüm motorun aldığı komutu kolun yeri sanıyordu; A/THR devredeyken kollar kayıyordu.
- İniş takımı kolu uçuşta iki yönde çalışıyor.
- Otopilot durumu eşitlenirken karşı uçakta otopilotun açılıp kapanması giderildi.
- İki pilot aynı gaz kolunu aynı anda oynatınca kokpitlerin farklı kalması giderildi.
- Kabin basınç modu doğru düğmeden okunuyor.
- Hız ile Mach gösterimi arasında geçerken yanlış değer gönderilmesi giderildi.
- Kokpitte basılı kalan düğmelere (ECAM RCL, ALL, T.O CONFIG, kabin çağrıları) karşı pilotun basışı artık işliyor.
- 386 kontrolün 385'i gerçek uçakta iki yönde denendi. Yunuslama trimi motorlar kapalıyken doğrulanamadı.
- Doğrudan bağlantıdan sonra uygulama kapanırken görülen bellek hatasına karşı ağ modülü artık düzgün kapatılıyor.
- Hakkında bölümüne "Support CoFly" butonu eklendi.
- CoFly artık MIT lisanslı. Kullanılan paketlerin lisansları kurulumla birlikte gelir.
- Kaynaktan çalıştırılan pencerede de CoFly ikonu görünüyor.

## 1.1.0

1.0.0 ile aynı oturumda kullanılamaz; iki pilot da güncellemeli.

- Hız freni, spoiler kurma ve autobrake iki yönde eşitleniyor.
- 56 yeni kontrol: PTU, sıcak hava, kargo havası, kabin basınç modu, ditching, havalandırma, hava radarı modları, RMP seçimleri, COM 3, saat, kronometre, TERR ON ND, ISIS, FADEC yer gücü ve diğerleri.
- İnternet üzerinden otomatik bağlantı: yalnızca katılma koduyla, port yönlendirme ve relay kurulumu olmadan. Doğrudan yol açılmazsa yedek sunucu kendiliğinden başlar.
- Kurulum ve uygulama dosyaları için Authenticode imzalama ve imza doğrulaması. Bu sürüm sertifika olmadığı için imzasızdır.
- Ayarlar'a Hakkında bölümü ve geliştirici adları eklendi.

## 1.0.0

Uygulama baştan yazıldı. 0.2.0 ile uyumlu değildir.

- iniBuilds A320neo V2 için 330 kontrollük uçak profili. WASM modülü ve Community paketi artık gerekmiyor.
- Uçtan uca şifreli bağlantı: yerel ağ, relay ve doğrudan bağlantı arasında kesintisiz geçiş, otomatik yeniden bağlanma.
- Çelişen komutları tek sonuca bağlayan, yankısız eşitleme. Gaz kolları ayrı ayrı ve iki yönde.
- MCDU tuş geçmişi: oturumdan önce girilen plan paylaşılır, kopup dönene yalnızca kaçırdığı tuşlar basılır.
- Uçuş kontrolünün istek ve kabul ile devri, kopmada otomatik devralma.
- SimBrief planı alma, paylaşma ve INIT A alanlarını MCDU'ya yazma.
- Opus kodlu intercom, bas konuş, cihaz seçimi ve kişi başına ses düzeyi.
- Türkçe ve İngilizce yeni arayüz: Panel, Uçuş planı, Mürettebat, Tanılama, Ayarlar.
- Kurulum programı: simülatör algılama, onarma, yarıda kalan kurulumda geri alma.
- Kaldırıldı: MSFS 2020, Cessna 172 profili, WASM köprüsü.
