# Mimari ve Teknik Tercihler

Bu doküman sistemin nasıl kurgulandığını ve her önemli kararın gerekçesini anlatır.

## İçindekiler

1. [Genel bakış](#1-genel-bakış)
2. [Modüller ve katmanlar](#2-modüller-ve-katmanlar)
3. [Veri modeli](#3-veri-modeli)
4. [Bir para hareketinin yaşam döngüsü](#4-bir-para-hareketinin-yaşam-döngüsü)
5. [Veri bütünlüğü](#5-veri-bütünlüğü)
6. [Eşzamanlılık](#6-eşzamanlılık)
7. [Idempotency](#7-idempotency)
8. [İşlem geçmişi ve raporlama](#8-işlem-geçmişi-ve-raporlama)
9. [Validasyon ve hata yönetimi](#9-validasyon-ve-hata-yönetimi)
10. [Test stratejisi](#10-test-stratejisi)
11. [Teknik tercihler](#11-teknik-tercihler)
12. [İstek akışı izleme](#12-istek-akışı-izleme)
13. [Bilinen sınırlar ve geliştirme fikirleri](#13-bilinen-sınırlar-ve-geliştirme-fikirleri)

---

## 1. Genel bakış

```mermaid
flowchart LR
    Client[İstemci] -->|HTTP / JSON + oturum çerezi| API[NestJS REST API]
    API -->|Prisma| DB[(PostgreSQL)]
    API -->|oturumlar| Redis[(Redis)]
    API -.->|/docs| Swagger[Swagger UI]
```

- **Uygulama:** Tek bir NestJS uygulaması (modüler monolit). Modüller arası bağımlılıklar tek yönlüdür, ileride bir modül ayrı servise çıkarılabilir.
- **Veritabanı:** PostgreSQL 16. Hem geliştirmede hem sunucuda Docker Compose ile aynı konteyner kullanılır. Böylece geliştirme ortamı ile canlı ortam birebir aynı olur. Veritabanı portu dışarıya açılmaz, API ona Docker'ın iç ağından bağlanır.
- **Durum:** Uygulama durumsuzdur (stateless): kalıcı veri PostgreSQL'de, oturumlar Redis'tedir. Aynı uygulamadan birden fazla kopya çalıştırılabilir, eşzamanlılık güvenliği veritabanı kilitleriyle sağlanır.

## 2. Modüller ve katmanlar

```mermaid
flowchart TD
    Customers[CustomersModule]
    Accounts[AccountsModule] --> Customers
    Transactions[TransactionsModule] --> Accounts
    Reports[ReportsModule] --> Accounts
    Prisma[PrismaModule - global]
    Customers --> Prisma
    Accounts --> Prisma
    Transactions --> Prisma
    Reports --> Prisma
```

| Modül | Sorumluluk |
|---|---|
| `customers` | Müşteri oluşturma, güncelleme, listeleme |
| `accounts` | Hesap açma (IBAN üretimi), bakiye sorgulama, aktif/pasif |
| `transactions` | Yükleme, çekme, transfer, işlem detayı ve hesap bazlı geçmiş |
| `reports` | Özet, dönemsel, istatistik ve hesap raporları |
| `common` | Hata formatı, validasyon yardımcıları, para/tarih/IBAN araçları |
| `prisma` | Veritabanı istemcisi |

Her modül içinde katmanlar şöyledir:

| Katman | Örnek | Görevi |
|---|---|---|
| Controller | `transactions.controller.ts` | HTTP: adres, parametre, Swagger tanımı. İş mantığı içermez. |
| DTO | `money-operation.dto.ts` | Girdi validasyonu ve cevap şekli |
| Service | `transactions.service.ts` | İş akışı ve veritabanı transaction'ları |
| Yardımcı servisler | `idempotency/`, `movement/`, `records/`, `batch/` | Tek sorumluluklu parçalar (aşağıya bakın) |
| Domain | `transaction-rules.ts`, `history-filters.ts`, `period-buckets.ts` | Saf fonksiyonlar: iş kuralları, filtre ve dönem hesapları. Veritabanına ve framework'e bağımlı değiller, tek başlarına test edilirler. |

## 3. Veri modeli

> Tüm tabloların kolon kolon açıklaması, kısıtlar, indeksler ve örnek sorgular: [DATABASE.md](DATABASE.md). Aynı açıklamalar veritabanının içinde de `COMMENT ON` olarak durur.

```mermaid
erDiagram
    customers ||--o{ accounts : "sahibi"
    accounts ||--o{ transactions : "kaynak (source)"
    accounts ||--o{ transactions : "hedef (target)"
    transactions ||--o{ ledger_entries : "üretir"
    accounts ||--o{ ledger_entries : "etkilenir"

    customers {
        uuid id PK
        varchar email UK
        varchar first_name
        varchar last_name
        varchar phone
    }
    accounts {
        uuid id PK
        varchar account_number UK "TR IBAN"
        varchar name "hesap adı (isteğe bağlı)"
        uuid customer_id FK
        currency currency
        decimal balance "19,4  >= 0"
        account_status status
        int version
    }
    transactions {
        uuid id PK
        varchar reference_no UK "TRX-YYYYMMDD-XXXXXXXXXX"
        transaction_type type
        transaction_status status
        decimal amount "19,4  > 0"
        uuid source_account_id FK
        uuid target_account_id FK
        varchar failure_code
        varchar idempotency_key UK
    }
    ledger_entries {
        uuid id PK
        uuid transaction_id FK
        uuid account_id FK
        entry_direction direction "CREDIT / DEBIT"
        decimal amount
        decimal balance_after
    }
```

### Çift taraflı kayıt (double-entry ledger)

Her başarılı işlem, etkilediği her hesap için `ledger_entries` tablosuna bir satır yazar:

| İşlem | Ledger satırları |
|---|---|
| Yükleme | hedef hesap: `CREDIT` |
| Çekme | kaynak hesap: `DEBIT` |
| Transfer | kaynak hesap: `DEBIT`, hedef hesap: `CREDIT` |

Bunun sonucu: **bir hesabın bakiyesi her zaman ledger satırlarının toplamına eşittir.** Hesap raporu bu eşitliği her seferinde kontrol eder (`reconciled` alanı). `balance_after` sütunu ekstre görünümünü ve denetimi kolaylaştırır.

`accounts.balance` sütunu ledger'dan türetilebilir ama ayrıca tutulur. Böylece bakiye sorgusu tek satır okur, binlerce hareketi toplamak gerekmez.

### İndeksler

- `transactions (source_account_id, created_at)` ve `(target_account_id, created_at)`: hesap bazlı geçmiş
- `transactions (created_at)`, `(status)`: raporlar
- `ledger_entries (account_id, created_at)`: hesap raporu ve bakiye hesabı

## 4. Bir para hareketinin yaşam döngüsü

Yükleme, çekme ve transfer aynı akışı kullanır (`TransactionsService.execute`). Yükleme "kaynağı olmayan", çekme "hedefi olmayan" bir transfer gibi ele alınır.

```mermaid
sequenceDiagram
    participant C as İstemci
    participant S as TransactionsService
    participant DB as PostgreSQL

    C->>S: POST /transactions/transfer (Idempotency-Key)
    S->>S: Aynı hesap mı? (değilse devam)
    S->>DB: Bu anahtarla işlem var mı?
    alt Var
        DB-->>S: Kayıtlı işlem
        S-->>C: Kayıtlı sonuç (Idempotent-Replayed: true)
    end
    S->>DB: Hesaplar var mı?
    S->>DB: INSERT transaction (PENDING)
    rect rgb(235, 245, 255)
    note over S,DB: Tek veritabanı transaction'ı
    S->>DB: BEGIN
    S->>DB: SELECT ... FOR NO KEY UPDATE (hesaplar, tek sorguda, id sırasıyla)
    S->>S: Kurallar: aktif mi, aynı para birimi mi, bakiye yeterli mi
    S->>DB: UPDATE accounts (bakiyeler)
    S->>DB: INSERT ledger_entries
    S->>DB: UPDATE transaction -> SUCCESS
    S->>DB: COMMIT
    end
    S-->>C: 201 + işlem detayı
    note over S,DB: Kural ihlali/hata: ROLLBACK, ardından<br/>ayrı bir sorguyla transaction -> FAILED (hata koduyla)
```

**Neden PENDING kaydı transaction'ın dışında?** Kural ihlalinde `ROLLBACK` para hareketlerini geri alır. PENDING kaydı da aynı transaction'da olsaydı o da silinirdi ve başarısız denemenin izi kalmazdı. Ayrı yazıldığı için her deneme kayıt altına alınır, başarısız olanlar `FAILED` durumuna ve hata koduyla işaretlenir. Bu da hem geçmişte görünmelerini hem de istatistiklere girmelerini sağlar.

**Kayıt oluşmadan reddedilen istekler:** validasyon hataları, aynı hesaba transfer ve olmayan hesaplar. Bunlar gerçek bir işlem girişimi sayılmaz.

## 5. Veri bütünlüğü

Bütünlük üç katmanda korunur. Her katman bir öncekinde gözden kaçabilecek hataya karşı güvencedir.

| Katman | Koruma |
|---|---|
| API (DTO) | Tutar formatı ve pozitifliği, UUID'ler, enum'lar, tanımsız alanların reddi |
| Servis | İş kuralları ve atomik veritabanı transaction'ı |
| Veritabanı | `CHECK` kısıtları, yabancı anahtarlar (`ON DELETE RESTRICT`), trigger'lar |

### Veritabanı kuralları (migration içinde)

- `accounts.balance >= 0`: bakiye hiçbir koşulda eksiye düşemez.
- `amount > 0`: işlem ve ledger tutarları pozitif olmalı.
- **İşlem türüne göre hesap alanları:** Yüklemede kaynak hesap boş, çekmede hedef hesap boş, transferde ikisi de dolu ve farklı olmalı.
- **`ledger_entries` değiştirilemez:** `UPDATE` ve `DELETE` trigger ile engellenir.
- **`transactions` silinemez:** Değişmez alanlar (tutar, tür, hesaplar, numara) güncellenemez. Tek izin verilen güncelleme durum geçişidir: `PENDING → SUCCESS` veya `PENDING → FAILED`. Sonuçlanmış bir işlemin durumu değişmez.

Böylece "işlem geçmişi silinmeyecek şekilde tasarlanmalı" şartı uygulama koduna değil veritabanına emanet edilir. Kodda bir hata olsa veya biri veritabanına doğrudan bağlansa bile geçmiş bozulamaz.

### Para gösterimi

| Yer | Tip | Neden |
|---|---|---|
| Veritabanı | `NUMERIC(19,4)` | Kayan nokta hatası yok. 15 tam hane, gelecekteki faiz/kur hesapları için 4 ondalık. |
| Uygulama | `Prisma.Decimal` (decimal.js) | `0.1 + 0.2 = 0.3` |
| API | String (`"150.75"`) | JSON number, JavaScript'te büyük tutarlarda hassasiyet kaybeder. |
| Girdi | En fazla 2 ondalık | Kuruştan küçük tutar kabul edilmez. |

### Para hareketi servisinin parçaları

Para hareketi akışı tek bir büyük sınıf yerine tek sorumluluklu sınıflara bölünmüştür:

| Sınıf | Sorumluluk |
|---|---|
| `TransactionsService` | Akışı yönetir (orkestrasyon): yatırma/çekme/transfer, hata durumunda FAILED kaydı |
| `IdempotencyService` | Tekrar gelen isteği tanıma, karşılaştırma, kayıtlı sonucu döndürme |
| `MoneyMovementService` | Atomik kısım: kilit, kurallar, bakiye ve ledger. Tekil ve toplu transfer ortak kullanır |
| `TransactionRecordService` | PENDING kaydı, FAILED işaretleme, okuma |
| `BatchTransferService` | Toplu transfer: tek transaction, sabit sayıda sorgu |
| `PendingSweeperService` | Takılı kalan PENDING işlemleri kapatan zamanlanmış görev |

## 6. Eşzamanlılık

**Sorun:** Bakiyesi 100 TL olan hesaba aynı anda iki ayrı 80 TL çekim isteği gelir. İkisi de "100 TL var" diye okursa hesap −60'a düşer.

**Çözüm: kötümser kilitleme (pessimistic locking).** Transaction içinde hesap satırları tek sorguda `SELECT ... FOR NO KEY UPDATE` ile kilitlenir. İkinci istek, birincinin `COMMIT`'ini bekler ve ancak sonra güncel bakiyeyi (20 TL) okuyup reddedilir. `CHECK (balance >= 0)` kısıtı ikinci güvencedir.

**Deadlock önleme:** A→B ve B→A transferleri aynı anda gelirse ve her biri önce kendi kaynağını kilitlerse, ikisi de birbirini sonsuza kadar bekler. Bu yüzden hesaplar her zaman **id sırasıyla** kilitlenir (`ORDER BY id`; PostgreSQL satır kilitlerini bu sırayla alır). İki işlem de önce aynı hesabı kilitlemeye çalıştığı için döngü oluşmaz.

**Neden `FOR UPDATE` değil `FOR NO KEY UPDATE`?** Yük testinde yakalandı: hesaba referans veren her `INSERT` (yeni işlemin PENDING kaydı, ledger satırı) yabancı anahtar kontrolü için hesap satırına `FOR KEY SHARE` kilidi alır ve bunu kolon sırasıyla (önce kaynak, sonra hedef) yapar. `FOR UPDATE` bu kilitle çakıştığı için A→B işlem kaydı ile B→A para hareketi deadlock'a giriyordu (aynı iki hesapta 50 eşzamanlı istekte %44 hata). `FOR NO KEY UPDATE` anahtar olmayan kolonları (bakiye) güncellemek için tasarlanmıştır ve yabancı anahtar kontrollerini bloklamaz; iki para hareketi yine birbirini bekler. Ayrıntı: [PERFORMANCE.md](PERFORMANCE.md#bulgu-yoğun-hesapta-deadlock).

**Takılı kalan işlemler:** İşlem önce PENDING kaydedilir, sonra ayrı bir transaction'da sonuçlanır. Uygulama tam arada çökerse kayıt PENDING kalır (para hareketi geri alınmıştır). `PendingSweeperService` dakikada bir, 2 dakikadan eski PENDING işlemleri `FAILED (PROCESSING_TIMEOUT)` yapar. Tek bir `UPDATE … WHERE status = 'PENDING'` olduğu için birden fazla API kopyasında güvenlidir; geç kalan bir transaction'ın SUCCESS'e geçişini de trigger reddeder.

**Yük altında geçici hatalar** (kilit bekleme süresi, dolu bağlantı havuzu, deadlock) `503 SERVICE_BUSY` + `Retry-After` döner; istemci aynı Idempotency-Key ile güvenle tekrar deneyebilir.

**Neden iyimser (optimistic) kilitleme değil?** İyimser kilitlemede çakışan işlem hata alır ve istemcinin tekrar denemesi gerekir. Para hareketlerinde çakışmanın sık olduğu sıcak hesaplarda (ör. bir işyeri hesabı) bu, gereksiz hata ve tekrar deneme demektir. Kötümser kilit işlemleri sıraya sokar ve hepsi bir sonuca ulaşır. `version` sütunu yine de her bakiye değişiminde artırılır; ileride optimistic kontrol veya değişiklik takibi için hazırdır.

**Neden SERIALIZABLE izolasyon değil?** Aynı güvenceyi sağlar ama çakışmada işlemi iptal eder (serialization failure) ve uygulamada tekrar deneme döngüsü gerektirir. Satır kilidi, korunan kaynak belli olduğu için (hesap satırları) daha basit ve öngörülebilirdir.

## 7. Idempotency

**Sorun:** İstemci transfer isteği gönderir, ağ kopar ve cevap gelmez. Para gitti mi bilemez, isteği tekrar gönderir. Para iki kez gitmemeli.

**Çözüm:** İstemci her yeni işlem için benzersiz bir `Idempotency-Key` header'ı gönderir (Stripe ve iyzico gibi ödeme API'lerindeki yöntem). Anahtar `transactions.idempotency_key` sütununda **unique** olarak saklanır.

- **Tekrar gelen istek:** Yeniden işlenmez, kayıtlı sonuç döner.
- **İki istek aynı anda gelirse:** İkincisinin `INSERT`'ü unique index'e takılır. Servis bunu yakalar ve kayıtlı sonucu döner. Yani yarış durumu (race condition) veritabanı tarafından çözülür.
- **Anahtar başka bir istek için yeniden kullanılırsa** (farklı tutar veya hesap): `IDEMPOTENCY_KEY_MISMATCH`. Yanlışlıkla aynı anahtarın kullanılması sessizce yanlış bir sonuç döndürmez.

Ayrıntılı davranış tablosu: [API.md → Idempotency](API.md#idempotency).

## 8. İşlem geçmişi ve raporlama

- **Geçmiş `transactions` tablosundan okunur, ledger'dan değil.** Başarısız işlemlerin ledger kaydı yoktur ama kullanıcı onları da görmelidir ("transferim neden olmadı?"). Her satır, sorgulanan hesabın bakış açısıyla döner: yön (`IN`/`OUT`), karşı hesap, işlem sonrası bakiye.
- **Keyset (cursor) sayfalama:** Geçmiş ve tüm işlemler listesi `?cursor=` alır. Bir sonraki sayfa `OFFSET` ile değil "son görülen satırdan sonrası" koşuluyla (`(created_at, id) < (…)`) istenir ve `COUNT(*)` çalışmaz; 10.000. sayfa da 1. sayfa kadar hızlıdır. Her yanıt `meta.nextCursor` döner; sayfa numarası (arayüz için) desteklenmeye devam eder.
- **Kısmi arama indeksleri:** IBAN ve işlem numarasında `LIKE '%…%'` araması pg_trgm GIN indeksleriyle yapılır.
- **Toplu transfer:** Bir hesaptan 100 alıcıya kadar tek transaction'da, ya hep ya hiç. Sorgu sayısı alıcı sayısından bağımsızdır (1 kilit + 2 toplu INSERT + 1 toplu UPDATE).
- **Kararlı sayfalama:** Sıralama alanı eşitse kayıtlar `id` ile de sıralanır. Bu olmasaydı eşit kayıtlar her sorguda farklı sırada gelebilir ve bir kayıt iki sayfada birden görünebilir ya da hiç görünmeyebilirdi.
- **Tarih aralıkları yarı açıktır:** `[başlangıç, bitiş)`. Sadece tarih verilen bitiş o günün tamamını kapsar. Geçmiş ve raporlar aynı yardımcıyı (`date-range.ts`) kullanır, böylece bir işlem ardışık iki dönemde birden sayılmaz. Tüm hesaplar UTC'dir.
- **Raporlar tutarlı bir anlık görüntü okur:** Bir rapor birden fazla sorgudan oluşur. Hepsi `REPEATABLE READ` izolasyonlu tek bir transaction'da çalışır. Rapor hazırlanırken yeni bir işlem tamamlansa bile toplamlar birbiriyle tutarlı kalır.
- **Dönemsel rapor tek SQL sorgusudur:** `date_trunc` ve `COUNT(*) FILTER (...)` ile her dönem ve para birimi için tüm metrikler tek turda hesaplanır. İşlem olmayan dönemler uygulama tarafında sıfırla doldurulur, böylece istemci doğrudan grafik çizebilir.
- **Farklı para birimleri asla toplanmaz:** Tüm raporlar para birimi bazında döner.
- **Dönem başı bakiye, başlangıçtan önceki tüm ledger hareketlerinin toplamıdır.** "Son kaydın bakiyesi" yöntemi, aynı milisaniyede birden fazla kayıt olduğunda belirsizdir; toplam ise her zaman kesindir.

## 9. Validasyon ve hata yönetimi

- **Global `ValidationPipe`:** `whitelist` ve `forbidNonWhitelisted` ayarlarıyla tanımsız alanlar reddedilir. Örneğin isteğe `balance` alanı eklenerek bakiye değiştirilemez.
- **Alanlar arası kurallar** (başlangıç > bitiş, min > max gibi) servis katmanında `ValidationException` ile `400` döner.
- **İş kuralları** `BusinessException` (makine tarafından okunabilir `code` alanıyla) fırlatır. Servis katmanı HTTP bilmez.
- **`AllExceptionsFilter`** her hatayı tek bir gövdeye çevirir: `{ statusCode, code, message, details?, path, timestamp }`. Servislerin yakalamadığı Prisma hataları (benzersizlik ihlali, kayıt bulunamadı) güvenli varsayılan kodlara eşlenir.
- **Beklenmeyen hatalarda** iç detaylar (SQL, stack trace) istemciye gösterilmez, sadece loglanır.
- **Ortam değişkenleri** açılışta doğrulanır. Hatalı yapılandırmayla uygulama hiç başlamaz (fail-fast).
- **Güvenlik başlıkları (helmet):** `X-Content-Type-Options`, `X-Frame-Options`, `Strict-Transport-Security`, `Content-Security-Policy`; Express sürüm bilgisi gizlenir.
- **Genel istek sınırı:** IP başına dakikada `RATE_LIMIT_PER_MINUTE` (varsayılan 300) istek; aşılırsa `429 TOO_MANY_REQUESTS` + `Retry-After`. Sayaç Redis'te (tüm API kopyaları ortak). Oturum kontrolünden önce çalışır, yani oturumsuz istek seli de sayılır. Gerçek istemci IP'si sadece özel ağdaki vekilden (nginx) gelen `X-Forwarded-For` ile alınır; dışarıdan uydurulamaz.

### Loglama

- **Yapılandırılmış (JSON) loglar:** Üretimde her satır tek bir JSON nesnesidir (`LOG_FORMAT=json`); geliştirmede okunabilir biçim. Log toplama araçları alanlara göre arar.
- **İstek kimliği:** Her isteğe `X-Request-Id` verilir (geçerliyse gelen kullanılır) ve yanıta eklenir. İstek boyunca yazılan tüm satırlara `requestId` (tracing açıksa `traceId`) eklenir; bir isteğe ait tüm loglar tek aramayla bulunur.
- **Erişim logu:** Her istek sonunda yöntem, adres (sorgu parametreleri hariç), durum, süre ve kullanıcı.
- **Güvenlik olayları (`context=Security`):** başarılı/başarısız giriş, giriş kilidi, rol uyuşmazlığı, devre dışı hesap, çıkış, oturum iptali, kayıtlar. Başarısızlar `warn` seviyesindedir. E-posta maskelenir (`ay***@demo.bank`); şifre, token gibi alanlar logda hiç görünmez.
- **401/403/429** cevapları `access_denied`, beklenmeyen hatalar stack ile `unhandled_error` olarak loglanır.

Hata kodlarının tam listesi: [API.md → Hata kodları](API.md#hata-kodları).

### Kimlik doğrulama ve yetkilendirme

- **Oturum (session) tabanlı giriş:** Oturum verisi Redis'te, tarayıcıda sadece imzalı ve `httpOnly` bir çerez (`SameSite=Lax`). JWT yerine oturum seçildi: çıkışta veya kullanıcı devre dışı bırakıldığında oturum sunucu tarafında anında iptal edilebilir. 30 dakika işlem yapılmazsa oturum düşer.
- **Şifreler argon2id ile hash'lenir** (OWASP önerisi: 19 MiB, 2 iterasyon). Kayıtlı olmayan e-postada da sahte bir hash doğrulanır; cevap süresinden ve mesajdan hangi e-postaların kayıtlı olduğu anlaşılamaz.
- **Kaba kuvvet koruması:** Bir e-posta için 15 dakikada 5 başarısız giriş olursa giriş 15 dakika kilitlenir (sayaç Redis'te, tüm API kopyaları ortak görür). Girişte oturum kimliği yenilenir (session fixation koruması).
- **Varsayılan kapalı:** Global `AuthGuard` her isteği kontrol eder; sadece `@Public()` işaretli endpoint'ler açıktır. Yeni eklenen bir endpoint unutulursa açık değil kapalı kalır. Oturumdaki kullanıcı her istekte veritabanından doğrulanır: devre dışı bırakılan kullanıcı bir sonraki istekte reddedilir.
- **İki seviyeli yetki:** Rol kontrolü (`@Roles(EMPLOYEE)`: müşteri yönetimi, hesap durumu, tüm işlemler, sistem raporları) ve sahiplik kontrolü (`AccessPolicy`: müşteri sadece kendi hesapları). Müşteri başkasının kaydını istediğinde `404` döner (OWASP API Security: Broken Object Level Authorization).
- **Tek giriş ekranı, iki taraf:** Girişte seçilen taraf (`role`) hesabın rolüyle eşleşmezse `ROLE_MISMATCH`. Çalışan kaydı e-posta ve şifreyle, ek doğrulama olmadan yapılır (demo amaçlı; bkz. bilinen sınırlar).
- **Denetim izi:** Her işlem, onu başlatan kullanıcıyla kaydedilir (`initiated_by_user_id`, değiştirilemez). Idempotency anahtarları kullanıcı başınadır; bir kullanıcının anahtarı başkasının işlemini döndüremez.

## 10. Test stratejisi

| Tür | Konum | Ne doğrular |
|---|---|---|
| Unit (domain) | `*/domain/*.spec.ts`, `common/**/*.spec.ts` | Saf fonksiyonlar: iş kuralları, IBAN algoritması, tutar validasyonu, tarih aralıkları, dönem dilimleri, filtre üretimi |
| Unit (servis) | `*.service.spec.ts` | İş akışları. Para hareketleri için bellekte çalışan, hata olduğunda değişiklikleri geri alan sahte bir veritabanı kullanılır; atomiklik, kilit sırası, idempotency ve FAILED kaydı bu sayede test edilir. |
| Integration (HTTP) | `test/*.e2e-spec.ts` | Uygulama gerçekten başlatılır ve HTTP istekleri atılır. Validasyon testlerinde veritabanı yerine sahte bir nesne konur; istek yanlışlıkla veritabanına ulaşırsa test başarısız olur. Bu, hatalı isteklerin servise hiç girmeden reddedildiğini kanıtlar. |
| Integration (gerçek veritabanı) | `test/db/*.db-spec.ts` | Gerçek PostgreSQL ile: aynı hesaba eşzamanlı 20 çekimde bakiyenin eksiye düşmemesi, karşılıklı transferlerde deadlock olmaması, aynı Idempotency-Key ile eşzamanlı isteklerde paranın tek kez hareket etmesi, trigger ve `CHECK` kısıtlarının doğrudan SQL'e karşı çalışması, uçtan uca para akışı, geçmiş filtreleri ve rapor SQL'leri. Test veritabanı adresi geliştirme veritabanıyla aynıysa testler çalışmayı reddeder. |

Saf fonksiyonlara ayrılan mantık (kurallar, filtreler, dönemler) veritabanı olmadan, milisaniyeler içinde test edilir. Bu yüzden testlerin büyük kısmı hızlıdır ve kenar durumlarına (sınır değerler, takvim geçişleri, kuruş hassasiyeti) odaklanır.

## 11. Teknik tercihler

| Karar | Seçim | Gerekçe | Değerlendirilen alternatif |
|---|---|---|---|
| Backend | NestJS + TypeScript | Modüler yapı, dependency injection, decorator tabanlı validasyon ve Swagger. Mimarisi Spring Boot'a benzer. | Express (yapı elle kurulur), Spring Boot / .NET (görevde kabul ediliyor) |
| ORM | Prisma | Tip güvenli sorgular, okunabilir şema, migration üretimi. Satır kilidi ve raporlar gibi ihtiyaçlarda `$queryRaw` ile parametreli ham SQL. | TypeORM (kilit desteği yerleşik ama tip güvenliği zayıf), Knex (daha fazla elle kod) |
| Veritabanı | PostgreSQL | Satır kilitleri, `CHECK` kısıtları, trigger'lar, `FILTER` ve `date_trunc` gibi raporlama özellikleri | MySQL (trigger ve `CHECK` desteği daha sınırlı) |
| Barındırma | Docker Compose ile kendi PostgreSQL'i | Geliştirme ve sunucu aynı ortam, tek komutla kurulum, dış hizmete bağımlılık yok | Yönetilen veritabanı (Supabase, RDS): yedekleme ve izleme hazır gelir ama ek yapılandırma ve dış bağımlılık getirir |
| API | REST + OpenAPI | Görev şartı. Swagger ile interaktif doküman. | gRPC, GraphQL |
| İş mantığının yeri | Uygulama katmanı (TypeScript) | Test edilebilirlik (Jest), okunabilirlik, görevin "backend NodeJS ile" şartı | PostgreSQL fonksiyonu / stored procedure (aşağıya bakın) |
| Para | `NUMERIC(19,4)` + Decimal + string | Bkz. [Para gösterimi](#para-gösterimi) | `float` (yuvarlama hatası), tamsayı kuruş (okunabilirlik düşük) |
| Kilitleme | `SELECT ... FOR NO KEY UPDATE` | Bkz. [Eşzamanlılık](#6-eşzamanlılık) | `FOR UPDATE` (FK kontrolleriyle deadlock), optimistic locking, SERIALIZABLE |
| Hesap numarası | Mod-97 kontrollü TR IBAN | Gerçekçi ve doğrulanabilir format. Banka kodu `99999` kurgusaldır. | Sıralı numara (tahmin edilebilir) |

### Neden stored procedure (RPC) değil?

Bazı projelerde (özellikle Supabase gibi platformlarda) transfer mantığı bir PostgreSQL fonksiyonu olarak yazılır ve `rpc('transfer')` diye çağrılır. Bu yaklaşım veritabanına tek tur atar ve atomikliği fonksiyonun kendisi sağlar. Bu projede tercih edilmedi:

- **Atomiklik zaten var:** Prisma'nın interactive transaction'ı aynı güvenceyi verir.
- **Test edilebilirlik:** İş kuralları TypeScript'te olduğu için Jest ile hızlıca ve kapsamlı şekilde test edilir. PL/pgSQL içindeki mantığı test etmek zordur.
- **Okunabilirlik ve bakım:** Ekibin çoğu TypeScript bilir. PL/pgSQL daha az bilinir ve hata ayıklaması zordur.
- **Görev şartı:** İş mantığının backend'de olması bekleniyor.

Veritabanı yine de son savunma hattıdır: `CHECK` kısıtları ve değişmezlik trigger'ları veritabanında durur. Yüksek hacimde tur sayısı darboğaz olursa, transfer akışı ileride tek bir fonksiyona taşınabilir.

## 12. İstek akışı izleme

Arayüzdeki İstek akışı paneli, bir tıklamanın frontend'den veritabanına kadar hangi yoldan geçtiğini gösterir. Backend tarafı **OpenTelemetry** ile toplanır; harici bir izleme sistemi (Jaeger vb.) gerekmez.

```
Tarayıcı ──(useApi kaydı: dosya, gövde, başlıklar)──► /api/v1/...
   │                                                     │ traceMiddleware: kök span, X-Trace-Id başlığı
   │                                                     ├─ Redis GET sess:…        (RedisSessionStore)
   │                                                     ├─ AuthGuard               (roller)
   │                                                     ├─ Controller.handler      (TracingInterceptor)
   │                                                     │   ├─ ValidationPipe <Dto> (kurallar class-validator metadata'sından)
   │                                                     │   └─ Service.method      (@Traced dekoratörü)
   │                                                     │        └─ Prisma Model.op → SQL (@prisma/instrumentation)
   │                                                     └─ AllExceptionsFilter     (hata varsa)
   ◄──── yanıt + X-Trace-Id ─────────────────────────────┘
   └──► GET /api/v1/dev/traces/:id  → adım ağacı (TraceView) → panel
```

- **Açıklama ve kod:** Panelde her adım açılınca Türkçe/İngilizce bir açıklama ve o adımda çalışan kod görünür. Backend kodu derleme sırasında TypeScript derleyici API'siyle indekslenir (`scripts/build-code-index.ts` → `dist/code-index.json`; geliştirmede ve testlerde ilk ihtiyaçta `src`'den üretilir). Her sınıf, metot ve üst düzey fonksiyon dosya yolu ve satır numarasıyla saklanır; span adı (`CustomersService.findAll`), DTO adı veya katman bu indeksle eşleştirilir. Prisma adımları için çağrının yapıldığı satırlar servis metodunun içinden bulunur; aynı çağrı birden çok dalda varsa (`if (source)` / `if (target)`) çalışma sayısına göre doğru dal, belirsizse dalların tamamı gösterilir. Frontend kodu Vite'ın `import.meta.glob(..., { query: '?raw' })` özelliğiyle ihtiyaç anında yüklenir ve isteği atan `api(...)` satırı adrese göre bulunur.
- **Bağlam taşıma:** Span'ler AsyncLocalStorage ile birbirine bağlanır; servis içinden çağrılan her Prisma sorgusu doğru üst adımın altına yerleşir.
- **SQL ve kolonlar:** Prisma motorunun ürettiği gerçek SQL (`db.query.text`) saklanır, `sql-parser.ts` hangi tablo ve kolonlara dokunulduğunu çıkarır (SELECT listesi, `INSERT` kolonları, `UPDATE SET`, `FOR NO KEY UPDATE`). Parametre değerleri hiç toplanmaz; sadece `$1, $2` yer tutucuları görünür.
- **Saklama:** Trace'ler bellekte tutulur (son 300 istek, 10 dakika). Harici bir depoya yazılmaz.
- **Erişim:** Bir trace'i sadece isteği yapan oturum görebilir; başkasının trace kimliğiyle sorgu 404 döner, oturumsuz istek 401. Şifre ve token gibi alanlar adımlardan çıkarılır; frontend de gövdedeki bu alanları maskeler.
- **Sıra önemli:** Prisma'nın SQL span'leri üretmesi için tracing, `PrismaClient` oluşturulmadan önce başlatılır (`main.ts` içinde `NestFactory.create`'ten önce).
- **Kapatma:** `REQUEST_TRACING=false` iken hiçbir span üretilmez (`withSpan` doğrudan fonksiyonu çağırır), panel de gizlenir. Üretimde kapatılması ya da OTLP ile Jaeger/Tempo gibi bir sisteme yönlendirilmesi önerilir.
- **Sadece masaüstü:** Panel `matchMedia('(min-width: 1024px)')` ile yalnızca geniş ekranlarda gösterilir; Nuxt UI'ın `UDashboardPanel` bileşeni olduğu için içeriğin üstüne binmez, yanına yerleşir ve genişliği sürüklenerek değiştirilir.

## 13. Bilinen sınırlar ve geliştirme fikirleri

Kapsamı görevle sınırlı tutmak için bilerek yapılmayanlar:

| Konu | Durum | Gerçek bir sistemde |
|---|---|---|
| Kur dönüşümü | Farklı para birimleri arasında transfer reddedilir | Kur servisi ve dönüşüm kaydı |
| Başka bankalara transfer | Sadece bu bankadaki hesaplar arasında | EFT/FAST entegrasyonu, karşı banka mutabakatı |
| Transfer limitleri | Günlük veya işlem başı limit yok | Kullanıcı ve hesap bazlı günlük limitler, büyük tutarlarda ek doğrulama |
| Para yatırma / çekme | Müşteri arayüzden kendi hesabında yapar; para kaynağı (nakit, kart, EFT) modellenmez | Ödeme sağlayıcısı veya ATM/şube entegrasyonu; çalışan rolünün bu yetkisi API'de kalır (demo verisi ve testler kullanır) |
| Olay yayını | Yok | Transactional outbox ile "işlem tamamlandı" olayları (bildirim, muhasebe entegrasyonu) |
| Rapor performansı | Raporlar canlı tablodan hesaplanır | Çok yüksek hacimde günlük özet tabloları veya materialized view |
| Hesap kapatma | Sadece aktif/pasif | Bakiyesi sıfır olan hesabın kalıcı kapatılması (`CLOSED`) |
| Gözlemlenebilirlik | JSON loglar (istek kimliği, güvenlik olayları) ve bellekte tutulan istek akışı (son 300 istek) | OTLP ile Jaeger/Tempo'ya trace aktarımı, Prometheus metrikleri, log toplama (Loki/ELK) |
| Çalışan kaydı | Herkese açık: e-posta ve şifreyle, ek doğrulama olmadan (demo kolaylığı için bilerek). Kendini çalışan olarak kaydeden biri tüm müşterileri ve işlemleri görebilir | Çalışan hesapları yönetici onayıyla veya kurumsal kimlik sistemiyle (SSO) açılır; kendi kendine kayıt kapalıdır |
| Tek hesaba yoğun yazma | Aynı hesaba gelen işlemler satır kilidiyle sıraya girer (ölçülen: ~85 işlem/sn) | Çok yoğun hesaplar için hareketleri biriktirip toplu yazma veya alt hesaplara bölme |
