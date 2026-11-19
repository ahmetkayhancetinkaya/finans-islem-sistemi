# API Dokümantasyonu

- **İnteraktif dokümantasyon (Swagger UI):** `http://localhost:3000/docs`
- **OpenAPI 3 şeması:** [`docs/openapi.json`](openapi.json) (çalışan uygulamada `/docs/openapi.json`)
- **Temel adres:** `http://localhost:3000/api/v1`

Swagger UI'da her endpoint'i tarayıcıdan deneyebilirsiniz. Bu sayfa, endpoint'lerin özetini ve ortak kuralları içerir.

## Ortak kurallar

| Konu | Kural |
|---|---|
| Sürümleme | Tüm adresler `/api/v1` ile başlar. |
| Tutarlar | String olarak gönderilir ve döner: `"150.75"`. En fazla 2 ondalık hane. JSON number da kabul edilir ama önerilmez. |
| Tarihler | ISO 8601. Saat dilimi verilmezse UTC kabul edilir. Sadece tarih verilen `endDate` o günün tamamını kapsar. |
| ID'ler | UUID. Geçersiz UUID'ye `400` döner. |
| Sayfalama | `?page=1&limit=20` (limit en fazla 100). Cevap: `{ data: [...], meta: { page, limit, total, totalPages } }` |
| Keyset sayfalama | İşlem geçmişi ve tüm işlemler listesi ayrıca `?cursor=` kabul eder: önceki cevaptaki `meta.nextCursor` gönderilir. İmleçle istenince `OFFSET` ve toplam sayımı yapılmaz (`total: null`), her sayfa aynı hızdadır. Son sayfada `nextCursor: null`. |
| İstek kimliği | Her cevapta `X-Request-Id` başlığı döner (isteğe geçerli bir `X-Request-Id` eklenirse o kullanılır). Sorun bildirirken bu kimlik verilirse ilgili tüm log satırları bulunur. |
| İstek sınırı | IP başına dakikada 300 istek (`RATE_LIMIT_PER_MINUTE`). Aşılırsa `429 TOO_MANY_REQUESTS` ve `Retry-After` başlığı. |
| Yoğunluk | Geçici veritabanı yoğunluğunda `503 SERVICE_BUSY` ve `Retry-After`; aynı `Idempotency-Key` ile güvenle tekrar denenebilir. |
| Bilinmeyen alanlar | İstek gövdesinde tanımsız alan varsa istek reddedilir (`400`). |
| Idempotency | Para hareketi endpoint'leri opsiyonel `Idempotency-Key` header'ı kabul eder (aşağıya bakın). |
| İstek akışı | `REQUEST_TRACING=true` iken her cevapta `X-Trace-Id` başlığı döner. `GET /dev/traces/{traceId}` isteğin adımlarını (guard, validasyon, servis, SQL, kaynak kod) verir; sadece isteği yapan oturum görebilir. Bu uçlar Swagger'da listelenmez. |

## Endpoint'ler

### Health
| Yöntem | Adres | Açıklama |
|---|---|---|
| GET | `/health` | Veritabanı ve Redis çalışıyor mu (biri düşerse `503`) |

### Kimlik doğrulama
| Yöntem | Adres | Açıklama |
|---|---|---|
| POST | `/auth/register` | Müşteri olarak kayıt ol (müşteri kaydı + kullanıcı), otomatik giriş |
| POST | `/auth/login` | Giriş yap; `fis.sid` oturum çerezi döner |
| POST | `/auth/logout` | Çıkış yap; oturum sunucuda silinir |
| GET | `/auth/me` | Oturumdaki kullanıcı |

Oturum, `httpOnly` ve `SameSite=Lax` bir çerezle taşınır; oturum verisi Redis'te durur. 30 dakika işlem yapılmazsa oturum düşer. Aynı e-posta için 15 dakika içinde 5 başarısız giriş olursa giriş 15 dakika engellenir (`429`).

| POST | `/auth/register/employee` | Banka çalışanı olarak kayıt (bankanın verdiği davet kodu gerekir) |
| POST | `/customers/{id}/login` | Çalışan, şubede açılmış müşteriye giriş bilgisi tanımlar |

Girişte opsiyonel `role` alanı gönderilebilir (`CUSTOMER` / `EMPLOYEE`): giriş ekranındaki "Müşteri / Banka çalışanı" seçimi. Hesabın rolü eşleşmezse `403 ROLE_MISMATCH` döner.

