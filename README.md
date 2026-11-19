# Finansal İşlem Yönetim Sistemi

Müşterilerin hesaplarında bakiye tutabildiği, para yükleyip çekebildiği ve birbirine transfer yapabildiği bir finansal işlem yönetim sistemi: REST API ve müşteri / banka çalışanı web arayüzü. Eşzamanlı kullanımda veri bütünlüğü, kalıcı ve silinemez işlem geçmişi ve raporlama odak noktasıdır.

**NestJS · TypeScript · PostgreSQL · Prisma · Redis · Nuxt 4 · Nuxt UI · Docker · Jest · Swagger**

## Öne çıkanlar

- **Atomik para hareketleri:** Bakiye güncellemeleri, hareket kayıtları ve işlem durumu tek bir veritabanı transaction'ında yazılır. Ya hepsi olur ya hiçbiri.
- **Eşzamanlılık güvenliği:** Hesaplar tek sorguda `SELECT ... FOR NO KEY UPDATE` ile kilitlenir. Aynı hesaba aynı anda gelen çekimler bakiyeyi eksiye düşüremez. Kilitler sabit sırayla alındığı ve yabancı anahtar kontrollerini bloklamadığı için deadlock oluşmaz (yük testiyle doğrulandı).
- **Idempotency:** `Idempotency-Key` header'ı sayesinde tekrar gönderilen istek parayı ikinci kez hareket ettirmez.
- **Çift taraflı kayıt (double-entry ledger):** Her bakiye, hareket kayıtlarının toplamına eşittir. Hesap raporu bu eşitliği her seferinde kontrol eder (mutabakat).
- **Silinemez geçmiş:** İşlem ve hareket kayıtlarının silinmesi veya değiştirilmesi veritabanı trigger'larıyla engellenir.
- **Hassas para tipi:** `NUMERIC(19,4)` + Decimal. API'de tutarlar string olarak taşınır. Kayan nokta hatası olmaz.
- **İşlem durumları:** Her işlem `PENDING`, `SUCCESS` veya `FAILED` durumundadır. Başarısız işlemler de hata koduyla kaydedilir ve istatistiklere girer.
- **Raporlama:** Toplam giriş/çıkış, günlük/haftalık/aylık raporlar, hesap hareket raporu, başarı istatistikleri.
- **Ölçeklenebilirlik:** Keyset (cursor) sayfalama, kısmi arama için trigram indeksleri, tek transaction'da 100 alıcıya kadar toplu transfer, durumsuz API (oturum ve sayaçlar Redis'te). Yük testi sonuçları: **[docs/PERFORMANCE.md](docs/PERFORMANCE.md)**
- **Güvenlik:** Redis'te tutulan httpOnly oturum çerezi, argon2id şifre özeti, rol ve sahiplik kontrolü (başkasının kaydı `404`), giriş denemesi sınırı, IP başına genel istek sınırı, güvenlik başlıkları (helmet).
- **Loglama:** JSON loglar, her istekte `X-Request-Id`, güvenlik olayları (giriş, kilit, yetkisiz erişim) ayrı ve maskeli.
- **İstek akışı paneli:** Bir düğmeye basıldığında isteğin frontend'den SQL'e kadar geçtiği her adım, açıklaması ve çalışan koduyla gösterilir.

Kararların gerekçeleri: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** · Tablolar, kolonlar ve kurallar: **[docs/DATABASE.md](docs/DATABASE.md)**

## İçindekiler

