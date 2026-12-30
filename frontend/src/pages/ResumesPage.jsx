import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteResume,
  downloadResume,
  extractResumeText,
  listResumes,
  uploadResume,
} from "../api/documents";

const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const STATUS_STYLES = {
  uploaded: {
    label: "Uploaded",
    className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  processing: {
    label: "Processing",
    className: "border-blue-500/30 bg-blue-500/10 text-blue-300",
  },
  ready: {
    label: "Ready",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  failed: {
    label: "Failed",
    className: "border-red-500/30 bg-red-500/10 text-red-300",
  },
};

function formatFileSize(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "Unknown size";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(isoString) {
  if (!isoString) {
    return "Unknown date";
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function validateSelectedPdf(file) {
  if (!file) {
    return "Please choose a PDF file to upload.";
  }

  const nameLower = (file.name || "").toLowerCase();
  if (!nameLower.endsWith(".pdf")) {
    return "Only PDF files with the .pdf extension are allowed.";
  }

  if (file.type !== "application/pdf") {
    return "Selected file must have MIME type application/pdf.";
  }

  if (file.size === 0) {
    return "The selected PDF file is empty.";
  }

  if (file.size > MAX_RESUME_SIZE_BYTES) {
    return "Resume file must not exceed 5 MB.";
  }

  return null;
}

function getSafeExtractionError(error) {
  const code = error?.code;
  const status = error?.status;

  if (code === "extraction_in_progress" || status === 409) {
    return "Text extraction is already running for this resume. Please wait a moment and refresh.";
  }
  if (code === "encrypted_pdf") {
    return "This PDF is password-protected or encrypted. Please upload an unlocked PDF.";
  }
  if (code === "no_extractable_text") {
    return "No extractable text was found in this PDF. Scanned or image-based PDFs require OCR.";
  }
  if (status === 504 || code === "ai_service_timeout") {
    return "Text extraction timed out. Please try again.";
  }
  if (code === "ai_service_auth_error") {
    return "AI service authentication failed. Please contact the administrator.";
  }
  if (code === "ai_service_invalid_response") {
    return "The AI service returned an invalid response. Please try again.";
  }
  if (code === "ai_service_error") {
    return "Unable to extract text from the resume PDF. Please try again.";
  }
  if (status === 502 || code === "ai_service_unavailable") {
    return "The AI text extraction service is currently unavailable. Please try again later.";
  }
  if (status === 503) {
    return "The AI text extraction service is temporarily unavailable. Please try again later.";
  }
  if (status >= 500) {
    return "Unable to extract text from this resume right now. Please try again.";
  }
  return error?.message || "Text extraction failed. Please try again.";
}

function getSafeActionError(error, fallbackMessage) {
  if (error?.status >= 500) {
    return fallbackMessage;
  }
  return error?.message || fallbackMessage;
}

function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] || {
    label: status || "Unknown",
    className: "border-slate-700 bg-slate-800 text-slate-300",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.className}`}
    >
      {status === "processing" && (
        <span
          className="h-2.5 w-2.5 animate-spin rounded-full border border-blue-300/40 border-t-blue-300"
          aria-hidden="true"
        />
      )}
      {style.label}
    </span>
  );
}

export default function ResumesPage() {
  const fileInputRef = useRef(null);
  const [documents, setDocuments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [extractingIds, setExtractingIds] = useState(() => new Set());
  const [downloadingIds, setDownloadingIds] = useState(() => new Set());
  const [deletingIds, setDeletingIds] = useState(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [extractionStats, setExtractionStats] = useState({});

  const fetchResumes = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setIsLoading(true);
      setLoadError("");
    }

    try {
      const data = await listResumes();
      setDocuments(Array.isArray(data?.documents) ? data.documents : []);
      if (!silent) {
        setLoadError("");
      }
    } catch (error) {
      const message = getSafeActionError(
        error,
        "Unable to load your resumes right now. Please try again."
      );
      if (!silent) {
        setLoadError(message);
      }
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchResumes();
  }, [fetchResumes]);

  function openFilePicker() {
    if (isUploading) {
      return;
    }
    setUploadError("");
    fileInputRef.current?.click();
  }

  async function handleFileSelected(event) {
    const file = event.target.files?.[0];
    if (!file || isUploading) {
      return;
    }

    setUploadError("");
    setFeedback(null);

    const validationError = validateSelectedPdf(file);
    if (validationError) {
      setUploadError(validationError);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    setIsUploading(true);
    try {
      await uploadResume(file);
      setFeedback({
        type: "success",
        message: "Resume uploaded successfully. Extract text to prepare it for analysis.",
      });
      await fetchResumes({ silent: true });
    } catch (error) {
      setUploadError(
        getSafeActionError(
          error,
          "Unable to upload your resume right now. Please try again."
        )
      );
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleExtract(doc) {
    if (extractingIds.has(doc.id) || doc.status === "processing") {
      return;
    }

    setFeedback(null);
    setConfirmDeleteId(null);
    setExtractingIds((prev) => new Set(prev).add(doc.id));

    try {
      const result = await extractResumeText(doc.id);
      const docInfo = result?.document;

      if (docInfo) {
        setExtractionStats((prev) => ({
          ...prev,
          [doc.id]: {
            pageCount: docInfo.pageCount ?? null,
            characterCount: docInfo.characterCount ?? null,
          },
        }));
      }

      const details = [];
      if (typeof docInfo?.pageCount === "number") {
        details.push(
          `${docInfo.pageCount} ${docInfo.pageCount === 1 ? "page" : "pages"}`
        );
      }
      if (typeof docInfo?.characterCount === "number") {
        details.push(`${docInfo.characterCount.toLocaleString()} characters`);
      }

      setFeedback({
        type: "success",
        message: details.length
          ? `Text extracted from "${doc.originalFilename}" (${details.join(", ")}).`
          : `Text extracted from "${doc.originalFilename}".`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        message: getSafeExtractionError(error),
      });
    } finally {
      await fetchResumes({ silent: true });
      setExtractingIds((prev) => {
        const next = new Set(prev);
        next.delete(doc.id);
        return next;
      });
    }
  }

  async function handleDownload(doc) {
    if (downloadingIds.has(doc.id)) {
      return;
    }

    setFeedback(null);
    setDownloadingIds((prev) => new Set(prev).add(doc.id));

    let objectUrl = null;
    try {
      const blob = await downloadResume(doc.id);
      objectUrl = URL.createObjectURL(blob);

      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = doc.originalFilename || "resume.pdf";
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      setFeedback({
        type: "error",
        message: getSafeActionError(
          error,
          "Unable to download this resume right now. Please try again."
        ),
      });
    } finally {
      if (objectUrl) {
        const urlToRevoke = objectUrl;
        window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
      }
      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.delete(doc.id);
        return next;
      });
    }
  }

  async function handleDelete(doc) {
    if (deletingIds.has(doc.id)) {
      return;
    }

    setFeedback(null);
    setDeletingIds((prev) => new Set(prev).add(doc.id));

    try {
      await deleteResume(doc.id);
      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      setExtractionStats((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      setConfirmDeleteId(null);
      setFeedback({
        type: "success",
        message: `Deleted "${doc.originalFilename}".`,
      });
    } catch (error) {
      setFeedback({
        type: "error",
        message: getSafeActionError(
          error,
          "Unable to delete this resume right now. Please try again."
        ),
      });
      await fetchResumes({ silent: true });
    } finally {
      setDeletingIds((prev) => {
        const next = new Set(prev);
        next.delete(doc.id);
        return next;
      });
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold text-slate-50">My Resumes</h2>
          <p className="mt-1 text-sm text-slate-400">
            Upload private PDF resumes (up to 5 MB), extract text, and manage
            your saved documents.
          </p>
        </div>

        <div className="shrink-0">
          <input
            ref={fileInputRef}
            id="resume-upload-input"
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileSelected}
            className="sr-only"
            aria-label="Choose a PDF resume file"
          />
          <button
            type="button"
            onClick={openFilePicker}
            disabled={isUploading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isUploading && (
              <span
                className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                aria-hidden="true"
              />
            )}
            {isUploading ? "Uploading..." : "Upload Resume"}
          </button>
        </div>
      </section>

      {/* Upload constraints / error */}
      <section className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-5 py-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-400">
            Accepted format: single unlocked PDF file (.pdf, application/pdf,
            maximum 5 MB). Files are stored privately for your account.
          </p>
          <button
            type="button"
            onClick={openFilePicker}
            disabled={isUploading}
            className="self-start text-xs font-medium text-blue-400 transition hover:text-blue-300 disabled:opacity-50 sm:self-auto"
          >
            {isUploading ? "Uploading PDF..." : "Browse PDF file"}
          </button>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200"
          >
            {uploadError}
          </div>
        )}
      </section>

      {/* Action feedback */}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === "error"
              ? "border-red-500/30 bg-red-500/10 text-red-200"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Resume list */}
      {isLoading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50 py-14">
          <div className="flex flex-col items-center gap-3">
            <span
              className="h-7 w-7 animate-spin rounded-full border-2 border-slate-700 border-t-blue-500"
              aria-hidden="true"
            />
            <p className="text-sm text-slate-400">Loading your resumes...</p>
          </div>
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center"
        >
          <p className="text-sm text-red-200">{loadError}</p>
          <button
            type="button"
            onClick={() => fetchResumes()}
            className="mt-4 rounded-lg border border-red-400/40 bg-red-500/15 px-4 py-2 text-sm font-medium text-red-100 transition hover:bg-red-500/25"
          >
            Retry
          </button>
        </div>
      ) : documents.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 px-6 py-14 text-center">
          <p className="text-base font-medium text-slate-200">
            No resumes uploaded yet
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
            Upload a PDF resume to extract its text and prepare it for future
            AI-powered analysis.
          </p>
          <button
            type="button"
            onClick={openFilePicker}
            disabled={isUploading}
            className="mt-5 inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:opacity-60"
          >
            Upload Your First Resume
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {documents.map((doc) => {
            const isExtracting =
              extractingIds.has(doc.id) || doc.status === "processing";
            const isDownloading = downloadingIds.has(doc.id);
            const isDeleting = deletingIds.has(doc.id);
            const isConfirmingDelete = confirmDeleteId === doc.id;
            const stats = extractionStats[doc.id];

            return (
              <article
                key={doc.id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-5"
              >
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="truncate text-base font-semibold text-slate-100">
                        {doc.originalFilename}
                      </h3>
                      <StatusBadge
                        status={isExtracting ? "processing" : doc.status}
                      />
                    </div>

                    <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-400">
                      <div>
                        <dt className="sr-only">File size</dt>
                        <dd>{formatFileSize(doc.sizeBytes)}</dd>
                      </div>
                      <div>
                        <dt className="sr-only">Uploaded date</dt>
                        <dd>Uploaded {formatDate(doc.createdAt)}</dd>
                      </div>
                      {doc.status === "ready" && stats && (
                        <div className="text-emerald-300/90">
                          <dt className="sr-only">Extraction stats</dt>
                          <dd>
                            {[
                              typeof stats.pageCount === "number"
                                ? `${stats.pageCount} ${stats.pageCount === 1 ? "page" : "pages"}`
                                : null,
                              typeof stats.characterCount === "number"
                                ? `${stats.characterCount.toLocaleString()} chars`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </dd>
                        </div>
                      )}
                    </dl>

                    {doc.status === "failed" && doc.errorMessage && (
                      <p
                        role="alert"
                        className="mt-3 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs text-red-200"
                      >
                        {doc.errorMessage}
                      </p>
                    )}

                    {isExtracting && (
                      <p className="mt-2 text-xs text-blue-300">
                        Extracting text from PDF. This can take up to 30
                        seconds...
                      </p>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    {(doc.status === "uploaded" || doc.status === "failed") && (
                      <button
                        type="button"
                        onClick={() => handleExtract(doc)}
                        disabled={isExtracting || isDeleting}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isExtracting && (
                          <span
                            className="h-3 w-3 animate-spin rounded-full border border-white/30 border-t-white"
                            aria-hidden="true"
                          />
                        )}
                        {isExtracting
                          ? "Extracting..."
                          : doc.status === "failed"
                            ? "Retry Extraction"
                            : "Extract Text"}
                      </button>
                    )}

                    {doc.status === "processing" && !extractingIds.has(doc.id) && (
                      <span className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs font-medium text-blue-300">
                        Extracting...
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDownload(doc)}
                      disabled={isDownloading || isDeleting}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isDownloading ? "Downloading..." : "Download"}
                    </button>

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDelete(doc)}
                          disabled={isDeleting}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-500 disabled:opacity-60"
                        >
                          {isDeleting ? "Deleting..." : "Confirm Delete"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                          className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800 disabled:opacity-60"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        disabled={isExtracting || isDeleting}
                        className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
