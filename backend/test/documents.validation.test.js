
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const request = require("supertest");

const { app } = require("../src/app");
const {
  MAX_RESUME_SIZE_BYTES,
  isValidUuid,
  isValidStorageKey,
  sanitizeOriginalFilename,
  buildSafeDownloadFilename,
  hasPdfExtensionAndMime,
  hasPdfSignature,
  validateResumeFile,
} = require("../src/modules/documents/documents.validation");
const { resolveStoragePath } = require("../src/modules/documents/documents.service");

const VALID_PDF_BUFFER = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

test("accepts a valid PDF resume file", () => {
  const result = validateResumeFile({
    originalname: "student_resume.pdf",
    mimetype: "application/pdf",
    size: VALID_PDF_BUFFER.length,
    buffer: VALID_PDF_BUFFER,
  });

  assert.equal(result.error, undefined);
  assert.equal(result.value.originalFilename, "student_resume.pdf");
  assert.equal(result.value.mimeType, "application/pdf");
  assert.equal(result.value.sizeBytes, VALID_PDF_BUFFER.length);
});

test("rejects missing file", () => {
  const result = validateResumeFile(undefined);
  assert.equal(result.statusCode, 400);
  assert.equal(result.error.code, "missing_file");
});

test("rejects non-PDF extension and spoofed MIME types", () => {
  assert.equal(hasPdfExtensionAndMime("resume.docx", "application/pdf"), false);
  assert.equal(hasPdfExtensionAndMime("resume.pdf", "text/plain"), false);

  const result = validateResumeFile({
    originalname: "resume.exe",
    mimetype: "application/pdf",
    size: VALID_PDF_BUFFER.length,
    buffer: VALID_PDF_BUFFER,
  });

  assert.equal(result.statusCode, 400);
  assert.equal(result.error.code, "invalid_file_type");
});

test("rejects file with invalid PDF signature even with .pdf MIME", () => {
  const fakePdf = Buffer.from("not really a pdf document");
  assert.equal(hasPdfSignature(fakePdf), false);

  const result = validateResumeFile({
    originalname: "fake.pdf",
    mimetype: "application/pdf",
    size: fakePdf.length,
    buffer: fakePdf,
  });

  assert.equal(result.statusCode, 400);
  assert.equal(result.error.code, "invalid_pdf_signature");
});

test("rejects empty file and oversized file over 5 MB", () => {
  const emptyResult = validateResumeFile({
    originalname: "empty.pdf",
    mimetype: "application/pdf",
    size: 0,
    buffer: Buffer.alloc(0),
  });

  assert.equal(emptyResult.statusCode, 400);
  assert.equal(emptyResult.error.code, "empty_file");

  const oversized = Buffer.alloc(MAX_RESUME_SIZE_BYTES + 1);
  Buffer.from("%PDF-").copy(oversized);

  const oversizedResult = validateResumeFile({
    originalname: "big.pdf",
    mimetype: "application/pdf",
    size: oversized.length,
    buffer: oversized,
  });

  assert.equal(oversizedResult.statusCode, 413);
  assert.equal(oversizedResult.error.code, "file_too_large");
});

test("sanitizes filenames and blocks path traversal keys", () => {
  assert.equal(
    sanitizeOriginalFilename("../../etc/passwd\\my_resume.pdf"),
    "my_resume.pdf"
  );

  assert.equal(
    buildSafeDownloadFilename('my";\r\nresume.pdf'),
    "my__resume.pdf"
  );

  const validKey = `${crypto.randomUUID()}.pdf`;

  assert.equal(isValidStorageKey(validKey), true);
  assert.equal(isValidStorageKey(`../${validKey}`), false);
  assert.equal(isValidStorageKey("resume.pdf"), false);
  assert.equal(isValidStorageKey("a/b.pdf"), false);
  assert.throws(() => resolveStoragePath("../secret.pdf"));
  assert.equal(isValidUuid("not-a-uuid"), false);
});

test("requires authentication on all resume endpoints before handling uploads", async () => {
  const sampleId = crypto.randomUUID();

  const uploadRes = await request(app)
    .post("/documents/resume")
    .attach("resume", VALID_PDF_BUFFER, {
      filename: "resume.pdf",
      contentType: "application/pdf",
    });

  assert.equal(uploadRes.status, 401);
  assert.equal(uploadRes.body?.error?.code, "unauthorized");

  const listRes = await request(app).get("/documents/resume");
  assert.equal(listRes.status, 401);

  const getRes = await request(app).get(`/documents/resume/${sampleId}`);
  assert.equal(getRes.status, 401);

  const downloadRes = await request(app).get(
    `/documents/resume/${sampleId}/download`
  );

  assert.equal(downloadRes.status, 401);

  const deleteRes = await request(app).delete(`/documents/resume/${sampleId}`);
  assert.equal(deleteRes.status, 401);
});