- [Hızlı başlangıç (Docker)](#hızlı-başlangıç-docker)
- [Arayüz](#arayüz)
- [İstek akışı paneli](#istek-akışı-paneli-sadece-masaüstü)
- [Yerel geliştirme](#yerel-geliştirme)
- [Sunucuya kurulum](#sunucuya-kurulum)
- [Testler](#testler)
- [API](#api)
- [Proje yapısı](#proje-yapısı)
- [Komutlar](#komutlar)
- [Bilinen sınırlar](#bilinen-sınırlar)

## Hızlı başlangıç (Docker)

Gereksinim: [Docker Desktop](https://www.docker.com/products/docker-desktop/)

```bash
git clone <repo-adresi>
cd finans-islem-sistemi
docker compose up --build
```

Komut PostgreSQL ve Redis'i başlatır, migration'ları uygular, demo verisini ekler, API'yi ve arayüzü ayağa kaldırır.

- **Arayüz: http://localhost:8080**
- API: http://localhost:3000/api/v1
- Swagger: http://localhost:3000/docs
- Health: http://localhost:3000/api/v1/health

Durdurmak için `docker compose down`, veritabanını da silmek için `docker compose down -v`.

### Demo hesaplar

Demo verisi ilk açılışta otomatik eklenir (`SEED_DEMO_DATA=true`): 8 müşteri, 11 hesap ve son 90 güne yayılmış yaklaşık 300 işlem. Şifre hepsi için `Demo1234`.

| Giriş ekranı sekmesi | E-posta |
|---|---|
| Banka çalışanı | `calisan@demo.bank` |
| Müşteri | `ayse.yilmaz@demo.bank`, `mehmet.kaya@demo.bank`, `zeynep.demir@demo.bank` |

Giriş ekranındaki "Bilgileri doldur" düğmesi seçili sekmeye göre demo bilgilerini doldurur.

## Arayüz

Tek site, iki taraf: giriş ve kayıt ekranlarında **Müşteri / Banka çalışanı** seçimi.

- **Müşteri:**
  - **Hesaplarım:** para birimi bazında toplam bakiye, hesap kartları, IBAN kopyalama, yeni hesap açma (TRY/USD/EUR). Hesaplara ad verilebilir (ör. "Birikim"); ad sadece hesap sahibine ve banka çalışanlarına görünür.
  - **Para transferi:** kendi hesabından IBAN'a gönderme. Alıcının adı maskelenmiş görünür ("Ay** Yı****"). Kendi hesapları arası transferde iki taraf da "Mehmet Kaya (Siz) · Birikim" olarak, hesap adıyla görünür; başkasının hesap adı hiçbir yerde gösterilmez. Para birimi uyuşmazlığı, aynı hesap ve yetersiz bakiye göndermeden önce uyarılır. Onay penceresi ve çift gönderim koruması var.
  - **Toplu ödeme:** kendi hesabından en fazla 100 alıcıya tek seferde (ya hep ya hiç); her satırdaki IBAN yazılınca alıcı adı doğrulanır, hatalı satır işaretlenir.
  - **Para yatır / çek:** kendi hesabına para yatırma ve kendi hesabından para çekme. Yetersiz bakiye göndermeden önce uyarılır; onay penceresi ve Idempotency-Key ile çift işlem koruması var.
  - **Hesap hareketleri:** güncel bakiyeyi yenileme, işlem numarasıyla doğrudan sorgulama, son 30 günün giren/çıkan toplamları, karşı taraf adı ve IBAN'ıyla filtrelenebilir ekstre, işlem detayı.
- **Banka çalışanı:**
  - **Genel bakış:** sistem durumu (veritabanı ve Redis, 30 saniyede bir), son 30 günün göstergeleri, işlem hacmi grafiği, son işlemler.
  - **Müşteriler:** arama, yeni müşteri, bilgileri düzenleme, hesap açma, internet bankacılığı giriş bilgisi tanımlama.
  - **Hesap detayı:** bakiye (anlık yenileme), aktif/pasif yapma, dönem özeti ve mutabakat, filtrelenebilir hesap hareketleri.
  - **Toplu ödeme:** herhangi bir hesaptan (ör. kurum hesabı) birden fazla alıcıya, maaş ödemesi gibi.
  - **Tüm işlemler:** işlem numarasıyla doğrudan sorgulama, işlem numarası veya IBAN ile arama, tarih/tür/durum/para birimi filtreleri, işlem detayı.
  - **Raporlar:** günlük/haftalık/aylık grafik, para birimi bazında özet, başarı oranları, başarısızlık sebepleri.
- **Çalışan kaydı** e-posta ve şifreyle, ek doğrulama olmadan yapılır. Demo amaçlı bilerek açık bırakıldı; gerçek bir bankada çalışan hesapları yönetici onayıyla açılır (bkz. [Bilinen sınırlar](#bilinen-sınırlar)).
- **Dil:** Türkçe ve İngilizce (sağ üstten), açık ve koyu tema.

Teknik olarak Nuxt 4 (SPA modu), Nuxt UI 4, `@nuxtjs/i18n` ve backend'in OpenAPI şemasından otomatik üretilen TypeScript tipleri kullanılır. Üretimde nginx statik dosyaları sunar ve `/api` isteklerini backend'e yönlendirir; tarayıcı için tek origin olduğundan oturum çerezi sorunsuz çalışır, CORS gerekmez.

```bash
cd web
npm install
npm run dev          # http://localhost:3001  (/api istekleri http://127.0.0.1:3000'e yönlendirilir)
npm run api:types    # backend şeması değişince tipleri yeniden üret
```

### İstek akışı paneli (sadece masaüstü)

Masaüstü ekranlarda (1024 px ve üzeri) sol tarafta sayfanın içeriğini iten, onunla aynı düzlemde bir **İstek akışı** paneli vardır (üst bardaki iş akışı düğmesiyle açılıp kapanır, genişliği sürüklenerek ayarlanır). Bir düğmeye, satıra veya bağlantıya tıklandığında o tıklamanın tetiklediği her isteğin uçtan uca yolculuğu gösterilir:

1. **Frontend:** İsteği başlatan dosya (ör. `pages/staff/customers/index.vue → useApi() → $fetch`), sorgu parametreleri ve gönderilen gövde (şifre gibi alanlar maskelenir).
2. **Ağ:** Tarayıcı → Nuxt geliştirme sunucusu / nginx → NestJS ve istek başlıkları (`Idempotency-Key` vb.).
3. **Backend:** Redis'ten oturum okuma, `AuthGuard` (gereken ve mevcut rol), `ValidationPipe` (DTO ve alan bazında kurallar), controller, servis metotları, Prisma işlemleri ve **çalışan her SQL**: hangi tablonun hangi kolonlarına dokunduğu, `BEGIN`/`COMMIT`, `FOR NO KEY UPDATE` kilidi, `ledger_entries` kaydı. Hata olursa `AllExceptionsFilter` adımı ve hata kodu.
4. **Yanıt:** HTTP durumu, toplam süre, boyut ve dönen gövde; ardından ekranı güncelleyen dosya.

Her adım açılır/kapanır. Açıldığında önce o adımda **ne olduğunun açıklaması** (ör. "Satır kilitleme: transaction bitene kadar aynı hesaba gelen diğer para işlemleri bekler"), ardından **çalışan kod** dosya yolu ve satır numaralarıyla görünür: isteği atan Vue/composable satırları, controller ve servis metotları, kuralları tanımlayan DTO sınıfı, `AuthGuard`, Redis oturum deposu ve Prisma çağrısının yapıldığı satırlar (ör. `tx.account.update({...})`). Her adımın süresi şelale çubuğuyla gösterilir. Backend tarafı OpenTelemetry ile toplanır (ayrıntılar: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#12-istek-akışı-izleme)). `REQUEST_TRACING=false` ile tamamen kapatılır; kapalıyken panel de görünmez.

## Yerel geliştirme

Gereksinimler: Node.js 22+ ve Docker Desktop (PostgreSQL ve Redis için).

```bash
npm install
cp .env.example .env              # varsayılan değerler yerel Docker PostgreSQL'e göre ayarlı
cp .env.test.example .env.test
docker compose up -d postgres redis   # PostgreSQL ve Redis'i arka planda başlat
npm run prisma:migrate:deploy     # tabloları oluştur
npm run start:dev                 # API: http://localhost:3000/api/v1
```

Docker kullanmadan kendi PostgreSQL ve Redis kurulumlarınızla da çalışabilirsiniz; `.env` içindeki adresleri değiştirmeniz yeterli.

Veritabanını ve Redis'i görüntüleme (Prisma Studio, DBeaver/pgAdmin, psql, redis-cli): [docs/DATABASE.md → Bağlanma](docs/DATABASE.md#1-veritabanına-bağlanma)

> **Windows notu:** Yerel adreslerde `localhost` yerine `127.0.0.1` kullanılır. Windows `localhost`'u önce IPv6'ya (`::1`) çözer; servisler sadece IPv4'te dinlediği için her yeni bağlantı yaklaşık 2 saniye gecikir.

### Ortam değişkenleri

| Değişken | Açıklama | Varsayılan |
|---|---|---|
| `PORT` | API portu | `3000` |
| `NODE_ENV` | `development` / `production` / `test` | `development` |
| `DATABASE_URL` | PostgreSQL bağlantı adresi (test dışında zorunlu) | `postgresql://finans:finans@127.0.0.1:5432/finans` |
| `REDIS_URL` | Oturumların tutulduğu Redis (test dışında zorunlu) | `redis://:finans@127.0.0.1:6379/0` |
| `SESSION_SECRET` | Oturum çerezini imzalayan gizli anahtar, en az 32 karakter (test dışında zorunlu) | yerel geliştirme değeri |
| `SESSION_TTL_MINUTES` | İşlem yapılmazsa oturumun düşeceği süre (dakika) | `30` |
| `COOKIE_SECURE` | `true`: çerez sadece HTTPS'te gönderilir. Sunucuda HTTPS arkasında açın. | `false` |
| `REQUEST_TRACING` | `true`: her isteğin backend adımları (guard, validasyon, servis, SQL) toplanır ve arayüzdeki İstek akışı panelinde gösterilir. Gerçek bir üretim ortamında kapatın. | `false` (Docker Compose'da `true`) |
| `RATE_LIMIT_PER_MINUTE` | IP başına dakikalık genel istek sınırı; `0` kapalı | `300` (testlerde `0`) |
| `LOG_FORMAT` | `json` (log toplama araçları için) veya `pretty` (okunabilir) | üretimde `json`, diğerlerinde `pretty` |
| `LOG_LEVEL` | `error`, `warn`, `log`, `debug`, `verbose` | `log` |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | Sadece `docker compose` için: konteynerlerin şifreleri | `finans` |

## Sunucuya kurulum

Docker kurulu bir Linux sunucuda:

```bash
git clone <repo-adresi> && cd finans-islem-sistemi
cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
SESSION_SECRET=$(openssl rand -hex 32)
COOKIE_SECURE=true
ENV
docker compose up -d --build
```

- **Veritabanı ve Redis portları sadece sunucunun kendisine açıktır** (`127.0.0.1`). API onlara Docker'ın iç ağından bağlanır.
- **`COOKIE_SECURE=true` için önünde HTTPS olmalıdır** (ör. Caddy veya nginx ile Let's Encrypt). HTTPS yoksa `false` bırakın, aksi halde tarayıcı oturum çerezini kaydetmez.
- **Migration'lar API her başladığında otomatik uygulanır.**
- **Veriler `pgdata` volume'unda kalıcıdır.** `docker compose down` verileri silmez, `down -v` siler.
- **Yedek almak için:**

  ```bash
  docker compose exec postgres pg_dump -U finans finans > yedek.sql
  ```

  Gerçek kullanımda bu komutu cron ile düzenli çalıştırın.

## Testler

```bash
npm test             # unit testler (veritabanı gerekmez)
npm run test:e2e     # HTTP validasyon testleri (veritabanı gerekmez)
npm run test:db      # gerçek PostgreSQL ile integration testleri
npm run test:cov     # unit test kapsam raporu
npm run test:cov:all # üç test türünün birleşik kapsam raporu (coverage/)
```

Toplam **404 test** (211 unit, 60 HTTP, 133 gerçek veritabanı). Üç türün birleşik kapsamı:
**%97,2 satır, %85,1 dal (branch)**.

- **Unit testler:** İş kuralları, para hareketi akışları (atomiklik, kilit sırası, idempotency, başarısız işlem kaydı), filtreler, raporlar ve takvim kenar durumları.
- **HTTP validasyon testleri:** Uygulamayı gerçekten başlatıp HTTP isteği atar. Hatalı isteklerin veritabanına ulaşmadan reddedildiğini doğrular.
- **Gerçek veritabanı testleri:**
  - Aynı hesaba aynı anda 20 çekim isteği gönderilir; bakiyenin eksiye düşmediği kanıtlanır.
  - Karşılıklı transferlerde deadlock oluşmadığı doğrulanır (aynı iki hesap arasında 60 eşzamanlı transfer; kilidin yabancı anahtar kontrollerini bloklamadığı ayrıca sınanır).
  - Toplu transfer: ya hep ya hiç, sıralı bakiyeler, idempotency, eşzamanlı toplu transferlerde bakiyenin eksiye düşmemesi.
  - Keyset sayfalama: imleçle tüm sayfalar gezildiğinde her işlemin tam bir kez ve doğru sırada gelmesi.
  - Takılı kalan PENDING işlemlerin kapatılması, güvenlik başlıkları, istek kimliği ve istek sınırı (429).
  - Trigger'ların işlem geçmişini silmeyi ve değiştirmeyi engellediği doğrudan SQL ile denenir.
  - Uçtan uca para akışı ve rapor sorguları test edilir.
  - Yetkilendirme: müşterinin başkasının hesabına erişememesi, kendi hesabında yatırma/çekme, hesap adlarının gizliliği.
  - İstek akışı: tüm katmanların, SQL'in ve kaynak kodun trace'e girdiği, trace'i sadece isteği yapan oturumun görebildiği.

`test:db` ayrı bir veritabanı (`finans_test`) ve ayrı bir Redis veritabanı (`/1`) kullanır. Bu veritabanı compose'daki PostgreSQL ilk açıldığında otomatik oluşturulur. Testler önce migration'ları uygular, sonra çalışır. **Testler bu veritabanındaki tüm tabloları boşaltır.** Bu yüzden test adresi geliştirme veritabanıyla (`.env`) aynıysa testler çalışmayı reddeder.

Test stratejisi: [ARCHITECTURE.md → Test stratejisi](docs/ARCHITECTURE.md#10-test-stratejisi)

## API

| | |
|---|---|
| Swagger UI | http://localhost:3000/docs |
| OpenAPI şeması | [docs/openapi.json](docs/openapi.json) |
| Endpoint özeti, örnekler, hata kodları | **[docs/API.md](docs/API.md)** |

```bash
# Hesaba para yükle
curl -X POST http://localhost:3000/api/v1/transactions/deposit \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 6f1c2a3e-1111-4222-8333-944455556666" \
  -d '{"accountId":"<hesap-id>","amount":"1000.00"}'
```

| Alan | Endpoint'ler |
|---|---|
| Müşteriler | `POST/GET /customers`, `GET/PATCH /customers/{id}` |
| Hesaplar | `POST/GET /customers/{id}/accounts`, `GET/PATCH /accounts/{id}` (hesap adı), `GET /accounts/{id}/balance`, `GET /accounts/lookup` (IBAN), `PATCH /accounts/{id}/status` |
| İşlemler | `POST /transactions/deposit`, `/withdraw`, `/transfer`, `GET /transactions/{id}`, `GET /transactions/reference/{no}` |
| Toplu transfer | `POST /transactions/batch-transfer`: bir hesaptan 100 alıcıya kadar, ya hep ya hiç |
| Geçmiş | `GET /accounts/{id}/transactions`: tarih, tür, durum, yön ve tutar filtreleri, sayfa numarası veya imleçle (cursor) sayfalama, sıralama |
| Raporlar | `GET /reports/summary`, `/reports/periodic`, `/reports/transaction-stats`, `/reports/accounts/{id}` |

## Proje yapısı

```
├── prisma/
│   ├── schema.prisma            # veri modeli
│   └── migrations/              # SQL migration'ları (CHECK kısıtları ve trigger'lar dahil)
├── src/
│   ├── common/                  # hata formatı, validasyon, para/tarih/IBAN yardımcıları
│   ├── customers/               # müşteri yönetimi
│   ├── accounts/                # hesap yönetimi
│   ├── transactions/
│   │   ├── domain/              # iş kuralları, işlem numarası (saf fonksiyonlar)
│   │   ├── history/             # hesap bazlı işlem geçmişi ve filtreler
│   │   └── transactions.service.ts   # para hareketi akışı: kilit, ledger, idempotency
│   ├── reports/                 # raporlar ve dönem hesapları
│   ├── prisma/                  # veritabanı istemcisi
│   ├── tracing/                 # istek akışı izleme (OpenTelemetry span'leri, SQL ayrıştırıcı, trace API)
│   └── main.ts
├── test/                        # HTTP integration testleri, test/db: gerçek PostgreSQL + Redis testleri
├── docs/                        # mimari, veritabanı, performans, API dokümanları, OpenAPI şeması
├── scripts/                     # OpenAPI dışa aktarma, kod indeksi, yük testi
├── docker/postgres-init/        # ilk açılışta test veritabanını oluşturan script
├── web/                         # Nuxt arayüzü (app/, i18n/, nginx.conf, Dockerfile)
├── Dockerfile
└── docker-compose.yml
```

## Komutlar

| Komut | Açıklama |
|---|---|
| `npm run start:dev` | Geliştirme sunucusu (değişikliklerde yeniden başlar) |
| `npm run build` / `npm run start:prod` | Derle / derlenmiş uygulamayı çalıştır |
| `npm test` / `npm run test:e2e` / `npm run test:db` | Unit / HTTP validasyon / gerçek veritabanı testleri |
| `npm run test:cov:all` | Tüm testler, birleşik kapsam raporu |
| `npx ts-node scripts/load-test.ts` | Yük testi (bkz. [PERFORMANCE.md](docs/PERFORMANCE.md)) |
| `npm run prisma:migrate:deploy` | Bekleyen migration'ları uygula |
| `npm run prisma:migrate:dev` | Şema değişikliğinden yeni migration üret (geliştirme) |
| `npm run prisma:studio` | Veritabanını tarayıcıda görüntüle |
| `npm run docs:openapi` | `docs/openapi.json` dosyasını yeniden üret |
| `npm run db:seed` | Demo verisini ekle (zaten varsa atlanır) |
| `npm run format` | Prettier ile biçimlendir |

## Bilinen sınırlar

Kur dönüşümü, başka bankalara transfer (EFT/FAST) ve transfer limitleri bu çalışmanın kapsamı dışındadır. Çalışan kaydı demo kolaylığı için herkese açıktır: kendini çalışan olarak kaydeden biri tüm müşterileri ve işlemleri görebilir. Tek bir hesaba saniyede yüzlerce yazma (ör. büyük üye iş yeri) satır kilidi nedeniyle sıraya girer. Ayrıntılar ve geliştirme fikirleri: [ARCHITECTURE.md → Bilinen sınırlar](docs/ARCHITECTURE.md#13-bilinen-sınırlar-ve-geliştirme-fikirleri)
