-- Müşterinin hesaplarına verdiği isim (ör. "Birikim", "Maaş hesabı"). İsteğe bağlı.
ALTER TABLE "accounts" ADD COLUMN "name" VARCHAR(40);

-- Boş veya sadece boşluktan oluşan isim tutulmaz (API zaten kırpar, bu son savunma hattı)
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_name_not_blank" CHECK ("name" IS NULL OR length(btrim("name")) > 0);
