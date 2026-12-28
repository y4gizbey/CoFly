<div align="center">

# ✈️ CoFly

**Microsoft Flight Simulator 2020 & 2024 için Yeni Nesil Shared Cockpit (Paylaşımlı Kokpit) Platformu**

[![Protokol](https://img.shields.io/badge/Protocol-COFLY%2F1.0-06b6d4?style=for-the-badge)](#mimari)
[![Simülatör](https://img.shields.io/badge/MSFS-2020%20%26%202024-2563eb?style=for-the-badge)](#özellikler)
[![Platform](https://img.shields.io/badge/Windows-x64%20Desktop-10b981?style=for-the-badge)](#hızlı-kurulum--çalıştırma)

*Hibrit P2P + Relay ağ mimarisi, Echo-Loop korumalı çift yönlü kokpit senkronizasyonu, SimBrief + MCDU entegrasyonu, sesli kokpit telsizi ve MSFS 2024 `Shift + C` karakter görünümü tek uygulamada.*

</div>

---

## 🚀 Öne Çıkan Özellikler

- **🔗 Bağlantı Sorunlarına Kesin Çözüm (Hibrit P2P + CoFly Relay):**
  CGNAT ve katı NAT engellerine takılmaz. Önce düşük gecikmeli **WebRTC P2P DataChannel** bağlantısı dener; kurulamazsa sıfır kesintiyle gömülü/uzak **CoFly Relay** WebSocket sunucusu üzerinden devam eder. 6 haneli oda koduyla tek tıkla katılım, otomatik yeniden bağlanma (*Auto-Reconnect*) ve kopma anında tüm kokpiti tek pakette eşitleyen **State Snapshot** mekanizması içerir.
- **🛡️ Sıfır Echo-Loop & Tam Kokpit Tuş Senkronizasyonu:**
  Her kokpit olayına kaynak kimliği (`originId`), monotonik sıra numarası (`seq`) ve zaman damgası ekleyen **`EchoLoopGuard`** motoru ile düğmelerin iki pilot arasında sonsuz döngüye girmesi engellenir. MSFS 2020 (SU13+) ve MSFS 2024 **`InputEvents` API** + `SimVar` desteğiyle uçaktaki tüm kokpit düğmeleri (Overhead, Glareshield, Pedestal, Işıklar, Motor Master) otomatik keşfedilir.
- **🕹️ Çift Yönlü Gaz Kolları & Pürüzsüz Kontrol Devri (Control Handover):**
  Kaptan veya Yardımcı Pilot gaz kolunu (`REV / IDLE / CLB / FLX-MCT / TOGA`), Flap, Spoiler, İniş Takımı veya Park Frenini hareket ettirdiğinde **her iki kokpitte de fiziksel kollar aynı anda hareket eder**. Uçuş kontrolü (PF ↔ PM) devredilirken **`ControlHandoverInterpolator`** (`easeInOutCubic`, 600ms) ani sıçramaları önler.
- **🧭 Otomatik Pilot (FCU / MCP) Senkronizasyonu:**
  `AP1`, `FD`, `A/THR`, `SPD`, `HDG`, `ALT`, `V/S`, `LOC` ve `APPR` modları her iki pilotta milimetrik senkronize çalışır.
- **📋 SimBrief & Paylaşımlı İnteraktif MCDU / FMS:**
  SimBrief Kullanıcı Adı veya Pilot ID girildiğinde resmi OFP uçuş planı (Kalkış/Varış, Pist, Rota, Waypointler, Cruise FL, Cost Index, ZFW, Block Fuel) çekilir ve her iki pilotun **MCDU (`INIT`, `F-PLN`, `PERF`, `RAD NAV`, `FUEL PRED`)** ekranına anında yüklenir.
- **💺 Otomatik Kaptan / Yardımcı Pilot Koltuk & Karakter Görünümü:**
  - Odayı kuran **Kaptan Pilot** otomatik olarak **Sol Koltukta**, odaya katılan **Yardımcı Pilot** otomatik olarak **Sağ Koltukta** başlar.
  - Kokpit içi pilot karakter görünürlüğü otomatik aktif edilir.
  - **MSFS 2024 `Shift + C` Walkaround Desteği:** Uçak dışına yürüyüşe çıkıldığında pilotların dünya koordinatları senkronize edilir ve diğer pilotta gerçek zamanlı 3D karakter olarak gösterilir.
- **📻 VHF Telsizler (COM1/COM2/Squawk) & Sesli Kokpit İnterkomu:**
  VATSIM / IVAO uyumlu `COM1`, `COM2` (`Active ↔ Standby` swap), `TX/RX` ve `Transponder (Squawk)` senkronizasyonu + **`V`** tuşuyla gerçek havacılık telsiz klik tonlu WebRTC sesli kokpit interkomu.
- **📂 Otomatik MSFS `Community` Algılama ve Kurulum:**
  Uygulama açılışında MSFS 2020 ve MSFS 2024 (Microsoft Store, Steam ve özel diskler) `UserCfg.opt` üzerinden `Community` klasörünü otomatik tespit eder ve `cofly-wasm-bridge` paketini kurar.

---

## 🏗️ Mimari ve Proje Yapısı

```text
CoFly/
├── packages/
│   ├── cofly-protocol/    # COFLY/1.0 protokol şemaları, EchoLoopGuard, ControlHandoverInterpolator, StateSnapshot
│   ├── cofly-relay/       # Düşük gecikmeli CoFly Relay WebSocket sunucusu, oda & P2P signaling yönetimi
│   ├── cofly-simbridge/   # Yerel Mock MSFS simülatör motoru ve Airbus / Boeing / GA uçak profilleri
│   └── cofly-desktop/     # Electron + React + Vite masaüstü uygulaması & gerçek node-simconnect köprüsü
├── wasm/
│   └── cofly-wasm-bridge/ # MSFS 2020 & 2024 Community WASM köprüsü (C++20, InputEvent API + RPN + Interpolation)
├── profiles/              # JSON uçak senkronizasyon profilleri
└── scripts/               # Yerel geliştirme ve otomatik MSFS Community kurulum betikleri
```

---

## ⚡ Hızlı Kurulum & Çalıştırma

### Gereksinimler
- **Node.js** `v20+` ve **npm** `v10+`
- **Windows 10 / 11 (x64)** (MSFS 2020 veya MSFS 2024 ile gerçek uçuş için)

### 1. Bağımlılıkları Kur ve Test Et
```bash
git clone https://github.com/y4gizbey/CoFly.git
cd CoFly
npm install
npm run build
npm test
```

### 2. Geliştirme Modunda Çalıştır (Relay + Masaüstü Arayüzü)
```bash
npm run dev:local
```
- **CoFly Relay:** `ws://localhost:8787` (`http://localhost:8787/health`)
- **CoFly Arayüzü:** `http://127.0.0.1:5173`

### 3. Tek Dosya `CoFly.exe` Windows Uygulamasını Derle
```bash
npm --workspace=@cofly/desktop run package:win
```
Derlenen taşınabilir `.exe` dosyası `release/CoFly-0.2.0-Win64.exe` konumunda oluşturulur.

---

## 🧑‍✈️ Arkadaşınla Uçuş Rehberi (3 Adım)

1. İkiniz de **MSFS 2020 / 2024**'ü ve **`CoFly.exe`** uygulamasını açın, aynı uçağı ve kapıyı/pisti seçin. (`CoFly.exe` açılırken `Community\cofly-wasm-bridge` klasörünü otomatik kuracaktır.)
2. **Kaptan Pilot:** Uygulamada **"Oda Kur — Kaptan Koltuğunda Başla"** butonuna basar. Ekranda görünen `ws://<IP>:8787` sunucu adresini ve **6 haneli Oda Kodunu** arkadaşına gönderir *(farklı ağlardaysanız Tailscale / Radmin VPN / ZeroTier IP'sini kullanabilir veya `8787` TCP portunu yönlendirebilirsiniz)*.
3. **Yardımcı Pilot:** Üst bardan **"Arkadaşına Bağlan"** modunu seçer, Kaptan'ın `ws://<IP>:8787` adresini ve **6 haneli Oda Kodunu** girip **"Sağ Koltuğa Katıl"** butonuna basar — otomatik olarak Yardımcı Pilot koltuğunda başlar ve tüm kokpit anında eşitlenir!

---

## 📄 Lisans

Bu proje **CoFly** ekibi tarafından geliştirilmektedir. İyi uçuşlar! ✈️
