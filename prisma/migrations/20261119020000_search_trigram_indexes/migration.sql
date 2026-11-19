-- =====================================================================
-- Kısmi metin araması için trigram (pg_trgm) indeksleri.
--
-- İşlem listesinde IBAN'ın veya işlem numarasının bir kısmıyla arama yapılır
-- (LIKE '%9081 4784%', ILIKE '%8f3k%'). Başı joker karakterli LIKE normal B-tree indeksini
-- kullanamaz ve tüm tabloyu tarar. Trigram GIN indeksi metni üçlü harf gruplarına bölerek bu
-- aramaları indeksten yapar.
-- =====================================================================
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX "accounts_account_number_trgm_idx" ON "accounts" USING GIN ("account_number" gin_trgm_ops);
CREATE INDEX "transactions_reference_no_trgm_idx" ON "transactions" USING GIN ("reference_no" gin_trgm_ops);

COMMENT ON INDEX "accounts_account_number_trgm_idx" IS 'IBAN''ın bir kısmıyla arama (LIKE ''%...%'') için trigram indeksi.';
COMMENT ON INDEX "transactions_reference_no_trgm_idx" IS 'İşlem numarasının bir kısmıyla arama (ILIKE ''%...%'') için trigram indeksi.';
