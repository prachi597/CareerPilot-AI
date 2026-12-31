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
    badge: "border-rose-400/40 bg-rose-500/15 text-rose-200",
    dot: "bg-rose-400",
    cardBorder: "border-l-rose-500/70",
  },
  medium: {
    label: "Medium Priority",
    badge: "border-amber-400/40 bg-amber-500/15 text-amber-200",
    dot: "bg-amber-400",
    cardBorder: "border-l-amber-400/70",
  },
  low: {
    label: "Low Priority",
    badge: "border-blue-400/35 bg-blue-500/12 text-blue-200",
    dot: "bg-blue-400",
    cardBorder: "border-l-blue-400/60",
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

function getScoreTheme(score) {
  if (typeof score !== "number" || !Number.isFinite(score)) {
    return {
      badge: "border-slate-700/80 bg-slate-800/70 text-slate-300",
      text: "text-slate-300",
      stroke: "#64748b",
      glow: "shadow-slate-900/40",
      bar: "from-slate-500 to-slate-400",
      iconWrap: "border-slate-700/70 bg-slate-800/70 text-slate-400",
    };
  }
  if (score >= 75) {
    return {
      badge: "border-emerald-400/40 bg-emerald-500/12 text-emerald-200",
      text: "text-emerald-300",
      stroke: "#34d399",
      glow: "shadow-emerald-950/50",
      bar: "from-emerald-500 to-teal-400",
      iconWrap: "border-emerald-400/25 bg-emerald-500/10 text-emerald-300",
    };
  }
  if (score >= 50) {
    return {
      badge: "border-amber-400/40 bg-amber-500/12 text-amber-200",
      text: "text-amber-300",
      stroke: "#fbbf24",
      glow: "shadow-amber-950/50",
      bar: "from-amber-500 to-yellow-400",
      iconWrap: "border-amber-400/25 bg-amber-500/10 text-amber-300",
    };
  }
  return {
    badge: "border-rose-400/40 bg-rose-500/12 text-rose-200",
    text: "text-rose-300",
    stroke: "#fb7185",
    glow: "shadow-rose-950/50",
    bar: "from-rose-500 to-orange-400",
    iconWrap: "border-rose-400/25 bg-rose-500/10 text-rose-300",
  };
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

/* Icons */
function SparkleIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.5l-1.9-5.4L5 10.2l5.1-1.9L12 3z" strokeLinejoin="round" />
      <path d="M19 16l.7 2 .3.3 2 .7-2 .7-.3.3-.7 2-.7-2-.3-.3-2-.7 2-.7.3-.3.7-2z" strokeLinejoin="round" />
    </svg>
  );
}

function DocumentIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M7 3h7l5 5v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
    </svg>
  );
}

function CheckCircleIcon({ className = "h-4 w-4" }) {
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

function LightbulbIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.7 10.7c.7.6 1.2 1.4 1.3 2.3h4.8c.1-.9.6-1.7 1.3-2.3A6 6 0 0 0 12 3z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function UserIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="8" r="3.8" />
      <path d="M5 19.5c1.6-3.2 4.2-4.7 7-4.7s5.4 1.5 7 4.7" strokeLinecap="round" />
    </svg>
  );
}

function ClockIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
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

function ArrowRightIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TargetIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function CpuIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="7" y="7" width="10" height="10" rx="2" />
      <path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" strokeLinecap="round" />
    </svg>
  );
}

function ScoreBadge({ score, size = "sm" }) {
  const validScore =
    typeof score === "number" && Number.isFinite(score) ? score : null;
  const theme = getScoreTheme(validScore);
  const classes =
    size === "lg"
      ? "px-4 py-2 text-2xl font-bold"
      : "px-3 py-1 text-xs font-semibold";

  return (
    <span
      className={`inline-flex shrink-0 items-baseline gap-1 rounded-full border tabular-nums ${theme.badge} ${classes}`}
    >
      <span>{validScore !== null ? validScore : "—"}</span>
      <span className="text-[0.7em] font-normal opacity-75">/ 100</span>
    </span>
  );
}

