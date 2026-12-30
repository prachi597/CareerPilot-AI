/*
  Warnings:

  - A unique constraint covering the columns `[storage_key]` on the table `documents` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[token_hash]` on the table `refresh_tokens` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "documents_user_id_kind_idx";

-- DropIndex
DROP INDEX "user_skills_user_id_idx";

-- CreateIndex
CREATE UNIQUE INDEX "documents_storage_key_key" ON "documents"("storage_key");

-- CreateIndex
CREATE INDEX "documents_user_id_kind_created_at_idx" ON "documents"("user_id", "kind", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "resume_analyses_document_id_idx" ON "resume_analyses"("document_id");
