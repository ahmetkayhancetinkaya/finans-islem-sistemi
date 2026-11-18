-- =====================================================================
-- Veritabanı içi dokümantasyon: her tablo, kolon, enum tipi, kısıt, trigger ve fonksiyon
-- için açıklama. DBeaver / pgAdmin gibi araçlarda ve psql'de "\d+ tablo" ile görünür.
-- Ayrıntılı anlatım: docs/DATABASE.md
-- (COMMENT veri veya yapı değiştirmez; Prisma şemasıyla çakışmaz.)
-- =====================================================================

-- ---------------------------------------------------------------- Enum tipleri
COMMENT ON TYPE "account_status" IS 'Hesap durumu. ACTIVE: para gönderip alabilir. PASSIVE: tüm para hareketleri reddedilir, kayıt ve geçmiş korunur.';
COMMENT ON TYPE "currency" IS 'Desteklenen para birimleri: TRY, USD, EUR. Farklı para birimindeki hesaplar arasında transfer yapılamaz (kur dönüşümü yok).';
COMMENT ON TYPE "transaction_type" IS 'İşlem türü. DEPOSIT: para yatırma (sadece hedef hesap). WITHDRAWAL: para çekme (sadece kaynak hesap). TRANSFER: iki hesap arası.';
COMMENT ON TYPE "transaction_status" IS 'İşlem durumu. PENDING: kaydedildi, sonuçlanmadı. SUCCESS: bakiyeler güncellendi. FAILED: iş kuralı ihlali, para hareket etmedi. Sadece PENDING -> SUCCESS/FAILED geçişine izin verilir.';
COMMENT ON TYPE "entry_direction" IS 'Hesap hareketinin yönü. CREDIT: hesaba giriş (+). DEBIT: hesaptan çıkış (-).';
COMMENT ON TYPE "user_role" IS 'Kullanıcı rolü. EMPLOYEE: banka çalışanı, tüm müşteri ve raporlara erişir. CUSTOMER: sadece kendi hesapları.';

-- ---------------------------------------------------------------- customers
COMMENT ON TABLE "customers" IS 'Banka müşterileri. Bir müşterinin birden fazla hesabı ve en fazla bir internet bankacılığı kullanıcısı olabilir. Silinmez: hesabı olan müşteri RESTRICT ile korunur.';
COMMENT ON COLUMN "customers"."id" IS 'Müşteri kimliği (UUID).';
COMMENT ON COLUMN "customers"."first_name" IS 'Ad (en fazla 100 karakter).';
COMMENT ON COLUMN "customers"."last_name" IS 'Soyad (en fazla 100 karakter).';
COMMENT ON COLUMN "customers"."email" IS 'İletişim e-postası; benzersiz (customers_email_key).';
COMMENT ON COLUMN "customers"."phone" IS 'Telefon, isteğe bağlı. E.164 benzeri biçim: +905551112233.';
COMMENT ON COLUMN "customers"."created_at" IS 'Kaydın oluşturulma zamanı (UTC, milisaniye hassasiyetinde).';
COMMENT ON COLUMN "customers"."updated_at" IS 'Son güncelleme zamanı; Prisma tarafından otomatik güncellenir.';

-- ---------------------------------------------------------------- users
COMMENT ON TABLE "users" IS 'Sisteme giriş yapabilen kullanıcılar (internet bankacılığı ve çalışan paneli). Oturumlar burada değil, Redis''te tutulur.';
COMMENT ON COLUMN "users"."id" IS 'Kullanıcı kimliği (UUID). Oturumda ve transactions.initiated_by_user_id içinde kullanılır.';
COMMENT ON COLUMN "users"."email" IS 'Giriş e-postası; benzersiz (users_email_key). Müşteri kullanıcısında müşterinin e-postasıyla aynı tutulur.';
COMMENT ON COLUMN "users"."password_hash" IS 'argon2id şifre özeti (19 MiB, t=2, p=1). Şifrenin kendisi hiçbir yerde saklanmaz.';
COMMENT ON COLUMN "users"."role" IS 'EMPLOYEE veya CUSTOMER. Her istekte buradan okunur; oturumdaki eski bilgiye güvenilmez.';
COMMENT ON COLUMN "users"."customer_id" IS 'Müşteri kullanıcısının bağlı olduğu müşteri; benzersiz (bir müşteriye tek kullanıcı). Çalışanlarda boş (users_role_customer_link).';
COMMENT ON COLUMN "users"."is_active" IS 'false ise giriş yapamaz; açık oturumu da bir sonraki istekte düşürülür.';
COMMENT ON COLUMN "users"."last_login_at" IS 'Son başarılı giriş zamanı.';
COMMENT ON COLUMN "users"."created_at" IS 'Kaydın oluşturulma zamanı.';
COMMENT ON COLUMN "users"."updated_at" IS 'Son güncelleme zamanı.';
COMMENT ON CONSTRAINT "users_role_customer_link" ON "users" IS 'CUSTOMER rolündeki kullanıcı bir müşteriye bağlı olmak zorunda, EMPLOYEE hiçbir müşteriye bağlı olamaz.';

