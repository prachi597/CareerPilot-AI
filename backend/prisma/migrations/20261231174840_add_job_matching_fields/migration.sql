-- AlterTable
ALTER TABLE "match_results" ADD COLUMN     "areas_to_improve" JSONB,
ADD COLUMN     "document_id" UUID,
ADD COLUMN     "qualification_match" JSONB,
ADD COLUMN     "recommendations" JSONB,
ADD COLUMN     "relevant_experience" JSONB,
ADD COLUMN     "strengths" JSONB;

-- CreateIndex
CREATE INDEX "match_results_document_id_idx" ON "match_results"("document_id");

-- CreateIndex
CREATE INDEX "match_results_job_description_id_idx" ON "match_results"("job_description_id");

-- AddForeignKey
ALTER TABLE "match_results" ADD CONSTRAINT "match_results_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
