-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "account_status" AS ENUM ('ACTIVE', 'PASSIVE');

-- CreateEnum
CREATE TYPE "currency" AS ENUM ('TRY', 'USD', 'EUR');

-- CreateEnum
CREATE TYPE "transaction_type" AS ENUM ('DEPOSIT', 'WITHDRAWAL', 'TRANSFER');

-- CreateEnum
CREATE TYPE "transaction_status" AS ENUM ('PENDING', 'SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "entry_direction" AS ENUM ('CREDIT', 'DEBIT');

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "first_name" VARCHAR(100) NOT NULL,
    "last_name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(20),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "account_number" VARCHAR(26) NOT NULL,
    "customer_id" UUID NOT NULL,
    "currency" "currency" NOT NULL DEFAULT 'TRY',
    "balance" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" "account_status" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL,
    "reference_no" VARCHAR(32) NOT NULL,
    "type" "transaction_type" NOT NULL,
    "status" "transaction_status" NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" "currency" NOT NULL,
    "source_account_id" UUID,
    "target_account_id" UUID,
    "description" VARCHAR(255),
    "failure_code" VARCHAR(64),
    "failure_reason" VARCHAR(255),
    "idempotency_key" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "direction" "entry_direction" NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "balance_after" DECIMAL(19,4) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customers_email_key" ON "customers"("email");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_account_number_key" ON "accounts"("account_number");

-- CreateIndex
CREATE INDEX "accounts_customer_id_idx" ON "accounts"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_reference_no_key" ON "transactions"("reference_no");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_idempotency_key_key" ON "transactions"("idempotency_key");

-- CreateIndex
CREATE INDEX "transactions_source_account_id_created_at_idx" ON "transactions"("source_account_id", "created_at");

-- CreateIndex
CREATE INDEX "transactions_target_account_id_created_at_idx" ON "transactions"("target_account_id", "created_at");

-- CreateIndex
CREATE INDEX "transactions_created_at_idx" ON "transactions"("created_at");

-- CreateIndex
CREATE INDEX "transactions_status_idx" ON "transactions"("status");

-- CreateIndex
CREATE INDEX "ledger_entries_account_id_created_at_idx" ON "ledger_entries"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_transaction_id_idx" ON "ledger_entries"("transaction_id");

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_source_account_id_fkey" FOREIGN KEY ("source_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_target_account_id_fkey" FOREIGN KEY ("target_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Veri bütünlüğü kuralları (Prisma şemasında ifade edilemeyen kısımlar)
-- Bu kurallar uygulamada bir hata olsa bile veritabanının tutarlı kalmasını garanti eder.
-- =====================================================================

-- Bakiye hiçbir koşulda eksiye düşemez (son savunma hattı).
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_balance_non_negative" CHECK ("balance" >= 0);

-- İşlem ve hareket tutarları pozitif olmalı.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_balance_after_non_negative" CHECK ("balance_after" >= 0);

-- İşlem türüne göre hangi hesap alanlarının dolu olacağı.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_accounts_by_type" CHECK (
  ("type" = 'DEPOSIT'    AND "source_account_id" IS NULL     AND "target_account_id" IS NOT NULL) OR
  ("type" = 'WITHDRAWAL' AND "source_account_id" IS NOT NULL AND "target_account_id" IS NULL) OR
  ("type" = 'TRANSFER'   AND "source_account_id" IS NOT NULL AND "target_account_id" IS NOT NULL
                         AND "source_account_id" <> "target_account_id")
);

-- Ledger kayıtları değiştirilemez ve silinemez (append-only).
CREATE OR REPLACE FUNCTION prevent_ledger_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries kayıtları değiştirilemez veya silinemez (append-only)';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ledger_entries_no_update_delete"
  BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();

-- İşlem kayıtları silinemez; tek izin verilen güncelleme durum geçişidir:
-- PENDING -> SUCCESS veya PENDING -> FAILED. Tutar, tür ve hesaplar asla değişmez.
CREATE OR REPLACE FUNCTION guard_transaction_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'transactions kayıtları silinemez';
  END IF;

  IF NEW."reference_no"      IS DISTINCT FROM OLD."reference_no"
  OR NEW."type"              IS DISTINCT FROM OLD."type"
  OR NEW."amount"            IS DISTINCT FROM OLD."amount"
  OR NEW."currency"          IS DISTINCT FROM OLD."currency"
  OR NEW."source_account_id" IS DISTINCT FROM OLD."source_account_id"
  OR NEW."target_account_id" IS DISTINCT FROM OLD."target_account_id"
  OR NEW."created_at"        IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'transactions kaydının değişmez alanları güncellenemez';
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" AND OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'Sonuçlanmış işlemin durumu değiştirilemez (% -> %)', OLD."status", NEW."status";
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "transactions_guard"
  BEFORE UPDATE OR DELETE ON "transactions"
  FOR EACH ROW EXECUTE FUNCTION guard_transaction_mutation();
