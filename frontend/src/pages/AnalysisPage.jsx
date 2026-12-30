import { useCallback, useEffect, useRef, useState } from "react";
import { listResumes } from "../api/documents";
import { getProfile } from "../api/profile";
import {
  analyzeResume,
  getAnalysisDetails,
  getAnalysisHistory,
} from "../api/resumeAnalysis";

const MAX_TARGET_ROLE_LENGTH = 100;

const PRIORITY_STYLES = {
  high: {
    label: "High Priority",
    badge: "border-red-500/40 bg-red-500/15 text-red-200",
    dot: "bg-red-400",
    cardBorder: "border-l-red-500/60",
  },
  medium: {
    label: "Medium Priority",
    badge: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    dot: "bg-amber-400",
    cardBorder: "border-l-amber-500/60",
  },
  low: {
    label: "Low Priority",
    badge: "border-blue-500/30 bg-blue-500/10 text-blue-200",
    dot: "bg-blue-400",
    cardBorder: "border-l-blue-500/50",
  },
};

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

function getScoreStyle(score) {
  if (typeof score !== "number" || !Number.isFinite(score)) {
    return "border-slate-700 bg-slate-800 text-slate-300";
  }
  if (score >= 75) {
    return "border-emerald-500/40 bg-emerald-500/10 text-emerald-300";
  }
  if (score >= 50) {
    return "border-amber-500/40 bg-amber-500/10 text-amber-300";
  }
  return "border-red-500/40 bg-red-500/10 text-red-300";
}

function getSafeAnalysisError(error) {
  const code = error?.code;
  const status = error?.status;

  if (status === 401) {
    return "Your session has expired. Please sign in again.";
  }
  if (code === "document_not_ready" || status === 409) {
    return "This resume is not ready for analysis yet. Extract text from it on the My Resumes page first.";
  }
  if (code === "document_not_found") {
    return "The selected resume could not be found. It may have been deleted.";
  }
  if (code === "too_many_requests") {
    return "Too many resume analysis requests. Please wait and try again in 15 minutes.";
  }
  if (code === "ai_rate_limited" || status === 429) {
    return "The AI service rate limit has been reached. Please try again shortly.";
  }
  if (code === "ai_service_timeout" || status === 504) {
    return "The AI resume analysis request timed out. Please try again.";
  }
  if (code === "ai_service_unavailable" || status === 502) {
    if (code === "ai_invalid_response") {
      return "The AI service returned an invalid analysis response. Please try again.";
    }
    if (code === "llm_auth_error") {
      return "AI service authentication failed. Please contact the administrator.";
    }
    return "The AI analysis service is currently unavailable. Please try again later.";
  }
  if (code === "llm_not_configured" || status === 503) {
    return "The AI analysis service is not properly configured right now.";
  }
  if (status >= 500) {
    return "Unable to analyze this resume right now. Please try again.";
  }
  return error?.message || "Unable to complete resume analysis.";
}

function getSafeLoadError(error, fallback) {
  if (error?.status >= 500) {
    return fallback;
  }
  return error?.message || fallback;
}

function ScoreBadge({ score, size = "sm" }) {
  const displayScore =
    typeof score === "number" && Number.isFinite(score) ? score : "—";
  const classes =
    size === "lg"
      ? "px-4 py-2 text-2xl font-semibold"
      : "px-2.5 py-0.5 text-xs font-semibold";

  return (
    <span
      className={`inline-flex items-baseline gap-1 rounded-full border ${getScoreStyle(
        score
      )} ${classes}`}
    >
      <span>{displayScore}</span>
      <span className="text-[0.7em] font-normal opacity-80">/ 100</span>
    </span>
  );
}