### Yetkilendirme

Varsayılan kapalıdır: `/health`, `/auth/login`, `/auth/register`, `/auth/register/employee` ve `/auth/logout` dışındaki her endpoint oturum ister (`401 UNAUTHENTICATED`).

| İşlem | Çalışan | Müşteri |
|---|---|---|
| Müşteri oluşturma, listeleme, güncelleme | ✓ | ✗ (403) |
| Müşteri detayı, hesap listesi, hesap açma | ✓ | Sadece kendisi |
| Hesap detayı, bakiye, işlem geçmişi, hesap raporu | ✓ | Sadece kendi hesapları |
| Hesabı aktif/pasif yapma | ✓ | ✗ (403) |
| Hesap adını değiştirme | ✓ | Sadece kendi hesapları |
| Para yatırma / çekme | ✓ (API üzerinden; arayüzde yok) | Sadece kendi hesabında |
| Transfer | ✓ | Sadece kendi hesabından, herhangi bir IBAN'a |
| İşlem detayı | ✓ | Kaynak veya hedef hesabı kendisinin olan işlemler |
| Sistem raporları (özet, dönemsel, istatistik) | ✓ | ✗ (403) |

Müşteri başkasına ait bir kaydı istediğinde `403` değil `404` döner: başka hesapların varlığı bile anlaşılamaz. Her işlem, onu başlatan kullanıcıyla birlikte kaydedilir (denetim izi). Idempotency anahtarları kullanıcı başınadır.

### Müşteriler
| Yöntem | Adres | Açıklama |
|---|---|---|
| POST | `/customers` | Müşteri oluştur |
| GET | `/customers?page&limit&search` | Müşterileri listele (ad, soyad, e-postada arama) |
| GET | `/customers/{id}` | Müşteri detayı |
| PATCH | `/customers/{id}` | Müşteri güncelle (sadece gönderilen alanlar) |

### Hesaplar
| Yöntem | Adres | Açıklama |
|---|---|---|
| POST | `/customers/{customerId}/accounts` | Müşteriye hesap aç (`TRY`, `USD`, `EUR`), isteğe bağlı hesap adıyla |
| GET | `/customers/{customerId}/accounts` | Müşterinin hesapları |
| GET | `/accounts/lookup?accountNumber=TR...` | IBAN ile hesap sorgula (müşteriye maskeli ad; kendi hesabıysa tam ad, `isOwn` ve hesap adı) |
| GET | `/accounts/{id}` | Hesap detayı |
| GET | `/accounts/{id}/balance` | Güncel bakiye |
| PATCH | `/accounts/{id}` | Hesap adını değiştir (`null` veya boş metin adı kaldırır) |
| PATCH | `/accounts/{id}/status` | Aktif / pasif yap |

### Finansal işlemler
| Yöntem | Adres | Açıklama |
|---|---|---|
| POST | `/transactions/deposit` | Para yükle |
| POST | `/transactions/withdraw` | Para çek |
| POST | `/transactions/transfer` | Hesaplar arası transfer (hedef: `targetAccountId` veya IBAN ile `targetAccountNumber`) |
| POST | `/transactions/batch-transfer` | Toplu transfer: bir hesaptan en fazla 100 alıcıya, tek transaction'da, ya hep ya hiç. Kural ihlalinde `details.itemIndex` hatalı kalemi gösterir. |
| GET | `/transactions/{id}` | İşlem detayı (hesaplara etkisiyle birlikte) |
| GET | `/transactions/reference/{referenceNo}` | İşlem numarasıyla detay |

### İşlem geçmişi
| Yöntem | Adres | Açıklama |
|---|---|---|
| GET | `/accounts/{accountId}/transactions` | Hesap bazlı geçmiş |

Filtreler: `startDate`, `endDate`, `type` (çoklu), `status` (çoklu), `direction` (`IN`/`OUT`), `minAmount`, `maxAmount`, `sortBy` (`createdAt`/`amount`), `sortOrder` (`asc`/`desc`), `page`, `limit`, `cursor`.

### Toplu transfer örneği

```bash
curl -X POST http://localhost:3000/api/v1/transactions/batch-transfer \
  -H "Content-Type: application/json" -H "Idempotency-Key: maas-2026-11" \
  -d '{"sourceAccountId":"<hesap-id>","items":[
        {"targetAccountNumber":"TR33 0006 1005 1978 6457 8413 26","amount":"15000.00","description":"Kasım maaşı"},
        {"targetAccountId":"<hesap-id>","amount":"12500.00"}]}'
```

