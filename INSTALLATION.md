# Kurulum

## CoFly

Gerekenler: Windows 10 veya 11 (x64), Microsoft Flight Simulator 2024 (Steam veya Microsoft Store) ve iniBuilds A320neo V2.

1. `CoFly-Setup-x64.exe` dosyasını çalıştır. Dosya imzalı olmadığı için Windows uyarı gösterebilir.
2. Yalnızca kendin için veya tüm kullanıcılar için kurmayı seç. İkincisi yönetici izni ister.
3. Boş bir klasör seç. İçinde başka dosya olan klasör kabul edilmez.
4. Özet sayfasında bulunan simülatörü gör, masaüstü kısayolunu seç ve kur.

Community klasörüne bir şey kurulmaz ve simülatör dosyaları değişmez. Bu yüzden MSFS kurulum sırasında açık kalabilir.

**Güncelleme:** CoFly açılışta GitHub'daki son kararlı sürümü denetler. Ayarlar, Güncelleme bölümünden indirip kurabilirsin; uygulama kapanır, kurulur ve yeniden açılır. Tüm kullanıcılar için kurduysan Windows yönetici izni ister. Oturum açıkken kurulum yapılmaz. 1.1.1 ve öncesinde bu özellik yoktur; 1.2.1'i bir kez elle kur.

**Elle yükseltme ve onarma:** Kurulum dosyasını yeniden çalıştır. Eski sürüm yedeklenir; kurulum yarıda kalırsa geri yüklenir. Yedek için kurulum boyutu kadar ek boş alan gerekir. Ayarlar korunur.

**Kaldırma:** Windows Ayarları, Uygulamalar, CoFly. Ayar dosyası `%APPDATA%\CoFly` içinde kalır; istersen elle silebilirsin.

## Relay

İsteğe bağlıdır; internet bağlantısı relay olmadan da kendiliğinden kurulur. Ücretsiz servislere bağlı kalmak istemeyenler kendi relay'ini işletebilir. İki pilot da aynı adresi kullanır. Dışarıdan erişilebilen, 80 ve 443 portları açık bir Linux sunucu, ona yönlendirilmiş bir alan adı ve Docker gerekir.

```bash
git clone https://github.com/y4gizbey/CoFly.git
cd CoFly/deploy/relay
RELAY_DOMAIN=relay.ornek.com docker compose up -d --build
curl https://relay.ornek.com/healthz
```

Sertifikayı Caddy kendisi alır. Ardından iki pilot da Ayarlar, Bağlantı bölümüne `wss://relay.ornek.com` yazar.

| Değişken | Varsayılan | Anlamı |
| --- | --- | --- |
| `PORT` | 8787 | Dinlenen port |
| `HOST` | 0.0.0.0 | Dinlenen adres |
| `MAX_ROOMS` | 2000 | Aynı anda açık oturum |
| `MAX_CONNECTIONS_PER_IP` | 12 | IP başına bağlantı |
| `TRUST_PROXY` | 0 | 1 ise istemci adresi `X-Forwarded-For` başlığından okunur. Yalnızca ters vekil arkasında kullan. |

Yerel deneme için `npm run relay` yeterlidir; adres `ws://127.0.0.1:8787` olur. Şifresiz `ws://` yalnızca yerel ağda kabul edilir.

## Kod imzalama

`npm run package:win`, ortamda bir imzalama kimliği bulursa `CoFly.exe`, kaldırma programı, yerel modül ve kurulum dosyasını SHA-256 ile imzalar ve zaman damgası ekler. Kimlik yoksa imzasız üretir ve bunu yazar. İmzalı çıktıyı zorunlu kılmak için:

```powershell
npm run package:win -w @cofly/desktop -- --require-signed
```

Güvenilir imza için herkesin Windows'unda tanınan bir otoriteden alınmış sertifika gerekir. Kendinden imzalı sertifika bu işi görmez.

| Yöntem | Ortam değişkenleri |
| --- | --- |
| Donanım anahtarı veya Windows deposundaki sertifika | `COFLY_SIGN_THUMBPRINT` |
| Azure Artifact Signing | `COFLY_AZURE_ENDPOINT`, `COFLY_AZURE_ACCOUNT`, `COFLY_AZURE_PROFILE`, `COFLY_PUBLISHER` ve Azure'un kendi `AZURE_*` kimlik değişkenleri |
| PFX dosyası | `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` |

- Azure Artifact Signing bütün ülkelerde ve bireysel geliştiricilere açık değildir; başvurmadan önce Microsoft'un güncel listesine bak.
- Sertifika, parola ve anahtarlar repoya eklenmemelidir.
- `COFLY_TIMESTAMP_URL` ile başka bir zaman damgası sunucusu seçilebilir.

İmzalamadan sonra `scripts/verify-signature.ps1` çalışır. İmzasız, geçersiz, zaman damgasız, kendinden imzalı veya yalnızca bu bilgisayarda güvenilen bir sertifikayla imzalanmış dosyayı reddeder. Elle çalıştırmak için:

```powershell
powershell -ExecutionPolicy Bypass -File packages/cofly-desktop/scripts/verify-signature.ps1 release/CoFly-Setup-x64.exe
```