function AnalysisResultCard({ analysis }) {
  const strengths = Array.isArray(analysis.strengths) ? analysis.strengths : [];
  const weaknesses = Array.isArray(analysis.weaknesses)
    ? analysis.weaknesses
    : [];
  const suggestions = Array.isArray(analysis.suggestions)
    ? analysis.suggestions
    : [];
  const extracted = analysis.extractedProfile || {};
  const skills = Array.isArray(extracted.skills) ? extracted.skills : [];
  const education = Array.isArray(extracted.education)
    ? extracted.education
    : [];
  const projects = Array.isArray(extracted.projects) ? extracted.projects : [];
  const experienceYears = extracted.experienceYears;

  return (
    <section className="space-y-4">
      {/* Header / Score */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-blue-400">
              Analysis Result
            </p>
            <h3 className="mt-1 truncate text-xl font-semibold text-slate-50">
              {analysis.document?.originalFilename || "Resume"}
            </h3>
            <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-400">
              <div>
                <dt className="inline font-medium text-slate-300">
                  Target role:{" "}
                </dt>
                <dd className="inline">
                  {analysis.targetRole || "Not specified"}
                </dd>
              </div>
              <div>
                <dt className="inline font-medium text-slate-300">
                  Analyzed:{" "}
                </dt>
                <dd className="inline">{formatDate(analysis.createdAt)}</dd>
              </div>
              {analysis.modelName && (
                <div>
                  <dt className="inline font-medium text-slate-300">
                    Model:{" "}
                  </dt>
                  <dd className="inline">{analysis.modelName}</dd>
                </div>
              )}
            </dl>
          </div>
          <div className="shrink-0">
            <ScoreBadge score={analysis.overallScore} size="lg" />
          </div>
        </div>

        {analysis.summary && (
          <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Summary
            </h4>
            <p className="mt-2 text-sm leading-relaxed text-slate-200">
              {analysis.summary}
            </p>
          </div>
        )}
      </div>

      {/* Strengths & Weaknesses */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h4 className="text-sm font-semibold text-emerald-300">Strengths</h4>
          {strengths.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">
              No strengths were returned for this analysis.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm text-slate-200">
              {strengths.map((item, index) => (
                <li
                  key={`strength-${index}`}
                  className="flex gap-2.5 rounded-lg border border-emerald-500/15 bg-emerald-500/5 px-3 py-2"
                >
                  <span className="mt-0.5 text-emerald-400" aria-hidden="true">
                    +
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h4 className="text-sm font-semibold text-amber-300">Weaknesses</h4>
          {weaknesses.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">
              No weaknesses were returned for this analysis.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm text-slate-200">
              {weaknesses.map((item, index) => (
                <li
                  key={`weakness-${index}`}
                  className="flex gap-2.5 rounded-lg border border-amber-500/15 bg-amber-500/5 px-3 py-2"
                >
                  <span className="mt-0.5 text-amber-400" aria-hidden="true">
                    !
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Suggestions */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-100">
            Improvement Suggestions
          </h4>
          {suggestions.length > 0 && (
            <span className="text-xs text-slate-400">
              {suggestions.length}{" "}
              {suggestions.length === 1 ? "recommendation" : "recommendations"}
            </span>
          )}
        </div>
        {suggestions.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            No improvement suggestions were returned for this analysis.
          </p>
        ) : (
          <ul className="mt-4 space-y-3.5">
            {suggestions.map((suggestion, index) => {
              const priority =
                PRIORITY_STYLES[suggestion.priority] || PRIORITY_STYLES.low;
              return (
                <li
                  key={`suggestion-${index}`}
                  className={`rounded-xl border border-slate-800 border-l-4 ${priority.cardBorder} bg-slate-950/60 p-5`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-slate-100">
                      {suggestion.area}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold tracking-wide ${priority.badge}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${priority.dot}`}
                        aria-hidden="true"
                      />
                      {priority.label}
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-slate-300">
                    {suggestion.action}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Extracted Profile */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h4 className="text-sm font-semibold text-slate-100">
          Extracted Profile from Resume
        </h4>
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <div>
            <h5 className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Skills
            </h5>
            {skills.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">None detected</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {skills.map((skill, index) => (
                  <span
                    key={`skill-${index}`}
                    className="rounded-md border border-blue-500/25 bg-blue-500/10 px-2.5 py-1 text-xs text-blue-200"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <h5 className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Experience
            </h5>
            <p className="mt-2 text-sm text-slate-200">
              {typeof experienceYears === "number" &&
              Number.isFinite(experienceYears)
                ? `${experienceYears} ${experienceYears === 1 ? "year" : "years"}`
                : "Not specified"}
            </p>
          </div>

          <div>
            <h5 className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Education
            </h5>
            {education.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">None detected</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-sm text-slate-200">
                {education.map((item, index) => (
                  <li key={`education-${index}`}>{item}</li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h5 className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Projects
            </h5>
            {projects.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">None detected</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-sm text-slate-200">
                {projects.map((item, index) => (
                  <li key={`project-${index}`}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export default function AnalysisPage() {
  const [eligibleResumes, setEligibleResumes] = useState([]);
  const [ineligibleCount, setIneligibleCount] = useState(0);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [savedProfileRole, setSavedProfileRole] = useState("");
  const [targetRoleInput, setTargetRoleInput] = useState("");
  const [roleError, setRoleError] = useState("");
  const [profileLoadNotice, setProfileLoadNotice] = useState("");

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisFeedback, setAnalysisFeedback] = useState(null);
  const [selectedAnalysis, setSelectedAnalysis] = useState(null);

  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [loadingDetailId, setLoadingDetailId] = useState(null);
  const [detailError, setDetailError] = useState("");

  const detailRequestSeq = useRef(0);

  const loadInitialData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    setProfileLoadNotice("");
    setHistoryError("");

    const [resumesResult, profileResult, historyResult] =
      await Promise.allSettled([
        listResumes(),
        getProfile(),
        getAnalysisHistory(),
      ]);

    if (resumesResult.status === "fulfilled") {
      const allDocs = Array.isArray(resumesResult.value?.documents)
        ? resumesResult.value.documents
        : [];
      const readyDocs = allDocs.filter((doc) => doc.status === "ready");
      setEligibleResumes(readyDocs);
      setIneligibleCount(allDocs.length - readyDocs.length);
      setSelectedDocumentId((prev) => {
        if (prev && readyDocs.some((doc) => doc.id === prev)) {
          return prev;
        }
        return readyDocs[0]?.id || "";
      });
    } else {
      setLoadError(
        getSafeLoadError(
          resumesResult.reason,
          "Unable to load your resumes right now. Please try again."
        )
      );
    }

    if (profileResult.status === "fulfilled") {
      const role = profileResult.value?.profile?.targetRole || "";
      setSavedProfileRole(role);
      setTargetRoleInput(role);
    } else {
      setProfileLoadNotice(
        "Could not load your saved profile target role. You can still enter one manually below."
      );
    }

    if (historyResult.status === "fulfilled") {
      const rows = Array.isArray(historyResult.value?.analyses)
        ? historyResult.value.analyses
        : [];
      setHistory(rows);
    } else {
      setHistoryError(
        getSafeLoadError(
          historyResult.reason,
          "Unable to load analysis history right now."
        )
      );
    }

    setIsLoading(false);
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryError("");
    try {
      const data = await getAnalysisHistory();
      setHistory(Array.isArray(data?.analyses) ? data.analyses : []);
    } catch (error) {
      setHistoryError(
        getSafeLoadError(error, "Unable to refresh analysis history right now.")
      );
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  function handleTargetRoleChange(event) {
    setTargetRoleInput(event.target.value);
    if (roleError) {
      setRoleError("");
    }
  }

  function handleResetToSavedRole() {
    setTargetRoleInput(savedProfileRole);
    setRoleError("");
  }

  async function handleAnalyze(event) {
    event.preventDefault();
    if (isAnalyzing || !selectedDocumentId) {
      return;
    }

    setAnalysisFeedback(null);
    setDetailError("");
    setRoleError("");

    const trimmedRole = targetRoleInput.trim();
    if (trimmedRole.length > MAX_TARGET_ROLE_LENGTH) {
      setRoleError(
        `Target role must not exceed ${MAX_TARGET_ROLE_LENGTH} characters.`
      );
      return;
    }

    // Preserve backend semantics:
    // - Same as saved profile role: omit targetRole so backend uses profile fallback.
    // - Blank input: send explicit null to analyze without a target role.
    // - Different non-empty value: override for this analysis only.
    let payload = {};
    if (!trimmedRole) {
      payload = { targetRole: null };
    } else if (trimmedRole !== savedProfileRole.trim()) {
      payload = { targetRole: trimmedRole };
    }

    setIsAnalyzing(true);
    try {
      const data = await analyzeResume(selectedDocumentId, payload);
      if (data?.analysis) {
        setSelectedAnalysis(data.analysis);
      }
      setAnalysisFeedback({
        type: "success",
        message: "Resume analyzed successfully.",
      });
      await refreshHistory();
    } catch (error) {
      setAnalysisFeedback({
        type: "error",
        message: getSafeAnalysisError(error),
      });
    } finally {
      setIsAnalyzing(false);
    }
  }

  async function handleOpenHistoryItem(item) {
    if (!item?.id) {
      return;
    }

    const requestId = detailRequestSeq.current + 1;
    detailRequestSeq.current = requestId;
    setLoadingDetailId(item.id);
    setDetailError("");

    try {
      const data = await getAnalysisDetails(item.id);
      if (detailRequestSeq.current !== requestId) {
        return;
      }
      if (data?.analysis) {
        setSelectedAnalysis(data.analysis);
      }
    } catch (error) {
      if (detailRequestSeq.current !== requestId) {
        return;
      }
      setDetailError(
        getSafeLoadError(
          error,
          "Unable to load the selected analysis details right now."
        )
      );
    } finally {
      if (detailRequestSeq.current === requestId) {
        setLoadingDetailId(null);
      }
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto flex max-w-5xl items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50 py-16">
        <div className="flex flex-col items-center gap-3">
          <span
            className="h-7 w-7 animate-spin rounded-full border-2 border-slate-700 border-t-blue-500"
            aria-hidden="true"
          />
          <p className="text-sm text-slate-400">
            Loading resumes and analysis history...
          </p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-5xl">
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center"
        >
          <p className="text-sm text-red-200">{loadError}</p>
          <button
            type="button"
            onClick={loadInitialData}
            className="mt-4 rounded-lg border border-red-400/40 bg-red-500/15 px-4 py-2 text-sm font-medium text-red-100 transition hover:bg-red-500/25"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h2 className="text-2xl font-semibold text-slate-50">
          Resume Analysis
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Select an extracted resume to run an objective AI evaluation and
          revisit your saved analysis history.
        </p>
      </section>

      {/* Run analysis form */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <h3 className="text-base font-semibold text-slate-100">
          Run New Analysis
        </h3>

        {profileLoadNotice && (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            {profileLoadNotice}
          </p>
        )}

        {eligibleResumes.length === 0 ? (
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 px-5 py-8 text-center">
            <p className="text-sm font-medium text-slate-200">
              No extracted resumes available for analysis
            </p>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-400">
              Only resumes with status Ready can be analyzed. Upload a PDF and
              run text extraction on the My Resumes page first.
              {ineligibleCount > 0
                ? ` (${ineligibleCount} uploaded ${
                    ineligibleCount === 1 ? "resume is" : "resumes are"
                  } not ready yet.)`
                : ""}
            </p>
          </div>
        ) : (
          <form onSubmit={handleAnalyze} className="mt-4 space-y-4" noValidate>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor="analysis-resume-select"
                  className="block text-sm font-medium text-slate-300"
                >
                  Resume (Ready only)
                </label>
                <select
                  id="analysis-resume-select"
                  value={selectedDocumentId}
                  onChange={(e) => setSelectedDocumentId(e.target.value)}
                  disabled={isAnalyzing}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60"
                >
                  {eligibleResumes.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.originalFilename} — Ready
                    </option>
                  ))}
                </select>
                {ineligibleCount > 0 && (
                  <p className="mt-1.5 text-xs text-slate-400">
                    {ineligibleCount} other{" "}
                    {ineligibleCount === 1 ? "resume is" : "resumes are"} hidden
                    until text extraction reaches Ready status.
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="analysis-target-role"
                    className="block text-sm font-medium text-slate-300"
                  >
                    Target Role (optional override)
                  </label>
                  {savedProfileRole && targetRoleInput !== savedProfileRole && (
                    <button
                      type="button"
                      onClick={handleResetToSavedRole}
                      disabled={isAnalyzing}
                      className="text-xs font-medium text-blue-400 hover:text-blue-300 disabled:opacity-50"
                    >
                      Use saved role
                    </button>
                  )}
                </div>
                <input
                  id="analysis-target-role"
                  type="text"
                  value={targetRoleInput}
                  onChange={handleTargetRoleChange}
                  disabled={isAnalyzing}
                  placeholder="e.g., Software Engineer (leave blank for general review)"
                  aria-invalid={Boolean(roleError)}
                  className={`mt-1.5 w-full rounded-lg border bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 disabled:opacity-60 ${
                    roleError
                      ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/25"
                      : "border-slate-700 focus:border-blue-500 focus:ring-blue-500/30"
                  }`}
                />
                {roleError ? (
                  <p role="alert" className="mt-1.5 text-xs text-red-300">
                    {roleError}
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-slate-400">
                    Default from profile:{" "}
                    <span className="text-slate-300">
                      {savedProfileRole || "Not set"}
                    </span>
                    . Overriding here applies only to this analysis and does not
                    modify your saved profile.
                  </p>
                )}
              </div>
            </div>

            {analysisFeedback && (
              <div
                role={analysisFeedback.type === "error" ? "alert" : "status"}
                className={`rounded-lg border px-4 py-3 text-sm ${
                  analysisFeedback.type === "error"
                    ? "border-red-500/30 bg-red-500/10 text-red-200"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                }`}
              >
                {analysisFeedback.message}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-400">
                {isAnalyzing
                  ? "Analyzing resume with AI. This may take several seconds..."
                  : "Each run saves a new record to your analysis history."}
              </p>
              <button
                type="submit"
                disabled={isAnalyzing || !selectedDocumentId}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isAnalyzing && (
                  <span
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                    aria-hidden="true"
                  />
                )}
                {isAnalyzing ? "Analyzing..." : "Analyze Resume"}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Selected analysis details */}
      {detailError && (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
        >
          {detailError}
        </div>
      )}

      {selectedAnalysis && <AnalysisResultCard analysis={selectedAnalysis} />}

      {/* Analysis history */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Analysis History
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Newest analyses appear first. Select any record to view full
              details.
            </p>
          </div>
          <button
            type="button"
            onClick={refreshHistory}
            className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white"
          >
            Refresh
          </button>
        </div>

        {historyError ? (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          >
            {historyError}
          </div>
        ) : history.length === 0 ? (
          <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 px-4 py-8 text-center text-sm text-slate-400">
            No resume analyses saved yet. Run your first analysis above to see
            results here.
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {history.map((item) => {
              const isSelected = selectedAnalysis?.id === item.id;
              const isOpening = loadingDetailId === item.id;

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleOpenHistoryItem(item)}
                    disabled={isOpening}
                    className={`flex w-full flex-col gap-2 rounded-xl border p-4 text-left transition sm:flex-row sm:items-center sm:justify-between ${
                      isSelected
                        ? "border-blue-500/50 bg-blue-500/10"
                        : "border-slate-800 bg-slate-950/60 hover:border-slate-700 hover:bg-slate-900"
                    } disabled:opacity-70`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-100">
                        {item.document?.originalFilename || "Resume"}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {item.targetRole || "No target role"} ·{" "}
                        {formatDate(item.createdAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      {isOpening && (
                        <span className="text-xs text-blue-300">
                          Loading...
                        </span>
                      )}
                      <ScoreBadge score={item.overallScore} size="sm" />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