function ScoreRing({ score }) {
  const validScore =
    typeof score === "number" && Number.isFinite(score) ? score : null;
  const clamped =
    validScore !== null ? Math.max(0, Math.min(100, validScore)) : 0;
  const theme = getScoreTheme(validScore);

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className={`relative flex h-28 w-28 shrink-0 flex-col items-center justify-center rounded-2xl border border-indigo-400/20 bg-[#080f24]/90 shadow-lg ${theme.glow}`}
      role="img"
      aria-label={
        validScore !== null
          ? `Overall score ${validScore} out of 100`
          : "Overall score unavailable"
      }
    >
      <svg
        className="h-24 w-24 -rotate-90"
        viewBox="0 0 104 104"
        aria-hidden="true"
      >
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke="rgba(148, 163, 184, 0.16)"
          strokeWidth="8"
        />
        <circle
          cx="52"
          cy="52"
          r={radius}
          fill="none"
          stroke={theme.stroke}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`text-2xl font-bold tracking-tight tabular-nums ${theme.text}`}>
          {validScore !== null ? validScore : "—"}
        </span>
        <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
          / 100
        </span>
      </div>
    </div>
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
    <section className="w-full min-w-0 space-y-5" aria-label="Selected analysis result">
      {/* Header / Score / Summary */}
      <div className="relative w-full min-w-0 overflow-hidden rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-[#0e1738] via-[#121c46] to-[#1e1744] p-5 shadow-2xl shadow-indigo-950/40 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-violet-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/50 to-violet-400/50"
        />

        <div className="relative flex min-w-0 flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/25 bg-blue-500/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <SparkleIcon className="h-3.5 w-3.5 text-violet-300" />
              <span>Analysis Result</span>
            </div>

            <h3 className="mt-3 break-words text-xl font-bold tracking-tight text-white sm:text-2xl">
              {analysis.document?.originalFilename || "Resume"}
            </h3>

            <dl className="mt-3 flex flex-wrap items-center gap-2.5 text-xs">
              <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-indigo-300/20 bg-slate-950/40 px-3 py-1 text-indigo-100">
                <TargetIcon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                <dt className="sr-only">Target role</dt>
                <dd className="truncate">
                  {analysis.targetRole || "Target role: Not specified"}
                </dd>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300/20 bg-slate-950/40 px-3 py-1 text-slate-300">
                <ClockIcon className="h-3.5 w-3.5 shrink-0 text-blue-300" />
                <dt className="sr-only">Analyzed</dt>
                <dd>{formatDate(analysis.createdAt)}</dd>
              </div>
              {analysis.modelName && (
                <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-indigo-300/20 bg-slate-950/40 px-3 py-1 text-slate-300">
                  <CpuIcon className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                  <dt className="sr-only">Model</dt>
                  <dd className="truncate">{analysis.modelName}</dd>
                </div>
              )}
            </dl>
          </div>

          <div className="flex flex-col items-start gap-1.5 sm:items-center">
            <ScoreRing score={analysis.overallScore} />
            <span className="text-[11px] font-medium uppercase tracking-wider text-indigo-200/70">
              Overall Score
            </span>
          </div>
        </div>

        {analysis.summary && (
          <div className="relative mt-6 rounded-2xl border border-indigo-400/15 bg-[#080e22]/75 p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-indigo-200/80">
              Executive Summary
            </h4>
            <p className="mt-2 break-words text-sm leading-relaxed text-slate-200">
              {analysis.summary}
            </p>
          </div>
        )}
      </div>

      {/* Strengths & Weaknesses */}
      <div className="grid w-full min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        <div className="relative min-w-0 overflow-hidden rounded-2xl border border-emerald-400/15 bg-gradient-to-b from-[#0f1d2e]/90 to-[#0b1325]/95 p-5 shadow-lg shadow-black/25 sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/60 to-transparent"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-500/12 text-emerald-300">
                <CheckCircleIcon className="h-4 w-4" />
              </div>
              <h4 className="text-sm font-semibold text-emerald-200">
                Strengths
              </h4>
            </div>
            <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200 tabular-nums">
              {strengths.length}
            </span>
          </div>

          {strengths.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">
              No strengths were returned for this analysis.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5 text-sm text-slate-200">
              {strengths.map((item, index) => (
                <li
                  key={`strength-${index}`}
                  className="flex min-w-0 items-start gap-2.5 rounded-xl border border-emerald-400/15 bg-emerald-500/8 px-3.5 py-2.5 leading-relaxed"
                >
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="min-w-0 break-words">{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="relative min-w-0 overflow-hidden rounded-2xl border border-amber-400/15 bg-gradient-to-b from-[#1d192b]/90 to-[#0d1324]/95 p-5 shadow-lg shadow-black/25 sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/60 to-transparent"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/12 text-amber-300">
                <AlertCircleIcon className="h-4 w-4" />
              </div>
              <h4 className="text-sm font-semibold text-amber-200">
                Weaknesses
              </h4>
            </div>
            <span className="rounded-full border border-amber-400/20 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-200 tabular-nums">
              {weaknesses.length}
            </span>
          </div>

          {weaknesses.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">
              No weaknesses were returned for this analysis.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5 text-sm text-slate-200">
              {weaknesses.map((item, index) => (
                <li
                  key={`weakness-${index}`}
                  className="flex min-w-0 items-start gap-2.5 rounded-xl border border-amber-400/15 bg-amber-500/8 px-3.5 py-2.5 leading-relaxed"
                >
                  <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <span className="min-w-0 break-words">{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Improvement Suggestions */}
      <div className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#101936]/90 to-[#0c1228]/95 p-5 shadow-lg shadow-black/25 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/60 to-transparent"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-400/30 bg-violet-500/15 text-violet-300">
              <LightbulbIcon className="h-4 w-4" />
            </div>
            <h4 className="text-sm font-semibold text-slate-100">
              Improvement Suggestions
            </h4>
          </div>
          {suggestions.length > 0 && (
            <span className="rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-200 tabular-nums">
              {suggestions.length}{" "}
              {suggestions.length === 1 ? "recommendation" : "recommendations"}
            </span>
          )}
        </div>

        {suggestions.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">
            No improvement suggestions were returned for this analysis.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {suggestions.map((suggestion, index) => {
              const priority =
                PRIORITY_STYLES[suggestion.priority] || PRIORITY_STYLES.low;
              return (
                <li
                  key={`suggestion-${index}`}
                  className={`min-w-0 rounded-xl border border-indigo-400/12 border-l-4 ${priority.cardBorder} bg-[#080e22]/80 p-4 transition-colors duration-200 hover:border-indigo-400/30 sm:p-5`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <span className="min-w-0 break-words text-sm font-semibold text-slate-50">
                      {suggestion.area}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide ${priority.badge}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${priority.dot}`}
                        aria-hidden="true"
                      />
                      {priority.label}
                    </span>
                  </div>
                  <p className="mt-2.5 break-words text-sm leading-relaxed text-slate-300">
                    {suggestion.action}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Extracted Profile */}
      <div className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#101936]/90 to-[#0c1228]/95 p-5 shadow-lg shadow-black/25 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/60 to-transparent"
        />
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-blue-400/30 bg-blue-500/15 text-blue-300">
            <UserIcon className="h-4 w-4" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">
              Extracted Profile from Resume
            </h4>
            <p className="text-xs text-slate-400">
              Structured facts detected directly from your uploaded document.
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-indigo-400/15 bg-[#080e22]/75 p-4">
            <div className="flex items-center justify-between gap-2">
              <h5 className="text-xs font-semibold uppercase tracking-wider text-indigo-200/75">
                Skills
              </h5>
              {skills.length > 0 && (
                <span className="rounded-full border border-blue-400/20 bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-200 tabular-nums">
                  {skills.length}
                </span>
              )}
            </div>
            {skills.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">None detected</p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {skills.map((skill, index) => (
                  <span
                    key={`skill-${index}`}
                    className="max-w-full break-words rounded-lg border border-blue-400/25 bg-blue-500/12 px-2.5 py-1 text-xs font-medium text-blue-100"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-indigo-400/15 bg-[#080e22]/75 p-4">
            <h5 className="text-xs font-semibold uppercase tracking-wider text-indigo-200/75">
              Experience
            </h5>
            <p className="mt-3 text-lg font-semibold text-slate-100 tabular-nums">
              {typeof experienceYears === "number" &&
              Number.isFinite(experienceYears)
                ? `${experienceYears} ${experienceYears === 1 ? "year" : "years"}`
                : "Not specified"}
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-indigo-400/15 bg-[#080e22]/75 p-4">
            <h5 className="text-xs font-semibold uppercase tracking-wider text-indigo-200/75">
              Education
            </h5>
            {education.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">None detected</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm text-slate-200">
                {education.map((item, index) => (
                  <li
                    key={`education-${index}`}
                    className="flex min-w-0 items-start gap-2"
                  >
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 break-words">{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-indigo-400/15 bg-[#080e22]/75 p-4">
            <h5 className="text-xs font-semibold uppercase tracking-wider text-indigo-200/75">
              Projects
            </h5>
            {projects.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">None detected</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm text-slate-200">
                {projects.map((item, index) => (
                  <li
                    key={`project-${index}`}
                    className="flex min-w-0 items-start gap-2"
                  >
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-400"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 break-words">{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function AnalysisSkeleton() {
  return (
    <div
      className="mx-auto w-full min-w-0 max-w-6xl space-y-6 lg:space-y-8"
      aria-busy="true"
      aria-label="Loading resumes and analysis history"
    >
      <div className="h-40 animate-pulse rounded-3xl border border-indigo-400/15 bg-gradient-to-br from-[#10193a]/80 to-[#1e1645]/70" />
      <div className="h-56 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80" />
      <div className="h-64 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80" />
    </div>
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
    return <AnalysisSkeleton />;
  }

  if (loadError) {
    return (
      <div className="mx-auto w-full min-w-0 max-w-6xl">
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
            onClick={loadInitialData}
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25"
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const latestScore =
    history.length > 0 &&
    typeof history[0]?.overallScore === "number" &&
    Number.isFinite(history[0].overallScore)
      ? history[0].overallScore
      : null;

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 lg:space-y-8">
      {/* Hero header */}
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

        <div className="relative max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-300/25 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-100 backdrop-blur">
            <SparkleIcon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
            <span>AI Resume Intelligence</span>
          </div>

          <h2 className="mt-4 break-words text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-[2rem]">
            Resume{" "}
            <span className="bg-gradient-to-r from-sky-300 via-blue-300 to-violet-300 bg-clip-text text-transparent">
              Analysis
            </span>
          </h2>

          <p className="mt-2.5 text-sm leading-relaxed text-indigo-100/75 sm:text-[15px]">
            Select an extracted resume to run an objective AI evaluation, get
            prioritized improvement suggestions, and revisit your saved analysis
            history.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-emerald-200 backdrop-blur tabular-nums">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  eligibleResumes.length > 0 ? "bg-emerald-400" : "bg-slate-500"
                }`}
                aria-hidden="true"
              />
              {eligibleResumes.length} ready to analyze
            </span>
            {!historyError && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-violet-100 backdrop-blur tabular-nums">
                {history.length} saved{" "}
                {history.length === 1 ? "analysis" : "analyses"}
              </span>
            )}
            {!historyError && latestScore !== null && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-blue-100 backdrop-blur tabular-nums">
                Latest score: {latestScore}/100
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Run new analysis card */}
      <section className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#101936]/90 to-[#0c1228]/95 shadow-xl shadow-black/25">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/60 to-violet-400/60"
        />

        <div className="flex flex-wrap items-center gap-3 border-b border-indigo-400/10 px-5 py-4 sm:px-6">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-400/30 bg-gradient-to-br from-blue-500/20 to-violet-500/20 text-violet-300">
            <SparkleIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-semibold tracking-tight text-slate-50">
              Run New Analysis
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Choose a Ready resume and optionally tailor the target role.
            </p>
          </div>
        </div>

        <div className="p-5 sm:p-6">
          {profileLoadNotice && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span className="min-w-0 break-words">{profileLoadNotice}</span>
            </div>
          )}

          {eligibleResumes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-indigo-400/20 bg-[#080e22]/70 px-6 py-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-indigo-400/25 bg-indigo-500/15 text-indigo-300">
                <DocumentIcon className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-100">
                No extracted resumes available for analysis
              </p>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-400 sm:text-[13px]">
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
            <form onSubmit={handleAnalyze} className="space-y-5" noValidate>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="analysis-resume-select"
                    className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                  >
                    Resume (Ready only)
                  </label>
                  <select
                    id="analysis-resume-select"
                    value={selectedDocumentId}
                    onChange={(e) => setSelectedDocumentId(e.target.value)}
                    disabled={isAnalyzing}
                    className="mt-2 w-full rounded-xl border border-indigo-400/20 bg-[#080e20]/90 px-3.5 py-2.5 text-sm text-slate-100 shadow-inner shadow-black/20 transition-all duration-200 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#0a1228] focus:outline-none focus:ring-2 focus:ring-blue-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {eligibleResumes.map((doc) => (
                      <option key={doc.id} value={doc.id} className="bg-slate-950">
                        {doc.originalFilename} — Ready
                      </option>
                    ))}
                  </select>
                  {ineligibleCount > 0 && (
                    <p className="mt-1.5 text-xs text-slate-400">
                      {ineligibleCount} other{" "}
                      {ineligibleCount === 1 ? "resume is" : "resumes are"}{" "}
                      hidden until text extraction reaches Ready status.
                    </p>
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="analysis-target-role"
                      className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                    >
                      Target Role (optional override)
                    </label>
                    {savedProfileRole &&
                      targetRoleInput !== savedProfileRole && (
                        <button
                          type="button"
                          onClick={handleResetToSavedRole}
                          disabled={isAnalyzing}
                          className="text-xs font-semibold text-blue-400 transition hover:text-blue-300 disabled:opacity-50"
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
                    className={`mt-2 w-full rounded-xl border bg-[#080e20]/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                      roleError
                        ? "border-rose-500/60 focus:border-rose-400 focus:ring-rose-500/25"
                        : "border-indigo-400/20 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#0a1228] focus:ring-blue-500/25"
                    }`}
                  />
                  {roleError ? (
                    <p
                      role="alert"
                      className="mt-1.5 flex items-start gap-1.5 text-xs text-rose-300"
                    >
                      <AlertCircleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{roleError}</span>
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                      Default from profile:{" "}
                      <span className="font-medium text-indigo-100">
                        {savedProfileRole || "Not set"}
                      </span>
                      . Overriding here applies only to this analysis and does
                      not modify your saved profile.
                    </p>
                  )}
                </div>
              </div>

              {analysisFeedback && (
                <div
                  role={analysisFeedback.type === "error" ? "alert" : "status"}
                  className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
                    analysisFeedback.type === "error"
                      ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
                      : "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                  }`}
                >
                  {analysisFeedback.type === "error" ? (
                    <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  ) : (
                    <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  )}
                  <span className="min-w-0 break-words font-medium">
                    {analysisFeedback.message}
                  </span>
                </div>
              )}

              {isAnalyzing && (
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90"
                  aria-hidden="true"
                >
                  <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-blue-500 via-indigo-400 to-violet-500" />
                </div>
              )}

              <div className="flex flex-col gap-3 border-t border-indigo-400/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-400">
                  {isAnalyzing
                    ? "Analyzing resume with AI. This may take several seconds..."
                    : "Each run saves a new record to your analysis history."}
                </p>
                <button
                  type="submit"
                  disabled={isAnalyzing || !selectedDocumentId}
                  className="inline-flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-900/50 transition-all duration-200 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 hover:shadow-violet-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {isAnalyzing ? (
                    <span
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                      aria-hidden="true"
                    />
                  ) : (
                    <SparkleIcon className="h-4 w-4 shrink-0" />
                  )}
                  {isAnalyzing ? "Analyzing..." : "Analyze Resume"}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Selected analysis details */}
      {detailError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3.5 text-sm text-rose-200 shadow-md shadow-black/20"
        >
          <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <span className="min-w-0 break-words">{detailError}</span>
        </div>
      )}

      {selectedAnalysis && <AnalysisResultCard analysis={selectedAnalysis} />}

      {/* Analysis history */}
      <section className="w-full min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-b from-[#101936]/90 to-[#0b1228]/95 shadow-xl shadow-black/25">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-400/10 px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-400/25 bg-blue-500/12 text-blue-300">
              <ClockIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold tracking-tight text-slate-50">
                  Analysis History
                </h3>
                {!historyError && history.length > 0 && (
                  <span className="inline-flex items-center rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-200 tabular-nums">
                    {history.length}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Newest analyses appear first. Select any record to view full
                details.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={refreshHistory}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-400/20 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition hover:border-indigo-400/40 hover:bg-indigo-500/20 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
          >
            <RefreshIcon className="h-3.5 w-3.5 shrink-0" />
            Refresh
          </button>
        </div>

        <div className="p-4 sm:p-6">
          {historyError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
            >
              <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span className="min-w-0 break-words">{historyError}</span>
            </div>
          ) : history.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-indigo-400/20 bg-[#0b1126]/70 px-6 py-12 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/25 bg-gradient-to-br from-blue-500/15 to-violet-500/20 text-violet-300">
                <SparkleIcon className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-100">
                No resume analyses saved yet
              </p>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
                Run your first analysis above to see your score breakdown,
                strengths, weaknesses, and tailored suggestions here.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {history.map((item) => {
                const isSelected = selectedAnalysis?.id === item.id;
                const isOpening = loadingDetailId === item.id;
                const validScore =
                  typeof item.overallScore === "number" &&
                  Number.isFinite(item.overallScore)
                    ? item.overallScore
                    : null;
                const theme = getScoreTheme(validScore);
                const clampedScore =
                  validScore !== null
                    ? Math.max(0, Math.min(100, validScore))
                    : 0;

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleOpenHistoryItem(item)}
                      disabled={isOpening}
                      className={`group flex w-full min-w-0 flex-col gap-3 rounded-xl border p-4 text-left transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:opacity-70 sm:flex-row sm:items-center sm:justify-between ${
                        isSelected
                          ? "border-blue-400/50 bg-gradient-to-r from-blue-600/15 to-violet-600/10 shadow-md shadow-indigo-950/40"
                          : "border-indigo-400/12 bg-[#0a1024]/80 hover:border-indigo-400/35 hover:bg-indigo-950/45"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${theme.iconWrap}`}
                        >
                          <DocumentIcon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-100 transition-colors group-hover:text-white">
                              {item.document?.originalFilename || "Resume"}
                            </p>
                            {isSelected && (
                              <span className="inline-flex shrink-0 items-center rounded-full border border-blue-400/35 bg-blue-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-200">
                                Viewing
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span className="inline-flex max-w-full items-center truncate rounded-md border border-indigo-400/15 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-200 sm:max-w-[14rem]">
                              {item.targetRole || "No target role"}
                            </span>
                            <span aria-hidden="true" className="text-slate-600">
                              •
                            </span>
                            <span className="whitespace-nowrap">
                              {formatDate(item.createdAt)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                        {isOpening && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300">
                            <span
                              className="h-3 w-3 animate-spin rounded-full border border-blue-300/40 border-t-blue-200"
                              aria-hidden="true"
                            />
                            Loading...
                          </span>
                        )}
                        {validScore !== null && !isOpening && (
                          <div
                            className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-slate-800/90 md:block"
                            aria-hidden="true"
                          >
                            <div
                              className={`h-full rounded-full bg-gradient-to-r ${theme.bar}`}
                              style={{ width: `${clampedScore}%` }}
                            />
                          </div>
                        )}
                        <ScoreBadge score={validScore} size="sm" />
                        <ArrowRightIcon className="h-4 w-4 text-slate-500 transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-indigo-300" />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
