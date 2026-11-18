-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('EMPLOYEE', 'CUSTOMER');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" "user_role" NOT NULL,
    "customer_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_customer_id_key" ON "users"("customer_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- Veri bütünlüğü: müşteri kullanıcısı tam olarak bir müşteri kaydına bağlıdır,
-- çalışan kullanıcısı hiçbir müşteri kaydına bağlı olamaz.
-- =====================================================================
ALTER TABLE "users" ADD CONSTRAINT "users_role_customer_link" CHECK (
  ("role" = 'CUSTOMER' AND "customer_id" IS NOT NULL) OR
  ("role" = 'EMPLOYEE' AND "customer_id" IS NULL)
);
