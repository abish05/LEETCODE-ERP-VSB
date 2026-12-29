-- Personal details collected through bulk import.
-- Additive only: every column is nullable, so existing rows are untouched.
ALTER TABLE "users" ADD COLUMN "dateOfBirth" DATE;
ALTER TABLE "users" ADD COLUMN "phone" TEXT;
ALTER TABLE "users" ADD COLUMN "idCardNo" TEXT;

-- One ID card number identifies one person. NULLs are not compared by a
-- unique index in PostgreSQL, so every row without one stays valid.
CREATE UNIQUE INDEX "users_idCardNo_key" ON "users"("idCardNo");
