# Veritabanı

PostgreSQL 16 üzerinde, Prisma ile yönetilen şema. Bu doküman tabloları, kolonları, veri bütünlüğü
kurallarını ve paranın tablolarda nasıl hareket ettiğini anlatır. Tasarım kararlarının gerekçeleri
için: [ARCHITECTURE.md](ARCHITECTURE.md).

Aynı açıklamalar veritabanının içinde de var (`COMMENT ON`): DBeaver, pgAdmin veya TablePlus'ta bir
tabloyu açınca her kolonun açıklaması görünür. psql'de `\d+ accounts` ile görülebilir.

## İçindekiler

1. [Veritabanına bağlanma](#1-veritabanına-bağlanma)
2. [Genel bakış](#2-genel-bakış)
3. [Tablolar](#3-tablolar)
4. [Enum tipleri](#4-enum-tipleri)
5. [Veri bütünlüğü kuralları](#5-veri-bütünlüğü-kuralları)
6. [İndeksler](#6-indeksler)
7. [Para tablolarda nasıl hareket eder?](#7-para-tablolarda-nasıl-hareket-eder)
8. [Faydalı sorgular](#8-faydalı-sorgular)
9. [Migration'lar](#9-migrationlar)
10. [Geliştirme ve test veritabanları](#10-geliştirme-ve-test-veritabanları)
11. [Redis'te ne var?](#11-redis-te-ne-var)

---

## 1. Veritabanına bağlanma

`docker compose up` ile çalışan PostgreSQL sadece bu bilgisayardan erişilebilir (`127.0.0.1`).
Varsayılan bilgiler `.env.example` dosyasındadır:

| Ayar | Değer |
|---|---|
| Sunucu / port | `127.0.0.1:5432` |
| Kullanıcı / şifre | `finans` / `finans` |
| Uygulama veritabanı | `finans` |
| Test veritabanı | `finans_test` |

| Yöntem | Komut / araç |
|---|---|
| Prisma Studio (tarayıcıda tablo görünümü) | `npm run prisma:studio` → http://localhost:5555 |
| Masaüstü araç | DBeaver, pgAdmin veya TablePlus ile yukarıdaki bilgilerle bağlanın |
| Terminal | `docker compose exec postgres psql -U finans -d finans` |

> İşlem ve hareket kayıtlarını bu araçlardan silmeye veya değiştirmeye çalışırsanız veritabanı
> reddeder ([kurallar](#5-veri-bütünlüğü-kuralları)). Bu bilinçli bir tasarım.

## 2. Genel bakış

```mermaid
erDiagram
    customers ||--o{ accounts : "sahibidir"
    customers ||--o| users : "internet bankacılığı girişi"
    users ||--o{ transactions : "başlatır (denetim izi)"
    accounts ||--o{ transactions : "kaynak hesap"
    accounts ||--o{ transactions : "hedef hesap"
    transactions ||--|{ ledger_entries : "üretir (başarılıysa)"
    accounts ||--o{ ledger_entries : "bakiyesi değişir"

    customers {
        uuid id PK
        varchar first_name
        varchar last_name
        varchar email UK
        varchar phone "boş olabilir"
    }
    users {
        uuid id PK
        varchar email UK
        varchar password_hash "argon2id"
        user_role role
        uuid customer_id FK,UK "çalışanda boş"
        boolean is_active
    }
    accounts {
        uuid id PK
        varchar account_number UK "TR IBAN"
        uuid customer_id FK
        varchar name "hesap adı, boş olabilir"
        currency currency
        decimal balance "19,4 ve >= 0"
        account_status status
        int version
    }
    transactions {
        uuid id PK
        varchar reference_no UK "TRX-20261118-..."
        transaction_type type
        transaction_status status
        decimal amount "> 0"
        currency currency
        uuid source_account_id FK "yatırmada boş"
        uuid target_account_id FK "çekmede boş"
        varchar idempotency_key
        uuid initiated_by_user_id FK
    }
    ledger_entries {
        uuid id PK
        uuid transaction_id FK
        uuid account_id FK
        entry_direction direction "CREDIT / DEBIT"
        decimal amount "> 0"
        decimal balance_after ">= 0"
    }
```

Üç temel fikir:

- **Para kayan noktayla tutulmaz.** Tüm tutarlar `NUMERIC(19,4)` (`DECIMAL(19,4)`). `0.1 + 0.2` hatası
  olmaz; API'de tutarlar string olarak taşınır.
- **Geçmiş silinemez.** `transactions` ve `ledger_entries` trigger'larla korunur. Bir hata düzeltilecekse
  kayıt silinmez, yeni bir işlem yazılır (bankacılıktaki ters kayıt mantığı).
- **Çift taraflı kayıt.** `accounts.balance` her zaman o hesabın `ledger_entries` hareketlerinin
  toplamına eşittir. Hesap raporu bu eşitliği her seferinde kontrol eder (mutabakat).

## 3. Tablolar

Tüm tablolarda kimlikler UUID, zamanlar `TIMESTAMPTZ(3)` (UTC, milisaniye). Hiçbir tabloda kayıt
silme (`ON DELETE CASCADE`) yoktur: yabancı anahtarlar `RESTRICT` ile bağlıdır, yani hesabı olan
müşteri veya işlemi olan hesap silinemez.

### `customers`: müşteriler

Banka müşterileri. Bir müşterinin birden fazla hesabı ve en fazla bir internet bankacılığı kullanıcısı
olabilir. Müşteri şubede (çalışan tarafından) veya kendi kaydıyla oluşur.

| Kolon | Tip | Boş? | Açıklama |
|---|---|---|---|
| `id` | `uuid` | | Müşteri kimliği |
| `first_name` | `varchar(100)` | | Ad |
| `last_name` | `varchar(100)` | | Soyad |
| `email` | `varchar(255)` | | İletişim e-postası, **benzersiz** |
| `phone` | `varchar(20)` | ✓ | Telefon, ör. `+905551112233` |
| `created_at` | `timestamptz(3)` | | Oluşturulma zamanı |
| `updated_at` | `timestamptz(3)` | | Son güncelleme (Prisma otomatik günceller) |

### `users`: giriş yapabilen kullanıcılar

İnternet bankacılığı (müşteri) ve çalışan paneli kullanıcıları. Oturumlar bu tabloda değil, Redis'te
tutulur ([bkz.](#11-redis-te-ne-var)).

| Kolon | Tip | Boş? | Açıklama |
|---|---|---|---|
| `id` | `uuid` | | Kullanıcı kimliği; oturumda ve denetim izinde kullanılır |
| `email` | `varchar(255)` | | Giriş e-postası, **benzersiz** |
| `password_hash` | `varchar(255)` | | argon2id özeti (19 MiB, t=2, p=1). Şifrenin kendisi saklanmaz |
| `role` | `user_role` | | `EMPLOYEE` veya `CUSTOMER`; her istekte buradan okunur |
| `customer_id` | `uuid` | ✓ | Müşteri kullanıcısının müşterisi, **benzersiz**. Çalışanda boş |
| `is_active` | `boolean` | | `false` ise giriş yapamaz, açık oturumu da düşürülür |
| `last_login_at` | `timestamptz(3)` | ✓ | Son başarılı giriş |
| `created_at`, `updated_at` | `timestamptz(3)` | | Oluşturulma / güncelleme |

**Kural:** `CUSTOMER` rolündeki kullanıcı bir müşteriye bağlı olmak zorunda, `EMPLOYEE` hiçbir
müşteriye bağlı olamaz (`users_role_customer_link`).

### `accounts`: hesaplar

| Kolon | Tip | Boş? | Varsayılan | Açıklama |
|---|---|---|---|---|
| `id` | `uuid` | | | Hesap kimliği |
| `account_number` | `varchar(26)` | | | TR IBAN, mod-97 kontrollü, boşluksuz. **Benzersiz.** Banka kodu `99999` kurgusal |
| `customer_id` | `uuid` | | | Hesabın sahibi |
| `name` | `varchar(40)` | ✓ | | Müşterinin hesaba verdiği ad (ör. "Birikim"). Sadece sahibine ve çalışanlara görünür |
| `currency` | `currency` | | `TRY` | Para birimi; sonradan değişmez |
| `balance` | `decimal(19,4)` | | `0` | Güncel bakiye; **eksiye düşemez** |
| `status` | `account_status` | | `ACTIVE` | `PASSIVE` hesap para gönderemez ve alamaz |
| `version` | `integer` | | `0` | Her bakiye/durum değişikliğinde bir artar |
| `created_at`, `updated_at` | `timestamptz(3)` | | | Açılış / güncelleme |

`balance` ledger'dan hesaplanabilir ama ayrıca tutulur: bakiye sorgusu binlerce hareketi toplamak
yerine tek satır okur. İkisinin tutarlı kalmasını aynı transaction içinde yazılmaları sağlar.

### `transactions`: işlemler

Yatırma, çekme ve transferlerin hepsi, **başarısız olanlar dahil**.

| Kolon | Tip | Boş? | Açıklama |
|---|---|---|---|
| `id` | `uuid` | | İşlem kimliği |
| `reference_no` | `varchar(32)` | | Okunabilir işlem numarası, ör. `TRX-20261118-8F3K2Q9ZLM`. **Benzersiz** |
| `type` | `transaction_type` | | `DEPOSIT`, `WITHDRAWAL`, `TRANSFER` |
| `status` | `transaction_status` | | `PENDING` → `SUCCESS` veya `FAILED` |
| `amount` | `decimal(19,4)` | | Tutar, her zaman pozitif |
| `currency` | `currency` | | Hesap(lar)ın para birimiyle aynı |
| `source_account_id` | `uuid` | ✓ | Paranın çıktığı hesap; yatırmada boş |
| `target_account_id` | `uuid` | ✓ | Paranın girdiği hesap; çekmede boş |
| `description` | `varchar(255)` | ✓ | Kullanıcının açıklaması |
| `failure_code` | `varchar(64)` | ✓ | Başarısızsa hata kodu: `INSUFFICIENT_BALANCE`, `ACCOUNT_INACTIVE`, `CURRENCY_MISMATCH`… |
| `failure_reason` | `varchar(255)` | ✓ | Başarısızsa açıklama |
| `idempotency_key` | `varchar(64)` | ✓ | İstemcinin `Idempotency-Key` başlığı |
| `initiated_by_user_id` | `uuid` | ✓ | **Denetim izi:** işlemi başlatan kullanıcı |
| `created_at` | `timestamptz(3)` | | Kayıt zamanı |
| `completed_at` | `timestamptz(3)` | ✓ | Sonuçlanma zamanı; `PENDING` iken boş |

Hangi hesap kolonlarının dolu olacağını tür belirler:

| Tür | `source_account_id` | `target_account_id` |
|---|---|---|
| `DEPOSIT` | boş | dolu |
| `WITHDRAWAL` | dolu | boş |
| `TRANSFER` | dolu | dolu (kaynaktan farklı) |

`(initiated_by_user_id, idempotency_key)` birlikte benzersizdir: aynı kullanıcı aynı anahtarla tekrar
isterse ikinci işlem oluşmaz, ilk sonuç döner. Farklı kullanıcıların anahtarları çakışmaz.

### `ledger_entries`: hesap hareket defteri

Her **başarılı** işlem, etkilediği her hesap için bir satır üretir. Başarısız işlemin hareketi yoktur.

| Kolon | Tip | Açıklama |
|---|---|---|
| `id` | `uuid` | Hareket kimliği |
| `transaction_id` | `uuid` | Hareketi üreten işlem |
| `account_id` | `uuid` | Bakiyesi değişen hesap |
| `direction` | `entry_direction` | `CREDIT` (giriş, +) veya `DEBIT` (çıkış, −) |
| `amount` | `decimal(19,4)` | Tutar, her zaman pozitif |
| `balance_after` | `decimal(19,4)` | Hareketten hemen sonraki bakiye; ekstredeki "bakiye" sütunu buradan gelir |
| `created_at` | `timestamptz(3)` | Yazılma zamanı |

## 4. Enum tipleri

| Tip | Değerler | Anlamı |
|---|---|---|
| `account_status` | `ACTIVE`, `PASSIVE` | Pasif hesapta tüm para hareketleri reddedilir, kayıt ve geçmiş kalır |
| `currency` | `TRY`, `USD`, `EUR` | Farklı para birimleri arasında transfer yok (kur dönüşümü kapsam dışı) |
| `transaction_type` | `DEPOSIT`, `WITHDRAWAL`, `TRANSFER` | Yatırma, çekme, transfer |
| `transaction_status` | `PENDING`, `SUCCESS`, `FAILED` | Sadece `PENDING` → `SUCCESS`/`FAILED` geçişi mümkün |
| `entry_direction` | `CREDIT`, `DEBIT` | Hesaba giriş / hesaptan çıkış |
| `user_role` | `EMPLOYEE`, `CUSTOMER` | Banka çalışanı / müşteri |

## 5. Veri bütünlüğü kuralları

Bu kurallar Prisma şemasında ifade edilemediği için migration'larda SQL olarak yazılmıştır. Amaç:
uygulamada bir hata olsa bile veritabanının tutarsız hale gelememesi.

### CHECK kısıtları

| Kısıt | Tablo | Kural |
|---|---|---|
| `accounts_balance_non_negative` | `accounts` | `balance >= 0`: bakiye hiçbir koşulda eksiye düşemez |
| `accounts_name_not_blank` | `accounts` | Hesap adı ya boştur ya da en az bir görünür karakter içerir |
| `transactions_amount_positive` | `transactions` | `amount > 0` |
| `transactions_accounts_by_type` | `transactions` | Türe göre hesap kolonları ([tablo](#transactions-işlemler)) |
| `ledger_entries_amount_positive` | `ledger_entries` | `amount > 0` |
| `ledger_entries_balance_after_non_negative` | `ledger_entries` | `balance_after >= 0` |
| `users_role_customer_link` | `users` | Müşteri kullanıcısı müşteriye bağlı, çalışan bağlı değil |

### Trigger'lar (değişmezlik)

| Trigger | Tablo | Ne engeller |
|---|---|---|
| `ledger_entries_no_update_delete` | `ledger_entries` | Her `UPDATE` ve `DELETE` (append-only defter) |
| `transactions_guard` | `transactions` | `DELETE`; `reference_no`, `type`, `amount`, `currency`, hesaplar, `initiated_by_user_id`, `idempotency_key`, `created_at` değişikliği; sonuçlanmış işlemin durum değişikliği |

Denemek isterseniz (psql'de):

```sql
DELETE FROM ledger_entries WHERE id = (SELECT id FROM ledger_entries LIMIT 1);
-- HATA: ledger_entries kayıtları değiştirilemez veya silinemez (append-only)

UPDATE transactions SET amount = 1 WHERE status = 'SUCCESS' AND id = (SELECT id FROM transactions LIMIT 1);
-- HATA: transactions kaydının değişmez alanları güncellenemez
```

### Uygulamanın sağladığı kurallar

Veritabanının tek başına ifade edemediği, uygulamanın tek bir transaction içinde zorladığı kurallar:

- Bakiye kontrolü kilitli satır üzerinden yapılır (`SELECT ... FOR NO KEY UPDATE`; `FOR UPDATE` değil, çünkü o hesaba referans veren yeni kayıtların yabancı anahtar kontrolünü bloklayıp deadlock'a yol açıyordu); eşzamanlı iki çekim bakiyeyi
  aşamaz. Kilitler hesap id sırasıyla alınır, deadlock oluşmaz.
- Transferde iki hesabın para birimi aynı olmalı, iki hesap da aktif olmalı.
- `accounts.balance` ile `ledger_entries` aynı transaction içinde yazılır; biri yazılıp diğeri
  yazılamazsa ikisi de geri alınır.

## 6. İndeksler

| İndeks | Kolonlar | Neden |
|---|---|---|
| `customers_email_key` | `customers(email)` | Benzersizlik, e-postayla arama |
| `users_email_key` | `users(email)` | Benzersizlik, girişte kullanıcı bulma |
| `users_customer_id_key` | `users(customer_id)` | Bir müşteriye tek kullanıcı |
| `accounts_account_number_key` | `accounts(account_number)` | Benzersiz IBAN, IBAN ile hesap sorgulama |
| `accounts_customer_id_idx` | `accounts(customer_id)` | Müşterinin hesaplarını listeleme |
| `transactions_reference_no_key` | `transactions(reference_no)` | Benzersiz işlem numarası, numarayla arama |
| `transactions_initiated_by_user_id_idempotency_key_key` | `(initiated_by_user_id, idempotency_key)` | Kullanıcı başına idempotency |
| `transactions_source_account_id_created_at_idx` | `(source_account_id, created_at)` | Hesabın giden işlemleri, tarihe göre |
| `transactions_target_account_id_created_at_idx` | `(target_account_id, created_at)` | Hesabın gelen işlemleri, tarihe göre |
| `transactions_created_at_idx` | `transactions(created_at)` | Tarih aralıklı raporlar, tüm işlemler listesi |
| `transactions_status_idx` | `transactions(status)` | Başarı/başarısızlık istatistikleri |
| `ledger_entries_account_id_created_at_idx` | `(account_id, created_at)` | Hesap ekstresi ve dönem başı/sonu bakiye |
| `ledger_entries_transaction_id_idx` | `ledger_entries(transaction_id)` | İşlem detayında hareketler |
| `accounts_account_number_trgm_idx` | `accounts(account_number)` GIN, pg_trgm | IBAN'ın bir kısmıyla arama (`LIKE '%…%'`); normal B-tree başı joker karakterli aramayı kullanamaz |
| `transactions_reference_no_trgm_idx` | `transactions(reference_no)` GIN, pg_trgm | İşlem numarasının bir kısmıyla arama (`ILIKE '%…%'`) |

Keyset (cursor) sayfalamada bir sonraki sayfa `(created_at, id) < (son satır)` koşuluyla istenir; bu
koşul `(hesap, created_at)` indekslerini kullanır ve sayfa ne kadar ileride olursa olsun aynı hızdadır.

## 7. Para tablolarda nasıl hareket eder?

Örnek: A hesabından B hesabına 50 TL transfer (A'nın bakiyesi 200, B'nin 30).

```
0. SELECT transactions            → aynı kullanıcı aynı Idempotency-Key ile daha önce istediyse
                                     ilk sonuç döner, aşağıdaki adımlar hiç çalışmaz
1. INSERT transactions            → status = PENDING, amount = 50, source = A, target = B
                                     (transaction dışında: işlem başarısız olsa da kaydı kalır)
BEGIN
  2. SELECT ... FOR NO KEY UPDATE  → A ve B satırları tek sorguda kilitlenir (id sırasıyla)
  3. Kurallar: iki hesap aktif mi, para birimi aynı mı, A'da 50 var mı?
  4. UPDATE accounts A             → balance 200 → 150, version + 1
     UPDATE accounts B             → balance  30 →  80, version + 1
  5. INSERT ledger_entries         → (A, DEBIT, 50, balance_after 150)
                                      (B, CREDIT, 50, balance_after 80)
  6. UPDATE transactions           → status = SUCCESS, completed_at = now()
COMMIT
```

Uygulamadaki **İstek akışı paneli** bu adımların her birini, çalışan SQL ve tablo/kolon bilgisiyle
canlı olarak gösterir.

Sonuç olarak tablolarda:

| Tablo | Satır |
|---|---|
| `transactions` | 1 satır, `TRANSFER`, `SUCCESS` |
| `ledger_entries` | 2 satır: A için `DEBIT`, B için `CREDIT` |
| `accounts` | A: 150, B: 80 |

**Bakiye yetmezse** (3. adımda kural ihlali): transaction geri alınır (`ROLLBACK`), bakiyeler hiç
değişmemiş olur. 1. adımda yazılan PENDING kayıt ayrı bir güncellemeyle `FAILED` olarak,
`failure_code = INSUFFICIENT_BALANCE` ile işaretlenir. `ledger_entries`'e hiçbir satır
yazılmaz. Başarısız işlem kayıtlarda kalır ve istatistiklere girer.

| İşlem | `ledger_entries` |
|---|---|
| Yatırma (`DEPOSIT`) | 1 satır: hedef hesap `CREDIT` |
| Çekme (`WITHDRAWAL`) | 1 satır: kaynak hesap `DEBIT` |
| Transfer (`TRANSFER`) | 2 satır: kaynak `DEBIT`, hedef `CREDIT` |
| Başarısız işlem | satır yok |

## 8. Faydalı sorgular

**Mutabakat: her hesabın bakiyesi hareketlerinin toplamına eşit mi?** (Boş dönmeli.)

```sql
SELECT a.account_number, a.balance,
       COALESCE(SUM(CASE l.direction WHEN 'CREDIT' THEN l.amount ELSE -l.amount END), 0) AS ledger_toplami
FROM accounts a
LEFT JOIN ledger_entries l ON l.account_id = a.id
GROUP BY a.id
HAVING a.balance <> COALESCE(SUM(CASE l.direction WHEN 'CREDIT' THEN l.amount ELSE -l.amount END), 0);
```

**Bir müşterinin hesapları ve bakiyeleri:**

```sql
SELECT c.first_name || ' ' || c.last_name AS musteri, a.name AS hesap_adi,
       a.account_number, a.currency, a.balance, a.status
FROM customers c
JOIN accounts a ON a.customer_id = c.id
WHERE c.email = 'mehmet.kaya@demo.bank'
ORDER BY a.created_at;
```

**Bir hesabın ekstresi (son 20 hareket):**

```sql
SELECT t.created_at, t.reference_no, t.type, l.direction, l.amount, l.balance_after, t.description
FROM ledger_entries l
JOIN transactions t ON t.id = l.transaction_id
JOIN accounts a ON a.id = l.account_id
WHERE a.account_number = 'TR...'
ORDER BY l.created_at DESC
LIMIT 20;
```

**Son 30 günün başarı istatistiği:**

```sql
SELECT type, status, count(*) AS adet, sum(amount) AS toplam
FROM transactions
WHERE created_at >= now() - interval '30 days'
GROUP BY type, status
ORDER BY type, status;
```

**Başarısızlık sebepleri:**

```sql
SELECT failure_code, count(*) FROM transactions
WHERE status = 'FAILED' GROUP BY failure_code ORDER BY count(*) DESC;
```

**İşlemi kim başlattı? (denetim izi)**

```sql
SELECT t.reference_no, t.type, t.amount, u.email, u.role, t.created_at
FROM transactions t
LEFT JOIN users u ON u.id = t.initiated_by_user_id
ORDER BY t.created_at DESC
LIMIT 20;
```

**Bir kolonun veritabanındaki açıklaması:**

```sql
SELECT col_description('accounts'::regclass, attnum) FROM pg_attribute
WHERE attrelid = 'accounts'::regclass AND attname = 'balance';
```

## 9. Migration'lar

Şema değişiklikleri `prisma/migrations` altında sırayla uygulanır. API her başladığında bekleyen
migration'ları otomatik uygular (`prisma migrate deploy`).

| Migration | Ne yapar |
|---|---|
| `20261118000000_init` | Müşteri, hesap, işlem ve hareket tabloları; CHECK kısıtları; değişmezlik trigger'ları |
| `20261118145129_users` | Kullanıcılar ve rol–müşteri bağı kuralı |
| `20261118160000_transaction_audit` | Denetim izi (`initiated_by_user_id`), kullanıcı başına idempotency, trigger güncellemesi |
| `20261118190000_account_name` | Hesap adı kolonu ve boş isim kuralı |
| `20261119000000_schema_comments` | Tüm tablo, kolon, tip, kısıt ve trigger açıklamaları (`COMMENT ON`) |
| `20261119020000_search_trigram_indexes` | pg_trgm eklentisi ve kısmi arama için trigram GIN indeksleri |

Yeni bir kolon eklendiğinde açıklaması da yazılmalıdır: `test/db/schema-docs.db-spec.ts` açıklaması
olmayan tablo, kolon, kısıt, trigger veya enum bulursa başarısız olur.

## 10. Geliştirme ve test veritabanları

Aynı PostgreSQL içinde iki ayrı veritabanı vardır:

| Veritabanı | Kim kullanır | Ne olur |
|---|---|---|
| `finans` | Uygulama (arayüz ve API) | Demo verisi ilk açılışta eklenir (`SEED_DEMO_DATA=true`). Veriler `pgdata` volume'unda kalıcıdır; sadece `docker compose down -v` siler |
| `finans_test` | `npm run test:db` | Her test çalışmasında tüm tablolar boşaltılır, testler kendi verisini kurar. Demo verisine dokunmamak için ayrıdır |

`finans_test` veritabanı PostgreSQL konteyneri ilk açıldığında `docker/postgres-init/01-create-test-db.sh`
ile oluşturulur. Test adresi uygulama adresiyle aynıysa testler çalışmayı reddeder.

Demo verisini sıfırlamak için (tüm yerel verileri siler):

```powershell
docker compose down -v
```

```powershell
docker compose up -d --build
```

## 11. Redis'te ne var?

Redis kalıcı iş verisi tutmaz; sadece oturumlar ve giriş denemesi sayaçları vardır.

| Anahtar | Örnek | İçerik | Süre |
|---|---|---|---|
| `sess:<oturum-id>` | `sess:Dq6vZC…` | Oturumdaki kullanıcı (id, rol) | 30 dakika; her istekte yenilenir |
| `auth:fail:<e-posta>` | | Hatalı giriş sayacı; 5 hatada giriş geçici olarak kilitlenir | 15 dakika |
| `auth:invite:<IP>` | | Hatalı çalışan davet kodu sayacı | 15 dakika |
| `ratelimit:default:<IP>` | | Genel istek sınırı sayacı (IP başına) | 1 dakika |

Uygulama `0` numaralı Redis veritabanını, testler `1` numaralıyı kullanır. Bağlanmak için:

```powershell
docker compose exec redis redis-cli -a finans
```

İçeride `KEYS sess:*` açık oturumları, `TTL <anahtar>` kalan süreyi gösterir.
