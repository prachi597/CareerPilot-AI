-- AlterTable
ALTER TABLE "refresh_tokens"
ADD COLUMN "family_id" UUID,
ADD COLUMN "replaced_by_token_id" UUID;

-- Backfill existing rows
UPDATE "refresh_tokens"
SET "family_id" = "id"
WHERE "family_id" IS NULL;

-- Enforce NOT NULL after backfill
ALTER TABLE "refresh_tokens"
ALTER COLUMN "family_id" SET NOT NULL;

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx"
ON "refresh_tokens"("family_id");
