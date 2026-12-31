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
    badge: "border-amber-400/35 bg-amber-500/12 text-amber-200",
    dot: "bg-amber-400",
    iconWrap: "border-amber-400/25 bg-amber-500/10 text-amber-300",
    topBar: "from-transparent via-amber-400/50 to-transparent",
  },
  processing: {
    label: "Processing",
    badge: "border-blue-400/35 bg-blue-500/15 text-blue-200",
    dot: "bg-blue-400",
    iconWrap: "border-blue-400/30 bg-blue-500/12 text-blue-300",
    topBar: "from-transparent via-blue-400/70 to-transparent",
  },
  ready: {
    label: "Ready",
    badge: "border-emerald-400/35 bg-emerald-500/12 text-emerald-200",
    dot: "bg-emerald-400",
    iconWrap: "border-emerald-400/25 bg-emerald-500/10 text-emerald-300",
    topBar: "from-transparent via-emerald-400/60 to-transparent",
  },
  failed: {
    label: "Failed",
    badge: "border-rose-400/35 bg-rose-500/12 text-rose-200",
    dot: "bg-rose-400",
    iconWrap: "border-rose-400/25 bg-rose-500/10 text-rose-300",
    topBar: "from-transparent via-rose-400/60 to-transparent",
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

function FileTextIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M7 3h7l5 5v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
    </svg>
  );
}

function UploadCloudIcon({ className = "h-6 w-6" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 16V7m0 0-3.5 3.5M12 7l3.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 16.5a4.5 4.5 0 0 0-3.2-4.3A5.5 5.5 0 0 0 6.2 10 4 4 0 0 0 4 17.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RefreshIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M20 11a8 8 0 1 0 2 5.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 4v7h-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function DownloadIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M12 4v11m0 0-4-4m4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 19h14" strokeLinecap="round" />
    </svg>
  );
}

function TrashIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SparkleIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.5l-1.9-5.4L5 10.2l5.1-1.9L12 3z" strokeLinejoin="round" />
    </svg>
  );
}

function CheckCircleIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.3 2.3 2.3 4.7-4.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AlertCircleIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4m0 4h.01" strokeLinecap="round" />
    </svg>
  );
}

function LockIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" strokeLinecap="round" />
    </svg>
  );
}

function CalendarIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" strokeLinecap="round" />
    </svg>
  );
}

function HardDriveIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 13l2-7h12l2 7v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5z" strokeLinejoin="round" />
      <path d="M4 13h16M8 16.5h.01" strokeLinecap="round" />
    </svg>
  );
}

function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] || {
    label: status || "Unknown",
    badge: "border-slate-700 bg-slate-800 text-slate-300",
    dot: "bg-slate-400",
  };

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${style.badge}`}
    >
      {status === "processing" ? (
        <span
          className="h-2.5 w-2.5 animate-spin rounded-full border border-blue-300/40 border-t-blue-200"
          aria-hidden="true"
        />
      ) : status === "ready" ? (
        <CheckCircleIcon className="h-3 w-3 shrink-0" />
      ) : status === "failed" ? (
        <AlertCircleIcon className="h-3 w-3 shrink-0" />
      ) : (
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`}
          aria-hidden="true"
        />
      )}
      {style.label}
    </span>
  );
}