Cevap (`201`): `{ sourceAccountId, currency, count, totalAmount, sourceBalanceAfter, transactions: [...] }`. Her alıcı için ayrı bir `TRANSFER` işlemi oluşur; ekstrelerde tekil transfer gibi görünür.

### Raporlar
| Yöntem | Adres | Açıklama |
|---|---|---|
| GET | `/reports/summary` | Para birimi bazında toplam giriş, çıkış, net akış ve transfer hacmi |
| GET | `/reports/periodic?period=daily\|weekly\|monthly` | Dönemsel rapor (boş dönemler sıfırla döner) |
| GET | `/reports/transaction-stats` | Başarılı/başarısız istatistikleri, başarı oranı, başarısızlık sebepleri |
| GET | `/reports/accounts/{accountId}` | Hesap hareket raporu: dönem başı/sonu bakiye, giriş/çıkış, mutabakat |

## Örnek akış

```bash
# 1) Müşteri oluştur
curl -X POST http://localhost:3000/api/v1/customers \
  -H "Content-Type: application/json" \
  -d '{"firstName":"Ayşe","lastName":"Yılmaz","email":"ayse@example.com"}'

# 2) Müşteriye TRY hesabı aç  (CUSTOMER_ID: 1. adımın cevabındaki id)
curl -X POST http://localhost:3000/api/v1/customers/CUSTOMER_ID/accounts \
  -H "Content-Type: application/json" -d '{"currency":"TRY"}'

# 3) Hesaba 1000 TL yükle
curl -X POST http://localhost:3000/api/v1/transactions/deposit \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 6f1c2a3e-1111-4222-8333-944455556666" \
  -d '{"accountId":"ACCOUNT_ID","amount":"1000.00","description":"Maaş"}'

# 4) Başka bir hesaba 250 TL transfer
curl -X POST http://localhost:3000/api/v1/transactions/transfer \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 0b6f9c1d-aaaa-4bbb-8ccc-dddd00001111" \
  -d '{"sourceAccountId":"ACCOUNT_ID","targetAccountId":"OTHER_ACCOUNT_ID","amount":"250.00"}'

# 5) Kasım ayında hesaptan çıkan transferler, büyükten küçüğe
curl "http://localhost:3000/api/v1/accounts/ACCOUNT_ID/transactions?startDate=2026-11-01&endDate=2026-11-30&direction=OUT&type=TRANSFER&sortBy=amount&sortOrder=desc"
```

### Başarılı transfer cevabı (`201 Created`)

```json
{
  "id": "5b0e8f0a-3c1d-4d3e-9a8b-2f6c7d8e9f01",
  "referenceNo": "TRX-20261118-8F3K2Q9ZLM",
  "type": "TRANSFER",
  "status": "SUCCESS",
  "amount": "250.00",
  "currency": "TRY",
  "sourceAccountId": "…",
  "targetAccountId": "…",
  "description": null,
  "failureCode": null,
  "failureReason": null,
  "createdAt": "2026-11-18T12:00:00.000Z",
  "completedAt": "2026-11-18T12:00:00.012Z",
  "entries": [
    { "accountId": "…", "direction": "DEBIT",  "amount": "250.00", "balanceAfter": "750.00", "createdAt": "…" },
    { "accountId": "…", "direction": "CREDIT", "amount": "250.00", "balanceAfter": "250.00", "createdAt": "…" }
  ]
}
```

### Başarısız işlem cevabı (`422 Unprocessable Entity`)

İş kuralına takılan işlem de kaydedilir (`FAILED`). Hata cevabında işlemin numarası yer alır:

```json
{
  "statusCode": 422,
  "code": "INSUFFICIENT_BALANCE",
  "message": "Hesap bakiyesi yetersiz",
  "details": {
    "accountId": "…",
    "transactionId": "…",
    "referenceNo": "TRX-20261118-Q7W2E9R4TY",
    "status": "FAILED"
  },
  "path": "/api/v1/transactions/withdraw",
  "timestamp": "2026-11-18T12:00:00.000Z"
}
```

## Idempotency

Para hareketi endpoint'leri (`deposit`, `withdraw`, `transfer`) opsiyonel bir `Idempotency-Key` header'ı kabul eder. Her yeni işlem için benzersiz bir değer (ör. UUID) kullanın. Değer 8-64 karakter olmalı, sadece harf, rakam ve `- _ . :` içerebilir.