-- ---------------------------------------------------------------- accounts
COMMENT ON TABLE "accounts" IS 'Müşteri hesapları. Bakiye burada tutulur ve her zaman hesabın ledger_entries toplamına eşittir (çift taraflı kayıt). Para hareketlerinde satır SELECT ... FOR UPDATE ile kilitlenir.';
COMMENT ON COLUMN "accounts"."id" IS 'Hesap kimliği (UUID).';
COMMENT ON COLUMN "accounts"."account_number" IS 'TR IBAN (26 karakter, mod-97 kontrol haneli, boşluksuz). Banka kodu 99999 kurgusaldır. Benzersiz.';
COMMENT ON COLUMN "accounts"."customer_id" IS 'Hesabın sahibi olan müşteri.';
COMMENT ON COLUMN "accounts"."name" IS 'Müşterinin hesaba verdiği ad (ör. Birikim), isteğe bağlı, en fazla 40 karakter. Sadece hesap sahibine ve çalışanlara gösterilir.';
COMMENT ON COLUMN "accounts"."currency" IS 'Hesabın para birimi; hesap açıldıktan sonra değişmez.';
COMMENT ON COLUMN "accounts"."balance" IS 'Güncel bakiye. NUMERIC(19,4): kayan nokta hatası yok. Eksiye düşemez (accounts_balance_non_negative).';
COMMENT ON COLUMN "accounts"."status" IS 'ACTIVE veya PASSIVE. Pasif hesaba para gönderilemez, pasif hesaptan çekilemez.';
COMMENT ON COLUMN "accounts"."version" IS 'Her bakiye veya durum değişikliğinde bir artan sürüm numarası (değişiklik takibi ve iyimser kilitleme için).';
COMMENT ON COLUMN "accounts"."created_at" IS 'Hesabın açılış zamanı.';
COMMENT ON COLUMN "accounts"."updated_at" IS 'Son güncelleme zamanı.';
COMMENT ON CONSTRAINT "accounts_balance_non_negative" ON "accounts" IS 'Son savunma hattı: uygulamada bir hata olsa bile bakiye eksiye düşemez.';
COMMENT ON CONSTRAINT "accounts_name_not_blank" ON "accounts" IS 'Hesap adı ya boştur (NULL) ya da en az bir görünür karakter içerir.';