function ResumesSkeleton() {
  return (
    <div
      className="space-y-3.5"
      aria-busy="true"
      aria-label="Loading your resumes"
    >
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="flex flex-col gap-4 rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80 p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <div className="h-12 w-12 shrink-0 animate-pulse rounded-xl bg-indigo-500/15" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="h-4 w-48 max-w-full animate-pulse rounded-md bg-slate-800/90" />
              <div className="h-3 w-64 max-w-full animate-pulse rounded-md bg-slate-800/60" />
            </div>
          </div>
          <div className="flex gap-2">
            <div className="h-8 w-28 animate-pulse rounded-xl bg-slate-800/70" />
            <div className="h-8 w-24 animate-pulse rounded-xl bg-slate-800/60" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ResumesPage() {
  const fileInputRef = useRef(null);
  const dragCounterRef = useRef(0);
  const [documents, setDocuments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [extractingIds, setExtractingIds] = useState(() => new Set());
  const [downloadingIds, setDownloadingIds] = useState(() => new Set());
  const [deletingIds, setDeletingIds] = useState(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [extractionStats, setExtractionStats] = useState({});

  const fetchResumes = useCallback(async ({ silent = false, refresh = false } = {}) => {
    if (refresh) {
      setIsRefreshing(true);
      setLoadError("");
    } else if (!silent) {
      setIsLoading(true);
      setLoadError("");
    }

    try {
      const data = await listResumes();
      setDocuments(Array.isArray(data?.documents) ? data.documents : []);
      if (!silent || refresh) {
        setLoadError("");
      }
    } catch (error) {
      const message = getSafeActionError(
        error,
        "Unable to load your resumes right now. Please try again."
      );
      if (!silent || refresh) {
        setLoadError(message);
      }
    } finally {
      if (refresh) {
        setIsRefreshing(false);
      } else if (!silent) {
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

  async function processSelectedFile(file) {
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
        message:
          "Resume uploaded successfully. Extract text to prepare it for analysis.",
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

  async function handleFileSelected(event) {
    const file = event.target.files?.[0];
    await processSelectedFile(file);
  }

  function handleDragEnter(event) {
    event.preventDefault();
    event.stopPropagation();
    if (isUploading) {
      return;
    }
    dragCounterRef.current += 1;
    setIsDragging(true);
  }

  function handleDragOver(event) {
    event.preventDefault();
    event.stopPropagation();
    if (isUploading) {
      return;
    }
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
  }

  function handleDragLeave(event) {
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  }

  async function handleDrop(event) {
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);

    if (isUploading) {
      return;
    }

    const droppedFiles = event.dataTransfer?.files;
    if (!droppedFiles || droppedFiles.length === 0) {
      return;
    }

    if (droppedFiles.length > 1) {
      setFeedback(null);
      setUploadError("Please upload only one PDF resume file at a time.");
      return;
    }

    await processSelectedFile(droppedFiles[0]);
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

  const readyCount = documents.filter((doc) => doc.status === "ready").length;
  const processingCount = documents.filter(
    (doc) => doc.status === "processing" || extractingIds.has(doc.id)
  ).length;
  const failedCount = documents.filter((doc) => doc.status === "failed").length;

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 lg:space-y-8">
      {/* Shared hidden file input */}
      <input
        ref={fileInputRef}
        id="resume-upload-input"
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleFileSelected}
        className="sr-only"
        aria-label="Choose a PDF resume file"
      />

      {/* Page hero header */}
      <section className="relative w-full min-w-0 overflow-hidden rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-[#0e1738] via-[#131e4a] to-[#24194d] p-5 shadow-2xl shadow-indigo-950/40 sm:p-8 lg:p-9">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-violet-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/4 h-64 w-64 rounded-full bg-blue-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/50 to-purple-400/50"
        />

        <div className="relative flex min-w-0 flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-300/25 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-100 shadow-sm shadow-black/15 backdrop-blur">
              <LockIcon className="h-3.5 w-3.5 shrink-0 text-sky-300" />
              <span>Private Resume Library</span>
            </div>

            <h2 className="mt-4 break-words text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-[2rem]">
              My{" "}
              <span className="bg-gradient-to-r from-sky-300 via-blue-300 to-violet-300 bg-clip-text text-transparent">
                Resumes
              </span>
            </h2>

            <p className="mt-2.5 text-sm leading-relaxed text-indigo-100/75 sm:text-[15px]">
              Upload private PDF resumes (up to 5 MB), extract structured text
              for AI analysis, and securely manage your saved versions.
            </p>

            {!isLoading && !loadError && (
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-2 rounded-full border border-blue-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-blue-100 backdrop-blur tabular-nums">
                  {documents.length} saved
                </span>
                <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-emerald-200 backdrop-blur tabular-nums">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      readyCount > 0 ? "bg-emerald-400" : "bg-slate-500"
                    }`}
                    aria-hidden="true"
                  />
                  {readyCount} ready
                </span>
                {processingCount > 0 && (
                  <span className="inline-flex items-center gap-2 rounded-full border border-blue-300/25 bg-blue-500/15 px-3 py-1 text-xs font-medium text-blue-200 backdrop-blur tabular-nums">
                    <span
                      className="h-2.5 w-2.5 animate-spin rounded-full border border-blue-300/40 border-t-blue-200"
                      aria-hidden="true"
                    />
                    {processingCount} processing
                  </span>
                )}
                {failedCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-300/25 bg-rose-500/15 px-3 py-1 text-xs font-medium text-rose-200 backdrop-blur tabular-nums">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400"
                      aria-hidden="true"
                    />
                    {failedCount} failed
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 xl:shrink-0 xl:flex-nowrap xl:justify-end">
            <button
              type="button"
              onClick={() => fetchResumes({ refresh: true })}
              disabled={isLoading || isRefreshing}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-indigo-300/25 bg-slate-950/40 px-4 py-2.5 text-xs font-semibold text-indigo-100 backdrop-blur transition-all duration-200 hover:border-indigo-300/45 hover:bg-slate-900/70 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshIcon
                className={`h-3.5 w-3.5 shrink-0 ${isRefreshing ? "animate-spin" : ""}`}
              />
              {isRefreshing ? "Refreshing..." : "Refresh"}
            </button>

            <button
              type="button"
              onClick={openFilePicker}
              disabled={isUploading}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-900/50 transition-all duration-200 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 hover:shadow-violet-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isUploading ? (
                <span
                  className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-white/30 border-t-white"
                  aria-hidden="true"
                />
              ) : (
                <UploadCloudIcon className="h-4 w-4 shrink-0" />
              )}
              {isUploading ? "Uploading..." : "Upload Resume"}
            </button>
          </div>
        </div>
      </section>

      {/* Drag-and-drop PDF upload zone */}
      <section
        aria-label="Upload PDF resume"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`group relative w-full min-w-0 overflow-hidden rounded-2xl border-2 border-dashed p-6 transition-all duration-200 sm:p-8 ${
          isDragging
            ? "border-blue-400 bg-gradient-to-br from-blue-600/20 via-indigo-600/15 to-violet-600/20 shadow-xl shadow-blue-950/50"
            : isUploading
              ? "border-indigo-400/40 bg-[#0f1733]/90"
              : "border-indigo-400/25 bg-gradient-to-br from-[#0f1836]/85 to-[#0b1228]/90 hover:border-indigo-400/45 hover:bg-[#111c3d]/90"
        }`}
      >
        <div className="flex flex-col items-center text-center">
          <div
            className={`flex h-14 w-14 items-center justify-center rounded-2xl border transition-all duration-200 ${
              isDragging
                ? "scale-105 border-blue-300/50 bg-blue-500/25 text-blue-200 shadow-lg shadow-blue-900/40"
                : "border-indigo-400/30 bg-gradient-to-br from-blue-500/20 to-violet-500/20 text-blue-300 group-hover:scale-105"
            }`}
          >
            {isUploading ? (
              <span
                className="h-6 w-6 animate-spin rounded-full border-2 border-blue-300/30 border-t-blue-200"
                aria-hidden="true"
              />
            ) : (
              <UploadCloudIcon className="h-7 w-7" />
            )}
          </div>

          <h3 className="mt-4 text-base font-semibold tracking-tight text-slate-50 sm:text-lg">
            {isUploading
              ? "Uploading your resume PDF..."
              : isDragging
                ? "Drop your PDF file to upload"
                : "Drag and drop your PDF resume here"}
          </h3>

          <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-slate-400 sm:text-sm">
            {isUploading
              ? "Validating file signature and saving privately to your account."
              : "Or choose a single PDF file from your device. After uploading, run text extraction to unlock AI resume analysis."}
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-indigo-200/80">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2.5 py-1">
              <FileTextIcon className="h-3 w-3 text-blue-300" />
              PDF only (.pdf)
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2.5 py-1">
              <HardDriveIcon className="h-3 w-3 text-violet-300" />
              Max 5 MB
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2.5 py-1">
              <LockIcon className="h-3 w-3 text-emerald-300" />
              Private &amp; account-scoped
            </span>
          </div>

          <button
            type="button"
            onClick={openFilePicker}
            disabled={isUploading}
            className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl border border-blue-400/35 bg-gradient-to-r from-blue-600/20 to-violet-600/20 px-5 py-2.5 text-xs font-semibold text-blue-100 shadow-md shadow-black/20 transition-all duration-200 hover:border-blue-400/60 hover:from-blue-600/35 hover:to-violet-600/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <UploadCloudIcon className="h-4 w-4 shrink-0" />
            {isUploading ? "Uploading PDF..." : "Browse PDF"}
          </button>

          {isUploading && (
            <div
              className="mt-5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-800/90"
              aria-hidden="true"
            >
              <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-blue-500 via-indigo-400 to-violet-500" />
            </div>
          )}
        </div>

        {uploadError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-left text-sm text-rose-200"
          >
            <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span className="min-w-0 break-words">{uploadError}</span>
          </div>
        )}
      </section>

      {/* Action feedback */}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3.5 text-sm shadow-md shadow-black/20 ${
            feedback.type === "error"
              ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
              : "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {feedback.type === "error" ? (
            <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          ) : (
            <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          )}
          <span className="min-w-0 flex-1 break-words">{feedback.message}</span>
        </div>
      )}

      {/* Resume list section */}
      <section className="w-full min-w-0 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold tracking-tight text-slate-50">
                Saved Resumes
              </h3>
              {!isLoading && !loadError && (
                <span className="inline-flex items-center rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-200 tabular-nums">
                  {documents.length}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Newest uploads appear first. Extract text on any uploaded resume
              to make it ready for analysis.
            </p>
          </div>
        </div>

        {isLoading ? (
          <ResumesSkeleton />
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-8 text-center shadow-lg shadow-black/20"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/15 text-rose-300">
              <AlertCircleIcon className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-medium text-rose-200">{loadError}</p>
            <button
              type="button"
              onClick={() => fetchResumes()}
              className="mt-4 inline-flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25"
            >
              <RefreshIcon className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : documents.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-indigo-400/20 bg-gradient-to-b from-[#0f1733]/80 to-[#0b1126]/80 px-6 py-14 text-center shadow-lg shadow-black/20">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-400/25 bg-gradient-to-br from-blue-500/15 to-violet-500/20 text-indigo-300">
              <FileTextIcon className="h-7 w-7" />
            </div>
            <p className="mt-4 text-base font-semibold text-slate-100">
              No resumes uploaded yet
            </p>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-400 sm:text-sm">
              Upload a PDF resume to extract its text and prepare it for
              AI-powered analysis.
            </p>
            <button
              type="button"
              onClick={openFilePicker}
              disabled={isUploading}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-950/50 transition hover:from-blue-500 hover:to-violet-500 disabled:opacity-60"
            >
              <UploadCloudIcon className="h-4 w-4" />
              Upload Your First Resume
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {documents.map((doc) => {
              const isExtracting =
                extractingIds.has(doc.id) || doc.status === "processing";
              const isDownloading = downloadingIds.has(doc.id);
              const isDeleting = deletingIds.has(doc.id);
              const isConfirmingDelete = confirmDeleteId === doc.id;
              const stats = extractionStats[doc.id];
              const displayStatus = isExtracting ? "processing" : doc.status;
              const statusStyle = STATUS_STYLES[displayStatus] || {
                iconWrap: "border-slate-700 bg-slate-800/70 text-slate-300",
                topBar: "from-transparent via-slate-600/50 to-transparent",
              };

              return (
                <article
                  key={doc.id}
                  className="group relative w-full min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#101936]/90 to-[#0c1228]/95 p-4 shadow-lg shadow-black/20 transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400/35 hover:shadow-xl hover:shadow-indigo-950/40 sm:p-5"
                >
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r opacity-60 transition-opacity duration-200 group-hover:opacity-100 ${statusStyle.topBar}`}
                  />

                  <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex min-w-0 flex-1 items-start gap-3.5">
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-transform duration-200 group-hover:scale-105 ${statusStyle.iconWrap}`}
                      >
                        <FileTextIcon className="h-5 w-5" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                          <h4 className="min-w-0 truncate text-sm font-semibold text-slate-50 sm:text-base">
                            {doc.originalFilename}
                          </h4>
                          <StatusBadge status={displayStatus} />
                        </div>

                        <dl className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-400">
                          <div className="inline-flex items-center gap-1.5">
                            <HardDriveIcon className="h-3.5 w-3.5 shrink-0 text-indigo-300/70" />
                            <dt className="sr-only">File size</dt>
                            <dd className="tabular-nums">
                              {formatFileSize(doc.sizeBytes)}
                            </dd>
                          </div>
                          <div className="inline-flex items-center gap-1.5">
                            <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-indigo-300/70" />
                            <dt className="sr-only">Uploaded date</dt>
                            <dd>Uploaded {formatDate(doc.createdAt)}</dd>
                          </div>
                          {doc.status === "ready" && stats && (
                            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-200 tabular-nums">
                              <dt className="sr-only">Extraction stats</dt>
                              <dd>
                                {[
                                  typeof stats.pageCount === "number"
                                    ? `${stats.pageCount} ${
                                        stats.pageCount === 1 ? "page" : "pages"
                                      }`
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
                          <div
                            role="alert"
                            className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                          >
                            <AlertCircleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-300" />
                            <span className="min-w-0 break-words">
                              {doc.errorMessage}
                            </span>
                          </div>
                        )}

                        {isExtracting && (
                          <div className="mt-3 space-y-1.5">
                            <p className="text-xs font-medium text-blue-300">
                              Extracting text from PDF. This can take up to 30
                              seconds...
                            </p>
                            <div
                              className="h-1 w-full max-w-sm overflow-hidden rounded-full bg-slate-800/90"
                              aria-hidden="true"
                            >
                              <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-blue-500 to-violet-500" />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
                      {(doc.status === "uploaded" || doc.status === "failed") && (
                        <button
                          type="button"
                          onClick={() => handleExtract(doc)}
                          disabled={isExtracting || isDeleting}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-950/40 transition-all duration-200 hover:from-blue-500 hover:to-violet-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isExtracting ? (
                            <span
                              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
                              aria-hidden="true"
                            />
                          ) : doc.status === "failed" ? (
                            <RefreshIcon className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <SparkleIcon className="h-3.5 w-3.5 shrink-0" />
                          )}
                          {isExtracting
                            ? "Extracting..."
                            : doc.status === "failed"
                              ? "Retry Extraction"
                              : "Extract Text"}
                        </button>
                      )}

                      {doc.status === "processing" &&
                        !extractingIds.has(doc.id) && (
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-blue-400/30 bg-blue-500/12 px-3.5 py-2 text-xs font-semibold text-blue-200">
                            <span
                              className="h-3 w-3 animate-spin rounded-full border border-blue-300/40 border-t-blue-200"
                              aria-hidden="true"
                            />
                            Extracting...
                          </span>
                        )}

                      <button
                        type="button"
                        onClick={() => handleDownload(doc)}
                        disabled={isDownloading || isDeleting}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-100 transition-all duration-200 hover:border-indigo-400/45 hover:bg-indigo-500/20 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isDownloading ? (
                          <span
                            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-indigo-200/30 border-t-indigo-100"
                            aria-hidden="true"
                          />
                        ) : (
                          <DownloadIcon className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {isDownloading ? "Downloading..." : "Download"}
                      </button>

                      {isConfirmingDelete ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDelete(doc)}
                            disabled={isDeleting}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-rose-950/40 transition hover:bg-rose-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/70 disabled:opacity-60"
                          >
                            {isDeleting ? (
                              <span
                                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
                                aria-hidden="true"
                              />
                            ) : (
                              <TrashIcon className="h-3.5 w-3.5 shrink-0" />
                            )}
                            {isDeleting ? "Deleting..." : "Confirm Delete"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={isDeleting}
                            className="whitespace-nowrap rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-700 hover:text-white disabled:opacity-60"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(doc.id)}
                          disabled={isExtracting || isDeleting}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 transition-all duration-200 hover:border-rose-400/50 hover:bg-rose-500/20 hover:text-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <TrashIcon className="h-3.5 w-3.5 shrink-0" />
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
      </section>
    </div>
  );
}
