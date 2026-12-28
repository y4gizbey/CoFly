# CoFly

[![Support CoFly](https://img.shields.io/badge/Support_CoFly-GitHub_Sponsors-EA4AAA?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Sefflex)

Microsoft Flight Simulator 2024 için ortak kokpit uygulaması. İki pilot aynı uçağı kendi bilgisayarından uçurur: kokpit kontrolleri, gaz kolları, FCU, MCDU tuşları ve uçağın hareketi eşitlenir.

Desteklenen uçak: MSFS 2024 ile gelen **iniBuilds Airbus A320neo V2**. FlyByWire A32NX ve diğer uçaklar desteklenmez.

> Eşitleme gerçek uçakta, tek bilgisayarda denendi. İki gerçek simülatörle birlikte uçuş ve farklı ağlar arasında bağlantı henüz denenmedi. Ayrıntılar: [Bilinen sınırlar](KNOWN_LIMITATIONS.md).

## Kullanım

1. İki pilot da [son sürümü indirip](https://github.com/y4gizbey/CoFly/releases/latest) [kurar](INSTALLATION.md) ve A320neo V2'yi aynı yerde, aynı durumda yükler.
2. Biri **Oturum oluştur** der ve 11 karakterlik katılma kodunu diğerine iletir.
3. Diğeri kodu girip katılır. Kokpiti, oturumu açanın kokpitine eşitlenir.
4. Oturumu açan pilot iki gaz kolunu bir kez oynatır. Uçak kolun yerini bildirmediği için CoFly onu ilk hareketten sonra bilir.

Oturumu açan Kaptan'dır ve uçuş kontrolü onda başlar. İki pilot da düğmeleri kullanabilir. Uçağın hareketini her an tek pilot belirler; kontrol Panel sayfasından devredilir.

Aynı ağda da internet üzerinden de katılma kodu yeterlidir; port yönlendirme ve sunucu kurulumu gerekmez. CoFly önce doğrudan bağlantı kurar, olmazsa oturumu açanın bilgisayarında bir yedek sunucu başlatır. Ayrıntılar: [Bağlantı](KNOWN_LIMITATIONS.md#bağlantı).

## Geliştirme

Windows 10/11 x64 ve Node.js 24 gerekir.

```powershell
npm install
npm run build
npm test
npm run test:ui -w @cofly/desktop
npm run dev:pair
npm run package:win
```

`dev:pair`, MSFS gerektirmeden sahte uçaklı iki pencere açar. `package:win`, `release/CoFly-Setup-x64.exe` dosyasını üretir; imzalama için [INSTALLATION.md](INSTALLATION.md#kod-imzalama).

## Geliştiriciler

- Yağız Efe Ağcahan
- Rahmi Çınar Sarı
- Emir Kaya

## Dokümanlar

- [Kurulum](INSTALLATION.md)
- [Desteklenen kontroller](AIRCRAFT_SUPPORT.md)
- [Bilinen sınırlar](KNOWN_LIMITATIONS.md)
- [Değişiklikler](CHANGELOG.md)

## Destek

CoFly ücretsizdir. Geliştirmeye katkıda bulunmak istersen [GitHub Sponsors](https://github.com/sponsors/Sefflex) üzerinden destek olabilirsin.

## Lisans

[MIT](LICENSE). Kullanılan paketlerin lisansları: [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

CoFly bağımsız bir eklentidir; Microsoft, Asobo Studio, iniBuilds veya Airbus ile bağlantısı yoktur.
