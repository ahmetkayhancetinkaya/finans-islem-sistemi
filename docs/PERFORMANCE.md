# Performans ve ölçeklenebilirlik

Bu doküman yük testinin nasıl çalıştırıldığını, ölçülen sonuçları ve sistemin yük altında nasıl
davrandığını anlatır. Yük testi gerçek bir hatayı (deadlock) ortaya çıkardı; bulgu ve düzeltme de
aşağıda.

## Yük testi nasıl çalıştırılır?

`scripts/load-test.ts` kendi verisini kurar: davet koduyla bir çalışan, 20 müşteri/hesap ve
bakiyeler. Yazma senaryoları veritabanına işlem eklediği için **test veritabanına bağlı bir API'ye**
karşı çalıştırılır (demo verisi kirlenmesin):

```bash
npm run build
PORT=3100 NODE_ENV=production \
DATABASE_URL=postgresql://finans:finans@127.0.0.1:5432/finans_test \
REDIS_URL=redis://:finans@127.0.0.1:6379/2 \
SESSION_SECRET=$(openssl rand -hex 32) EMPLOYEE_INVITE_CODE=yuk-testi-davet-kodu \
RATE_LIMIT_PER_MINUTE=0 REQUEST_TRACING=false LOG_LEVEL=warn \
node dist/main

# başka bir terminalde
BASE_URL=http://127.0.0.1:3100/api/v1 INVITE_CODE=yuk-testi-davet-kodu \
REQUESTS=1000 CONCURRENCY=50 npx ts-node scripts/load-test.ts
```

Her senaryoda 1000 istek, aynı anda 50 istek uçuşta olacak şekilde gönderilir. Sonunda tüm
hesapların mutabakatı (bakiye = ledger toplamı) kontrol edilir.

## Sonuçlar

Ortam: tek API kopyası, Intel i5-9300H (8 çekirdek), 16 GB RAM, Windows 11; PostgreSQL 16 ve
Redis 7 Docker'da, aynı makinede. Tracing kapalı, istek sınırı kapalı.

| Senaryo | İstek/sn | p50 (ms) | p95 (ms) | p99 (ms) | Hata |
|---|---|---|---|---|---|
| Okuma: hesap geçmişi (ilk sayfa, toplam sayısıyla) | 371 | 126 | 180 | 282 | 0 |
| Okuma: tüm işlemler, IBAN ile kısmi arama | 304 | 162 | 200 | 223 | 0 |
| Yazma: farklı hesap çiftleri arası transfer | 160 | 283 | 499 | 549 | 0 |
| Yazma: aynı iki hesap arası, karşılıklı (en kötü durum) | 85 | 555 | 750 | 813 | 0 |

- **Toplu transfer:** 50 alıcıya ödeme, 50 ayrı transferle **1107 ms**, tek toplu transferle
  **53 ms** sürdü (~20 kat). Toplu transferde sorgu sayısı alıcı sayısından bağımsızdır: tüm
  hesaplar tek sorguda kilitlenir; işlemler, ledger satırları ve bakiyeler üç toplu sorguyla yazılır.
- **Tutarlılık:** her çalıştırmanın sonunda 20/20 hesabın mutabakatı tuttu.

> Bu rakamlar tek makinede, uygulama ve veritabanı aynı donanımı paylaşırken ölçüldü. Amaç mutlak
> bir kapasite değil, darboğazları ve yük altındaki davranışı görmekti.

## Bulgu: yoğun hesapta deadlock

İlk çalıştırmada son senaryo (aynı iki hesap arasında 50 eşzamanlı karşılıklı transfer) şöyleydi:

| | Düzeltmeden önce | Düzeltmeden sonra |
|---|---|---|
| İstek/sn | 4 | **85** |
| p95 | 23.358 ms | **750 ms** |
| Hata | 436 / 1000 (500) | **0** |

Loglarda PostgreSQL `40P01 deadlock detected` hatası vardı. Sebep:

1. Yeni işlemin PENDING kaydı (`INSERT INTO transactions`) yabancı anahtar kontrolü için hesap
   satırlarına `FOR KEY SHARE` kilidi alır; bunu **kolon sırasıyla** yapar (önce kaynak, sonra hedef).
2. Para hareketi hesapları **id sırasıyla** `FOR UPDATE` ile kilitliyordu. `FOR UPDATE`,
   `FOR KEY SHARE` ile çakışır.
3. A→B işlem kaydı ile B→A para hareketi birer hesabı tutup diğerini bekleyince döngü oluşuyordu.

**Düzeltme:** kilit `SELECT … FOR NO KEY UPDATE` oldu. Bu kilit anahtar olmayan kolonları (bakiye)
güncellemek için tasarlanmıştır ve yabancı anahtar kontrollerini bloklamaz. İki para hareketi yine
birbirini bekler; eşzamanlı çekimlerin bakiyeyi eksiye düşürememesi garantisi aynen sürer.

Regresyon testleri (`test/db/concurrency.db-spec.ts`):
- kilit tutulurken o hesaba referans veren kaydın beklemeden yazılabildiği (eski kilitle bu test
  başarısız olur),
- aynı iki hesap arasında 60 eşzamanlı karşılıklı transferin hepsinin başarılı olduğu.

Ayrıca geçici veritabanı hataları (kilit bekleme süresi, dolu bağlantı havuzu, deadlock) artık 500
yerine **503 SERVICE_BUSY + Retry-After** döner; istemci aynı Idempotency-Key ile güvenle tekrar
deneyebilir.

## Ölçeklenebilirlik için yapılanlar

| Konu | Yaklaşım |
|---|---|
| Yatay ölçekleme | API durumsuz: oturumlar ve istek sınırı sayaçları Redis'te. Birden fazla API kopyası nginx arkasında çalışabilir. |
| Büyük listeler | Keyset (cursor) sayfalama: `?cursor=` ile istenince `OFFSET` ve `COUNT(*)` çalışmaz, her sayfa aynı hızdadır. |
| Kısmi metin araması | IBAN ve işlem numarasında `LIKE '%…%'` için pg_trgm GIN indeksleri. |
| Toplu işlem | `POST /transactions/batch-transfer`: 100 alıcıya kadar tek transaction, sabit sayıda sorgu. |
| Kilit süresi | Hesaplar tek sorguda kilitlenir (`WHERE id = ANY(…) ORDER BY id FOR NO KEY UPDATE`). |
| Aşırı yük | IP başına dakikalık istek sınırı (Redis), geçici hatalarda 503 + Retry-After. |
| Bellek | İstek akışı izleme belleği sınırlı (son 300 istek, 10 dk); üretimde `REQUEST_TRACING=false` önerilir. |

## Bilinen sınırlar

- Tek bir hesaba yönelik yazma işlemleri, doğası gereği sıraya girer (satır kilidi). Saniyede
  yüzlerce işlem alan tek bir hesap (ör. büyük bir üye iş yeri) için hareketleri biriktirip toplu
  yazmak veya alt hesaplara bölmek gerekir.
- Raporlar canlı tablodan hesaplanır; çok yüksek hacimde günlük özet tabloları (materialized view)
  gerekir.
- Yük testi tek makinede yapıldı; gerçek kapasite planlaması ayrı veritabanı sunucusuyla ölçülmelidir.