| Durum | Cevap |
|---|---|
| İlk istek | Normal şekilde işlenir. |
| Aynı anahtar, aynı istek, ilk istek başarılı | Para tekrar hareket etmez. İlk sonuç döner, `Idempotent-Replayed: true` header'ı eklenir. |
| Aynı anahtar, aynı istek, ilk istek başarısız | Yeniden denenmez, aynı hata döner (`details.replayed: true`). |
| Aynı anahtar, ilk istek hâlâ işleniyor | `409 TRANSACTION_IN_PROGRESS` |
| Aynı anahtar, farklı istek (tutar, hesap veya tür farklı) | `422 IDEMPOTENCY_KEY_MISMATCH` |

## Hata kodları

Tüm hatalar aynı gövdeyle döner: `{ statusCode, code, message, details?, path, timestamp }`. İstemciler mesaj metnine değil `code` alanına göre davranmalıdır.

| HTTP | Kod | Anlamı |
|---|---|---|
| 400 | `VALIDATION_ERROR` | İstek doğrulanamadı. Alan bazlı detaylar `details` içinde. |
| 401 | `UNAUTHENTICATED` | Oturum yok veya geçersiz |
| 401 | `INVALID_CREDENTIALS` | E-posta veya şifre hatalı (kayıtlı olmayan e-postada da aynı cevap) |
| 403 | `ACCOUNT_DISABLED` | Kullanıcı hesabı devre dışı |
| 403 | `FORBIDDEN` | Rolün bu işleme yetkisi yok |
| 403 | `ROLE_MISMATCH` | Yanlış taraftan giriş (müşteri hesabıyla çalışan girişi veya tersi) |
| 403 | `INVALID_INVITE_CODE` | Çalışan davet kodu geçersiz |
| 403 | `EMPLOYEE_SIGNUP_DISABLED` | Bu ortamda çalışan kaydı kapalı |
| 409 | `EMAIL_ALREADY_REGISTERED` | Bu e-posta adresi zaten kayıtlı |
| 429 | `TOO_MANY_LOGIN_ATTEMPTS` | Çok fazla başarısız giriş; `details.retryAfterSeconds` kadar bekleyin |
| 404 | `NOT_FOUND` | Adres veya kayıt bulunamadı |
| 404 | `CUSTOMER_NOT_FOUND` | Müşteri bulunamadı |
| 404 | `ACCOUNT_NOT_FOUND` | Hesap bulunamadı |
| 404 | `TRANSACTION_NOT_FOUND` | İşlem bulunamadı |
| 409 | `CUSTOMER_EMAIL_EXISTS` | Bu e-postayla kayıtlı müşteri var |
| 409 | `CONFLICT` | Benzersizlik çakışması |
| 409 | `TRANSACTION_IN_PROGRESS` | Aynı Idempotency-Key ile gelen istek hâlâ işleniyor |
| 429 | `TOO_MANY_REQUESTS` | Genel istek sınırı aşıldı; `Retry-After` kadar bekleyin |
| 422 | `INSUFFICIENT_BALANCE` | Bakiye yetersiz |
| 422 | `ACCOUNT_INACTIVE` | Kaynak veya hedef hesap pasif |
| 422 | `CURRENCY_MISMATCH` | Farklı para birimli hesaplar arasında transfer |
| 422 | `SAME_ACCOUNT_TRANSFER` | Kaynak ve hedef hesap aynı |
| 422 | `IDEMPOTENCY_KEY_MISMATCH` | Idempotency-Key farklı bir istekte kullanılmış |
| 500 | `INTERNAL_ERROR` | Beklenmeyen hata. İç detaylar istemciye gösterilmez, loglanır. |
| 503 | `SERVICE_BUSY` | Geçici yoğunluk (kilit bekleme, bağlantı havuzu dolu); `Retry-After` sonra tekrar deneyin |
| – | `PROCESSING_TIMEOUT` | (İşlem kaydında) Zamanında sonuçlanmayan PENDING işlem otomatik olarak FAILED yapıldı; para hareket etmedi |

## Dokümantasyonu güncelleme

Endpoint ekledikten veya değiştirdikten sonra:

```bash
npm run docs:openapi
```

Bu komut uygulamayı veritabanına bağlanmadan ayağa kaldırır ve `docs/openapi.json` dosyasını yeniden üretir.
