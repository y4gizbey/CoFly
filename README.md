<div align="center">

<a href="https://cofly.triyo.tr">
  <img src="packages/cofly-desktop/build/icon.png" alt="CoFly Logo" width="140">
</a>

# CoFly

### Two pilots. One cockpit.

Open-source shared cockpit for Microsoft Flight Simulator 2024.

[![Sponsor CoFly](https://img.shields.io/badge/Sponsor-CoFly-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Sefflex)

[![Release](https://img.shields.io/github/v/release/y4gizbey/CoFly?style=flat-square&color=2563EB)](https://github.com/y4gizbey/CoFly/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/y4gizbey/CoFly/total?style=flat-square)](https://github.com/y4gizbey/CoFly/releases)
[![Stars](https://img.shields.io/github/stars/y4gizbey/CoFly?style=flat-square)](https://github.com/y4gizbey/CoFly/stargazers)
[![License](https://img.shields.io/github/license/y4gizbey/CoFly?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square)](INSTALLATION.md)

**[Download](https://github.com/y4gizbey/CoFly/releases/latest) · [Website](https://cofly.triyo.tr) · [Documentation](#documentation) · [Türkçe](#türkçe)**

</div>

---

## About CoFly

CoFly brings shared cockpit functionality to Microsoft Flight Simulator 2024, allowing two pilots on separate computers to operate the same aircraft through a synchronized session.

Both pilots can interact with cockpit systems, configure flight instruments, manage aircraft procedures and transfer flight control throughout the flight.

CoFly is free, open source and developed by flight simulation enthusiasts.

## Features

| Feature | Description |
| :--- | :--- |
| Shared Cockpit | Bidirectional synchronization of supported cockpit controls. |
| Aircraft Synchronization | Shared aircraft state and motion synchronization. |
| Flight Control Transfer | Transfer control between Captain and First Officer. |
| Engine Power & Autothrust | Both aircraft follow the flying pilot's engine power. Only one side commands the engines. |
| MCDU Synchronization | Synchronized keystrokes, input history and page recovery. |
| FCU & Autopilot | Synchronization of supported FCU and autopilot controls. |
| Ground Equipment & Doors | Engine covers, pitot covers, chocks, ground power and doors. |
| EFB Data | Payload, fuel, aircraft settings and takeoff performance entered on the tablet. |
| SimBrief Integration | One pilot imports the plan and both receive it, with partial INIT A integration. |
| ATC Coordination | Keyboard ATC replies, COM comparison and shared clearance notes. |
| Voice Intercom | Built-in Opus-powered crew communication with push-to-talk and optional intercom or radio sound. |
| Automatic Networking | Connect using a session code without manual port forwarding in supported network environments. |
| Encrypted Communication | End-to-end encrypted session communication. |
| Automatic Reconnection | Reconnect and recover supported session state after interruptions. |
| In-app Updates | Finds new releases on GitHub, verifies them and installs only when you ask. |
| Diagnostics | Monitor synchronization and identify cockpit state differences. |
| Localization | English and Turkish interface support. |

## Aircraft Compatibility

| Aircraft | Simulator | Status |
| :--- | :--- | :--- |
| iniBuilds Airbus A320neo V2 | MSFS 2024 | Supported |
| FlyByWire A32NX | — | Not supported |
| Other aircraft | — | Not currently supported |
| MSFS 2020 aircraft | MSFS 2020 | Not supported |

The current A320neo V2 profile contains **431 mapped controls**.

All of them have passed bidirectional read/write synchronization tests between a live simulator aircraft and a simulated test peer.

Complete two-pilot flights have been tested across separate internet connections with version 1.1. The engine, autothrust, EFB and MCDU changes in 1.2 have not yet been flown with two real simulators.

For detailed test coverage and remaining limitations, see [Aircraft Support](AIRCRAFT_SUPPORT.md) and [Known Limitations](KNOWN_LIMITATIONS.md).

## Getting Started

### Requirements

- Windows 10 or Windows 11 (64-bit)
- Microsoft Flight Simulator 2024
- iniBuilds Airbus A320neo V2
- The same CoFly version on both computers

### Installation

1. Download the [latest release](https://github.com/y4gizbey/CoFly/releases/latest).
2. Run `CoFly-Setup-x64.exe`.
3. Complete the installation.
4. Launch Microsoft Flight Simulator 2024 and CoFly.

CoFly does not modify simulator files or require additional packages in the Community folder.

> [!NOTE]
> The current installer is not digitally signed. Windows SmartScreen may display a warning.

Read the [installation guide](INSTALLATION.md) for more information.

### Start a shared flight

1. Both pilots load the A320neo V2 at the same location and in the same aircraft state.
2. The Captain creates a CoFly session.
3. Share the generated 11-character session code with the First Officer.
4. The First Officer joins using the session code.
5. The Captain moves both throttle levers once to initialize throttle synchronization.
6. Prepare your aircraft and start flying together.

Both pilots can interact with supported cockpit systems. Flight control remains assigned to one pilot at a time and can be transferred through the CoFly dashboard.

## Built for two-pilot operations

CoFly is designed around a coordinated flight deck experience.

- **Captain:** Creates the session and initially holds flight control.
- **First Officer:** Joins the session and assists with aircraft operations.
- **Both pilots:** Can interact with supported cockpit systems, communicate through intercom and transfer flight control when needed.

## Networking

CoFly supports direct connections, local networking and optional relay connections.

Automatic connection mechanisms attempt to establish a connection between both pilots without requiring manual server configuration.

Users who prefer independent infrastructure can also deploy their own relay server.

See the [networking documentation](KNOWN_LIMITATIONS.md#bağlantı) and [relay installation guide](INSTALLATION.md#relay).

## Known Limitations

CoFly is under active development.

- Full FMS state synchronization is not available; MCDU synchronization uses keystroke replication.
- SimBrief integration is currently limited to supported INIT A fields.
- Tablet pages, tablet power, tray tables, seat movement, pushback and DCDU inputs are not synchronized; the aircraft does not expose them.
- Built-in ATC messages and mouse replies are not available to add-ons.
- Native multiplayer pilot avatars cannot currently be synchronized.
- Some aircraft systems and approach scenarios require additional testing.

For the complete list, see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Development

### Prerequisites

- Windows 10/11 x64
- Node.js 24
- npm

### Build from source

```bash
git clone https://github.com/y4gizbey/CoFly.git
cd CoFly
npm install
npm run build
```

### Development commands

| Command | Description |
| :--- | :--- |
| `npm run build` | Build the project |
| `npm test` | Run automated tests |
| `npm run test:ui -w @cofly/desktop` | Run desktop UI tests |
| `npm run dev:pair` | Launch two simulated cockpit clients |
| `npm run package:win` | Build the Windows installer |
| `npm run relay` | Start the relay server locally |

The `dev:pair` environment allows developers to test shared cockpit functionality without running Microsoft Flight Simulator.

## Documentation

| Document | Description |
| :--- | :--- |
| [Installation](INSTALLATION.md) | Installation, updates and relay deployment |
| [Aircraft Support](AIRCRAFT_SUPPORT.md) | Supported aircraft controls and test coverage |
| [Known Limitations](KNOWN_LIMITATIONS.md) | Current limitations and networking details |
| [Changelog](CHANGELOG.md) | Release history and improvements |

## Contributing

Bug reports, suggestions and contributions are welcome.

When reporting a synchronization issue, please include:

- CoFly version
- Microsoft Flight Simulator version
- Affected cockpit system or control
- Steps to reproduce the issue
- Diagnostic information, if available

[Report an issue](https://github.com/y4gizbey/CoFly/issues) · [Submit a pull request](https://github.com/y4gizbey/CoFly/pulls)

## Development Team

Developed by **Triyo Software**.

- Yağız Efe Ağcahan
- Rahmi Çınar Sarı
- Emir Kaya

## Support the Project

CoFly is free and open source.

If CoFly improves your flight simulation experience, consider supporting its development by starring the repository, reporting issues or becoming a sponsor.

[![GitHub Sponsors](https://img.shields.io/badge/GitHub-Sponsor-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Sefflex)

---

## Türkçe

CoFly, Microsoft Flight Simulator 2024 için geliştirilmiş ücretsiz ve açık kaynaklı bir ortak kokpit uygulamasıdır.

İki pilotun farklı bilgisayarlardan aynı uçağı yönetmesini, kokpit sistemlerini eşitlemesini, uçuş kontrolünü devretmesini ve dahili intercom üzerinden iletişim kurmasını sağlar.

Şu anda **iniBuilds Airbus A320neo V2** desteklenmektedir.

- 431 kontrollük uçak profili
- Çift yönlü kokpit senkronizasyonu
- MCDU ve FCU senkronizasyonu
- Kaptan ve yardımcı pilot rolleri
- Ortak motor gücü ve A/THR
- Tablet yük, yakıt ve kalkış verileri, kapılar ve yer ekipmanı
- Ortak SimBrief planı
- Uygulama içinden güncelleme
- Otomatik bağlantı ve yeniden bağlanma
- Dahili sesli iletişim
- Türkçe ve İngilizce arayüz

**[Son Sürümü İndir](https://github.com/y4gizbey/CoFly/releases/latest) · [Kurulum Rehberi](INSTALLATION.md) · [Resmî Web Sitesi](https://cofly.triyo.tr)**

## License

CoFly is distributed under the [MIT License](LICENSE).

Third-party software licenses are available in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

CoFly is an independent project and is not affiliated with Microsoft, Asobo Studio, iniBuilds or Airbus. It is intended exclusively for flight simulation and is not designed for real-world flight operations.

---

<div align="center">

**CoFly — Aviation is better together.**

A project by [Triyo Software](https://triyo.tr).

[Website](https://cofly.triyo.tr) · [GitHub](https://github.com/y4gizbey/CoFly)

</div>