-- ---------------------------------------------------------------- transactions
COMMENT ON TABLE "transactions" IS 'Tüm para hareketleri (yatırma, çekme, transfer). Başarısız işlemler de kaydedilir. Kayıtlar silinemez; sadece PENDING durumundaki işlemin sonucu yazılabilir (transactions_guard).';
COMMENT ON COLUMN "transactions"."id" IS 'İşlem kimliği (UUID).';
COMMENT ON COLUMN "transactions"."reference_no" IS 'İnsanların okuyabileceği benzersiz işlem numarası, ör. TRX-20261118-8F3K2Q9ZLM (tarih + rastgele 10 karakter).';
COMMENT ON COLUMN "transactions"."type" IS 'DEPOSIT, WITHDRAWAL veya TRANSFER. Hangi hesap kolonlarının dolu olacağını belirler (transactions_accounts_by_type).';
COMMENT ON COLUMN "transactions"."status" IS 'PENDING, SUCCESS veya FAILED. İşlem önce PENDING kaydedilir, aynı akışta sonuçlanır.';
COMMENT ON COLUMN "transactions"."amount" IS 'İşlem tutarı, her zaman pozitif. Yön, hesap kolonlarından anlaşılır.';
COMMENT ON COLUMN "transactions"."currency" IS 'İşlemin para birimi; ilgili hesap(lar)ın para birimiyle aynıdır.';
COMMENT ON COLUMN "transactions"."source_account_id" IS 'Paranın çıktığı hesap. DEPOSIT işleminde boş.';
COMMENT ON COLUMN "transactions"."target_account_id" IS 'Paranın girdiği hesap. WITHDRAWAL işleminde boş.';
COMMENT ON COLUMN "transactions"."description" IS 'Kullanıcının yazdığı açıklama, isteğe bağlı (en fazla 255 karakter).';
COMMENT ON COLUMN "transactions"."failure_code" IS 'FAILED işlemde makine tarafından okunabilir hata kodu: INSUFFICIENT_BALANCE, ACCOUNT_INACTIVE, CURRENCY_MISMATCH vb.';
COMMENT ON COLUMN "transactions"."failure_reason" IS 'FAILED işlemde insan tarafından okunabilir hata açıklaması.';
COMMENT ON COLUMN "transactions"."idempotency_key" IS 'İstemcinin gönderdiği Idempotency-Key başlığı. Aynı kullanıcı aynı anahtarla tekrar isterse para ikinci kez hareket etmez, ilk sonuç döner.';
COMMENT ON COLUMN "transactions"."initiated_by_user_id" IS 'Denetim izi: işlemi başlatan kullanıcı (çalışan veya müşteri). Sonradan değiştirilemez.';
COMMENT ON COLUMN "transactions"."created_at" IS 'İşlemin kaydedildiği zaman; geçmiş ve raporlar bu zamana göre sıralanır.';
COMMENT ON COLUMN "transactions"."completed_at" IS 'İşlemin SUCCESS veya FAILED olarak sonuçlandığı zaman; PENDING iken boş.';
COMMENT ON CONSTRAINT "transactions_amount_positive" ON "transactions" IS 'İşlem tutarı sıfırdan büyük olmalı.';
COMMENT ON CONSTRAINT "transactions_accounts_by_type" ON "transactions" IS 'DEPOSIT: sadece hedef hesap. WITHDRAWAL: sadece kaynak hesap. TRANSFER: ikisi de dolu ve birbirinden farklı.';
COMMENT ON TRIGGER "transactions_guard" ON "transactions" IS 'İşlem kaydının silinmesini, değişmez alanlarının güncellenmesini ve sonuçlanmış işlemin durumunun değişmesini engeller.';
COMMENT ON FUNCTION guard_transaction_mutation() IS 'transactions_guard trigger fonksiyonu: DELETE reddedilir; reference_no, type, amount, currency, hesaplar, initiated_by_user_id, idempotency_key ve created_at değişmez; status sadece PENDING iken değişebilir.';

-- ---------------------------------------------------------------- ledger_entries
COMMENT ON TABLE "ledger_entries" IS 'Hesap hareket defteri (çift taraflı kayıt). Her başarılı işlem, etkilediği her hesap için bir satır üretir: yatırma 1 CREDIT, çekme 1 DEBIT, transfer 1 DEBIT + 1 CREDIT. Değiştirilemez ve silinemez (append-only).';
COMMENT ON COLUMN "ledger_entries"."id" IS 'Hareket kimliği (UUID).';
COMMENT ON COLUMN "ledger_entries"."transaction_id" IS 'Hareketi üreten işlem.';
COMMENT ON COLUMN "ledger_entries"."account_id" IS 'Bakiyesi değişen hesap.';
COMMENT ON COLUMN "ledger_entries"."direction" IS 'CREDIT: hesaba giriş, DEBIT: hesaptan çıkış.';
COMMENT ON COLUMN "ledger_entries"."amount" IS 'Hareket tutarı, her zaman pozitif.';
COMMENT ON COLUMN "ledger_entries"."balance_after" IS 'Hareketten hemen sonraki hesap bakiyesi (ekstre ve denetim için). Eksi olamaz.';
COMMENT ON COLUMN "ledger_entries"."created_at" IS 'Hareketin yazıldığı zaman.';
COMMENT ON CONSTRAINT "ledger_entries_amount_positive" ON "ledger_entries" IS 'Hareket tutarı sıfırdan büyük olmalı.';
COMMENT ON CONSTRAINT "ledger_entries_balance_after_non_negative" ON "ledger_entries" IS 'Hareket sonrası bakiye eksi olamaz.';
COMMENT ON TRIGGER "ledger_entries_no_update_delete" ON "ledger_entries" IS 'Hareket kayıtlarının güncellenmesini ve silinmesini engeller.';
COMMENT ON FUNCTION prevent_ledger_mutation() IS 'ledger_entries_no_update_delete trigger fonksiyonu: her UPDATE ve DELETE denemesini hatayla reddeder.';
