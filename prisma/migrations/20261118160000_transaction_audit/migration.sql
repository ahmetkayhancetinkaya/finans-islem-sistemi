-- DropIndex
DROP INDEX "transactions_idempotency_key_key";

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "initiated_by_user_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "transactions_initiated_by_user_id_idempotency_key_key" ON "transactions"("initiated_by_user_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_initiated_by_user_id_fkey" FOREIGN KEY ("initiated_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Değişmezlik kuralının güncellenmesi: işlemi başlatan kullanıcı ve idempotency anahtarı da
-- sonradan değiştirilemez (denetim izi ve tekrar koruması bozulamasın).
-- =====================================================================
CREATE OR REPLACE FUNCTION guard_transaction_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'transactions kayıtları silinemez';
  END IF;

  IF NEW."reference_no"         IS DISTINCT FROM OLD."reference_no"
  OR NEW."type"                 IS DISTINCT FROM OLD."type"
  OR NEW."amount"               IS DISTINCT FROM OLD."amount"
  OR NEW."currency"             IS DISTINCT FROM OLD."currency"
  OR NEW."source_account_id"    IS DISTINCT FROM OLD."source_account_id"
  OR NEW."target_account_id"    IS DISTINCT FROM OLD."target_account_id"
  OR NEW."initiated_by_user_id" IS DISTINCT FROM OLD."initiated_by_user_id"
  OR NEW."idempotency_key"      IS DISTINCT FROM OLD."idempotency_key"
  OR NEW."created_at"           IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'transactions kaydının değişmez alanları güncellenemez';
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" AND OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'Sonuçlanmış işlemin durumu değiştirilemez (% -> %)', OLD."status", NEW."status";
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
