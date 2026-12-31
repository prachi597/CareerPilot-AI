import { useCallback, useEffect, useRef, useState } from "react";
import { listResumes } from "../api/documents";
import {
  getMatchDetails,
  getMatchHistory,
  matchJobDescription,
} from "../api/jobMatching";

const MIN_JOB_DESCRIPTION_LENGTH = 50;
const MAX_JOB_DESCRIPTION_LENGTH = 40_000;
const MAX_JOB_TITLE_LENGTH = 100;
const MAX_COMPANY_LENGTH = 120;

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

const QUALIFICATION_STATUS_STYLES = {
  strong: {
    label: "Strong Match",
    badge: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
  },
  partial: {
    label: "Partial Match",
    badge: "border-amber-400/40 bg-amber-500/15 text-amber-200",
  },
  limited: {
    label: "Limited Match",
    badge: "border-rose-400/40 bg-rose-500/15 text-rose-200",
  },
  unclear: {
    label: "Unclear",
    badge: "border-slate-600/60 bg-slate-800/70 text-slate-300",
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

function getSafeMatchError(error) {
  const code = error?.code;
  const status = error?.status;

  if (status === 401) {
    return "Your session has expired. Please sign in again.";
  }
  if (code === "document_not_ready" || status === 409) {
    return "This resume is not ready yet. Extract text from it on the My Resumes page first.";
  }
  if (code === "document_not_found") {
    return "The selected resume could not be found. It may have been deleted.";
  }
  if (code === "too_many_requests") {
    return "Too many job matching requests. Please wait and try again in 15 minutes.";
  }
  if (code === "ai_rate_limited" || status === 429) {
    return "The AI service rate limit has been reached. Please try again shortly.";
  }
  if (code === "ai_service_timeout" || status === 504) {
    return "The AI job matching request timed out. Please try again.";
  }
  if (code === "ai_invalid_response") {
    return "The AI service returned an invalid matching response. Please try again.";
  }
  if (code === "llm_auth_error") {
    return "AI service authentication failed. Please contact the administrator.";
  }
  if (code === "ai_service_unavailable" || status === 502) {
    return "The AI job matching service is currently unavailable. Please try again later.";
  }
  if (code === "llm_not_configured" || status === 503) {
    return "The AI job matching service is not properly configured right now.";
  }
  if (status >= 500) {
    return "Unable to match this resume to the job description right now. Please try again.";
  }
  return error?.message || "Unable to complete job description matching.";
}

function getSafeLoadError(error, fallback) {
  if (error?.status >= 500) {
    return fallback;
  }
  return error?.message || fallback;
}

/* Icons */
function BriefcaseIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3" y="7" width="18" height="13" rx="2.5" />
      <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function BuildingIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 7h4M8 11h4M8 15h4" strokeLinecap="round" />
    </svg>
  );
}

function SparkleIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.5l-1.9-5.4L5 10.2l5.1-1.9L12 3z" strokeLinejoin="round" />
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

function XCircleIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m9 9 6 6m0-6-6 6" strokeLinecap="round" />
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

function AwardIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="9" r="5" />
      <path d="M9 13.5 8 21l4-2 4 2-1-7.5" strokeLinecap="round" strokeLinejoin="round" />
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

function CpuIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="7" y="7" width="10" height="10" rx="2" />
      <path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" strokeLinecap="round" />
    </svg>
  );
}

function ScoreBadge({ score }) {
  const validScore =
    typeof score === "number" && Number.isFinite(score) ? score : null;
  const theme = getScoreTheme(validScore);

  return (
    <span
      className={`inline-flex shrink-0 items-baseline gap-1 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums ${theme.badge}`}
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
          ? `Compatibility score ${validScore} out of 100`
          : "Compatibility score unavailable"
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

function MatchResultView({ match }) {
  const matchedSkills = Array.isArray(match.matchedSkills)
    ? match.matchedSkills
    : [];
  const missingSkills = Array.isArray(match.missingSkills)
    ? match.missingSkills
    : [];
  const relevantExperience = match.relevantExperience || null;
  const experienceHighlights = Array.isArray(relevantExperience?.highlights)
    ? relevantExperience.highlights
    : [];
  const qualification = match.qualificationMatch || null;
  const qualStyle =
    QUALIFICATION_STATUS_STYLES[qualification?.status] ||
    QUALIFICATION_STATUS_STYLES.unclear;
  const qualMatched = Array.isArray(qualification?.matched)
    ? qualification.matched
    : [];
  const qualGaps = Array.isArray(qualification?.gaps) ? qualification.gaps : [];
  const strengths = Array.isArray(match.strengths) ? match.strengths : [];
  const areasToImprove = Array.isArray(match.areasToImprove)
    ? match.areasToImprove
    : [];
  const recommendations = Array.isArray(match.recommendations)
    ? match.recommendations
    : [];

  return (
    <section className="w-full min-w-0 space-y-5" aria-label="Job match result">
      {/* Header / Score Ring / Explanation */}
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
              <span>Match Result</span>
            </div>

            <h3 className="mt-3 break-words text-xl font-bold tracking-tight text-white sm:text-2xl">
              {match.jobDescription?.title || "Target Role"}
            </h3>

            <dl className="mt-3 flex flex-wrap items-center gap-2.5 text-xs">
              {match.jobDescription?.company && (
                <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-indigo-300/20 bg-slate-950/40 px-3 py-1 text-indigo-100">
                  <BuildingIcon className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                  <dt className="sr-only">Company</dt>
                  <dd className="truncate">{match.jobDescription.company}</dd>
                </div>
              )}
              <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-indigo-300/20 bg-slate-950/40 px-3 py-1 text-indigo-100">
                <DocumentIcon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                <dt className="sr-only">Resume</dt>
                <dd className="truncate">
                  {match.document?.originalFilename || "Resume deleted"}
                </dd>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300/20 bg-slate-950/40 px-3 py-1 text-slate-300">
                <ClockIcon className="h-3.5 w-3.5 shrink-0 text-blue-300" />
                <dt className="sr-only">Matched on</dt>
                <dd>{formatDate(match.createdAt)}</dd>
              </div>
              {match.modelName && (
                <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-indigo-300/20 bg-slate-950/40 px-3 py-1 text-slate-300">
                  <CpuIcon className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                  <dt className="sr-only">Model</dt>
                  <dd className="truncate">{match.modelName}</dd>
                </div>
              )}
            </dl>
          </div>

          <div className="flex flex-col items-start gap-1.5 sm:items-center">
            <ScoreRing score={match.compatibilityScore} />
            <span className="text-[11px] font-medium uppercase tracking-wider text-indigo-200/70">
              Compatibility
            </span>
          </div>
        </div>

        {match.explanation && (
          <div className="relative mt-6 rounded-2xl border border-indigo-400/15 bg-[#080e22]/75 p-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-indigo-200/80">
              Match Explanation
            </h4>
            <p className="mt-2 break-words text-sm leading-relaxed text-slate-200">
              {match.explanation}
            </p>
          </div>
        )}
      </div>

      {/* Matched Skills & Missing Skills */}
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
                Matched Skills
              </h4>
            </div>
            <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200 tabular-nums">
              {matchedSkills.length}
            </span>
          </div>

          {matchedSkills.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">
              No directly matched skills were detected.
            </p>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {matchedSkills.map((skill, idx) => (
                <span
                  key={`matched-skill-${idx}`}
                  className="max-w-full break-words rounded-lg border border-emerald-400/25 bg-emerald-500/12 px-2.5 py-1 text-xs font-medium text-emerald-100"
                >
                  {skill}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="relative min-w-0 overflow-hidden rounded-2xl border border-rose-400/15 bg-gradient-to-b from-[#1f1629]/90 to-[#0d1224]/95 p-5 shadow-lg shadow-black/25 sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/60 to-transparent"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-rose-400/30 bg-rose-500/12 text-rose-300">
                <XCircleIcon className="h-4 w-4" />
              </div>
              <h4 className="text-sm font-semibold text-rose-200">
                Missing Skills
              </h4>
            </div>
            <span className="rounded-full border border-rose-400/20 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-200 tabular-nums">
              {missingSkills.length}
            </span>
          </div>

          {missingSkills.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">
              No major missing skills were identified.
            </p>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {missingSkills.map((skill, idx) => (
                <span
                  key={`missing-skill-${idx}`}
                  className="max-w-full break-words rounded-lg border border-rose-400/25 bg-rose-500/12 px-2.5 py-1 text-xs font-medium text-rose-100"
                >
                  {skill}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Relevant Experience & Qualification Match */}
      <div className="grid w-full min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        <div className="relative min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#101936]/90 to-[#0c1228]/95 p-5 shadow-lg shadow-black/25 sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/60 to-transparent"
          />
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-blue-400/30 bg-blue-500/15 text-blue-300">
              <BriefcaseIcon className="h-4 w-4" />
            </div>
            <h4 className="text-sm font-semibold text-slate-100">
              Relevant Experience
            </h4>
          </div>

          {!relevantExperience ? (
            <p className="mt-4 text-sm text-slate-400">
              No experience breakdown available for this record.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              <p className="break-words text-sm leading-relaxed text-slate-200">
                {relevantExperience.summary}
              </p>
              {experienceHighlights.length > 0 && (
                <ul className="space-y-2 text-sm text-slate-300">
                  {experienceHighlights.map((item, idx) => (
                    <li
                      key={`exp-highlight-${idx}`}
                      className="flex min-w-0 items-start gap-2 rounded-xl border border-indigo-400/12 bg-[#080e22]/75 px-3 py-2"
                    >
                      <span
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="relative min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#101936]/90 to-[#0c1228]/95 p-5 shadow-lg shadow-black/25 sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/60 to-transparent"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-400/30 bg-violet-500/15 text-violet-300">
                <AwardIcon className="h-4 w-4" />
              </div>
              <h4 className="text-sm font-semibold text-slate-100">
                Qualification Match
              </h4>
            </div>
            {qualification && (
              <span
                className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${qualStyle.badge}`}
              >
                {qualStyle.label}
              </span>
            )}
          </div>

          {!qualification ? (
            <p className="mt-4 text-sm text-slate-400">
              No qualification breakdown available for this record.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              <p className="break-words text-sm leading-relaxed text-slate-200">
                {qualification.summary}
              </p>

              {qualMatched.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300/80">
                    Matched
                  </p>
                  <ul className="mt-1.5 space-y-1.5 text-xs text-slate-200">
                    {qualMatched.map((item, idx) => (
                      <li key={`qual-m-${idx}`} className="flex items-start gap-2">
                        <CheckCircleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        <span className="min-w-0 break-words">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {qualGaps.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300/80">
                    Gaps
                  </p>
                  <ul className="mt-1.5 space-y-1.5 text-xs text-slate-200">
                    {qualGaps.map((item, idx) => (
                      <li key={`qual-g-${idx}`} className="flex items-start gap-2">
                        <AlertCircleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span className="min-w-0 break-words">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Strengths & Areas to Improve */}
      <div className="grid w-full min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        <div className="relative min-w-0 overflow-hidden rounded-2xl border border-emerald-400/15 bg-gradient-to-b from-[#0f1d2e]/90 to-[#0b1325]/95 p-5 shadow-lg shadow-black/25 sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/60 to-transparent"
          />
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-emerald-200">
              Strengths
            </h4>
            <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200 tabular-nums">
              {strengths.length}
            </span>
          </div>
          {strengths.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">
              No strengths returned for this match.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5 text-sm text-slate-200">
              {strengths.map((item, idx) => (
                <li
                  key={`strength-${idx}`}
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
            <h4 className="text-sm font-semibold text-amber-200">
              Areas to Improve
            </h4>
            <span className="rounded-full border border-amber-400/20 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-200 tabular-nums">
              {areasToImprove.length}
            </span>
          </div>
          {areasToImprove.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">
              No areas to improve returned for this match.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5 text-sm text-slate-200">
              {areasToImprove.map((item, idx) => (
                <li
                  key={`improve-${idx}`}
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

      {/* Recommendations */}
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
              Actionable Recommendations
            </h4>
          </div>
          {recommendations.length > 0 && (
            <span className="rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-200 tabular-nums">
              {recommendations.length}{" "}
              {recommendations.length === 1
                ? "recommendation"
                : "recommendations"}
            </span>
          )}
        </div>

        {recommendations.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">
            No recommendations were returned for this match.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {recommendations.map((rec, idx) => {
              const priority =
                PRIORITY_STYLES[rec.priority] || PRIORITY_STYLES.low;
              return (
                <li
                  key={`rec-${idx}`}
                  className={`min-w-0 rounded-xl border border-indigo-400/12 border-l-4 ${priority.cardBorder} bg-[#080e22]/80 p-4 transition-colors duration-200 hover:border-indigo-400/30 sm:p-5`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <span className="min-w-0 break-words text-sm font-semibold text-slate-50">
                      {rec.area}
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
                    {rec.action}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function JobMatchingSkeleton() {
  return (
    <div
      className="mx-auto w-full min-w-0 max-w-6xl space-y-6 lg:space-y-8"
      aria-busy="true"
      aria-label="Loading resumes and match history"
    >
      <div className="h-40 animate-pulse rounded-3xl border border-indigo-400/15 bg-gradient-to-br from-[#10193a]/80 to-[#1e1645]/70" />
      <div className="h-80 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80" />
      <div className="h-64 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80" />
    </div>
  );
}

export default function JobMatchingPage() {
  const [eligibleResumes, setEligibleResumes] = useState([]);
  const [ineligibleCount, setIneligibleCount] = useState(0);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [isMatching, setIsMatching] = useState(false);
  const [matchFeedback, setMatchFeedback] = useState(null);
  const [selectedMatch, setSelectedMatch] = useState(null);

  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [loadingDetailId, setLoadingDetailId] = useState(null);
  const [detailError, setDetailError] = useState("");

  const detailRequestSeq = useRef(0);

  const loadInitialData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    setHistoryError("");

    const [resumesResult, historyResult] = await Promise.allSettled([
      listResumes(),
      getMatchHistory(),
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

    if (historyResult.status === "fulfilled") {
      setHistory(
        Array.isArray(historyResult.value?.matches)
          ? historyResult.value.matches
          : []
      );
    } else {
      setHistoryError(
        getSafeLoadError(
          historyResult.reason,
          "Unable to load job matching history right now."
        )
      );
    }

    setIsLoading(false);
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryError("");
    try {
      const data = await getMatchHistory();
      setHistory(Array.isArray(data?.matches) ? data.matches : []);
    } catch (error) {
      setHistoryError(
        getSafeLoadError(
          error,
          "Unable to refresh job matching history right now."
        )
      );
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  function clearFieldError(field) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isMatching) {
      return;
    }

    setMatchFeedback(null);
    setDetailError("");

    const errors = {};
    const trimmedTitle = jobTitle.trim();
    const trimmedCompany = companyName.trim();
    const trimmedJd = jobDescription.trim();

    if (!selectedDocumentId) {
      errors.documentId = "Please select a Ready resume.";
    }
    if (!trimmedTitle) {
      errors.jobTitle = "Job title is required.";
    } else if (trimmedTitle.length > MAX_JOB_TITLE_LENGTH) {
      errors.jobTitle = `Job title must not exceed ${MAX_JOB_TITLE_LENGTH} characters.`;
    }
    if (trimmedCompany.length > MAX_COMPANY_LENGTH) {
      errors.companyName = `Company name must not exceed ${MAX_COMPANY_LENGTH} characters.`;
    }
    if (trimmedJd.length < MIN_JOB_DESCRIPTION_LENGTH) {
      errors.jobDescription = `Job description must be at least ${MIN_JOB_DESCRIPTION_LENGTH} characters.`;
    } else if (trimmedJd.length > MAX_JOB_DESCRIPTION_LENGTH) {
      errors.jobDescription = `Job description must not exceed ${MAX_JOB_DESCRIPTION_LENGTH.toLocaleString()} characters.`;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setIsMatching(true);
    try {
      // Backend contract uses targetRole and company (not jobTitle / companyName).
      const data = await matchJobDescription({
        documentId: selectedDocumentId,
        jobDescription: trimmedJd,
        targetRole: trimmedTitle,
        company: trimmedCompany || null,
      });

      if (data?.match) {
        setSelectedMatch(data.match);
      }
      setMatchFeedback({
        type: "success",
        message: "Job description match completed and saved to your history.",
      });
      await refreshHistory();
    } catch (error) {
      setMatchFeedback({
        type: "error",
        message: getSafeMatchError(error),
      });
    } finally {
      setIsMatching(false);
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
      const data = await getMatchDetails(item.id);
      if (detailRequestSeq.current !== requestId) {
        return;
      }
      if (data?.match) {
        setSelectedMatch(data.match);
      }
    } catch (error) {
      if (detailRequestSeq.current !== requestId) {
        return;
      }
      setDetailError(
        getSafeLoadError(
          error,
          "Unable to load the selected match details right now."
        )
      );
    } finally {
      if (detailRequestSeq.current === requestId) {
        setLoadingDetailId(null);
      }
    }
  }

  if (isLoading) {
    return <JobMatchingSkeleton />;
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
    typeof history[0]?.compatibilityScore === "number" &&
    Number.isFinite(history[0].compatibilityScore)
      ? history[0].compatibilityScore
      : null;

  const jdTrimmedLen = jobDescription.trim().length;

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
            <BriefcaseIcon className="h-3.5 w-3.5 shrink-0 text-sky-300" />
            <span>AI Job Fit Analyzer</span>
          </div>

          <h2 className="mt-4 break-words text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-[2rem]">
            Job Description{" "}
            <span className="bg-gradient-to-r from-sky-300 via-blue-300 to-violet-300 bg-clip-text text-transparent">
              Matching
            </span>
          </h2>

          <p className="mt-2.5 text-sm leading-relaxed text-indigo-100/75 sm:text-[15px]">
            Compare any extracted resume against a target job description using
            AI to uncover matched skills, missing gaps, qualification alignment,
            and prioritized recommendations.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-emerald-200 backdrop-blur tabular-nums">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  eligibleResumes.length > 0 ? "bg-emerald-400" : "bg-slate-500"
                }`}
                aria-hidden="true"
              />
              {eligibleResumes.length} ready{" "}
              {eligibleResumes.length === 1 ? "resume" : "resumes"}
            </span>
            {!historyError && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-violet-100 backdrop-blur tabular-nums">
                {history.length} saved{" "}
                {history.length === 1 ? "match" : "matches"}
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

      {/* Matching form card */}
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
              Compare Resume to Job Description
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Select a Ready resume, enter the target role, and paste the full
              job posting.
            </p>
          </div>
        </div>

        <div className="p-5 sm:p-6">
          {eligibleResumes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-indigo-400/20 bg-[#080e22]/70 px-6 py-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-indigo-400/25 bg-indigo-500/15 text-indigo-300">
                <DocumentIcon className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-100">
                No extracted resumes available for matching
              </p>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-400 sm:text-[13px]">
                Only resumes with status Ready can be matched against a job
                description. Upload a PDF and extract its text on the My Resumes
                page first.
                {ineligibleCount > 0
                  ? ` (${ineligibleCount} uploaded ${
                      ineligibleCount === 1 ? "resume is" : "resumes are"
                    } not ready yet.)`
                  : ""}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                <div className="min-w-0 md:col-span-3">
                  <label
                    htmlFor="match-resume-select"
                    className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                  >
                    Resume (Ready only)
                  </label>
                  <select
                    id="match-resume-select"
                    value={selectedDocumentId}
                    onChange={(e) => {
                      setSelectedDocumentId(e.target.value);
                      clearFieldError("documentId");
                    }}
                    disabled={isMatching}
                    aria-invalid={Boolean(fieldErrors.documentId)}
                    className="mt-2 w-full rounded-xl border border-indigo-400/20 bg-[#080e20]/90 px-3.5 py-2.5 text-sm text-slate-100 shadow-inner shadow-black/20 transition-all duration-200 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#0a1228] focus:outline-none focus:ring-2 focus:ring-blue-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {eligibleResumes.map((doc) => (
                      <option key={doc.id} value={doc.id} className="bg-slate-950">
                        {doc.originalFilename} — Ready
                      </option>
                    ))}
                  </select>
                  {fieldErrors.documentId ? (
                    <p role="alert" className="mt-1.5 text-xs text-rose-300">
                      {fieldErrors.documentId}
                    </p>
                  ) : ineligibleCount > 0 ? (
                    <p className="mt-1.5 text-xs text-slate-400">
                      {ineligibleCount} other{" "}
                      {ineligibleCount === 1 ? "resume is" : "resumes are"}{" "}
                      hidden until text extraction reaches Ready status.
                    </p>
                  ) : null}
                </div>

                <div className="min-w-0 md:col-span-2">
                  <label
                    htmlFor="match-job-title"
                    className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                  >
                    Job Title <span className="text-rose-300">*</span>
                  </label>
                  <input
                    id="match-job-title"
                    type="text"
                    required
                    value={jobTitle}
                    onChange={(e) => {
                      setJobTitle(e.target.value);
                      clearFieldError("jobTitle");
                    }}
                    disabled={isMatching}
                    placeholder="e.g., Frontend Developer"
                    aria-invalid={Boolean(fieldErrors.jobTitle)}
                    className={`mt-2 w-full rounded-xl border bg-[#080e20]/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                      fieldErrors.jobTitle
                        ? "border-rose-500/60 focus:border-rose-400 focus:ring-rose-500/25"
                        : "border-indigo-400/20 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#0a1228] focus:ring-blue-500/25"
                    }`}
                  />
                  {fieldErrors.jobTitle && (
                    <p role="alert" className="mt-1.5 text-xs text-rose-300">
                      {fieldErrors.jobTitle}
                    </p>
                  )}
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="match-company-name"
                    className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                  >
                    Company Name{" "}
                    <span className="font-normal normal-case text-slate-400">
                      (optional)
                    </span>
                  </label>
                  <input
                    id="match-company-name"
                    type="text"
                    value={companyName}
                    onChange={(e) => {
                      setCompanyName(e.target.value);
                      clearFieldError("companyName");
                    }}
                    disabled={isMatching}
                    placeholder="e.g., Acme Corp"
                    aria-invalid={Boolean(fieldErrors.companyName)}
                    className={`mt-2 w-full rounded-xl border bg-[#080e20]/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                      fieldErrors.companyName
                        ? "border-rose-500/60 focus:border-rose-400 focus:ring-rose-500/25"
                        : "border-indigo-400/20 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#0a1228] focus:ring-blue-500/25"
                    }`}
                  />
                  {fieldErrors.companyName && (
                    <p role="alert" className="mt-1.5 text-xs text-rose-300">
                      {fieldErrors.companyName}
                    </p>
                  )}
                </div>

                <div className="min-w-0 md:col-span-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="match-job-description"
                      className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                    >
                      Job Description <span className="text-rose-300">*</span>
                    </label>
                    <span
                      className={`text-[11px] font-medium tabular-nums ${
                        jdTrimmedLen > MAX_JOB_DESCRIPTION_LENGTH
                          ? "text-rose-300"
                          : jdTrimmedLen >= MIN_JOB_DESCRIPTION_LENGTH
                            ? "text-emerald-300"
                            : "text-slate-400"
                      }`}
                    >
                      {jdTrimmedLen.toLocaleString()} /{" "}
                      {MAX_JOB_DESCRIPTION_LENGTH.toLocaleString()} chars
                    </span>
                  </div>
                  <textarea
                    id="match-job-description"
                    rows={8}
                    required
                    value={jobDescription}
                    onChange={(e) => {
                      setJobDescription(e.target.value);
                      clearFieldError("jobDescription");
                    }}
                    disabled={isMatching}
                    placeholder="Paste the complete job description, including responsibilities, required skills, and qualifications..."
                    aria-invalid={Boolean(fieldErrors.jobDescription)}
                    className={`mt-2 w-full resize-y rounded-xl border bg-[#080e20]/90 px-4 py-3 text-sm leading-relaxed text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                      fieldErrors.jobDescription
                        ? "border-rose-500/60 focus:border-rose-400 focus:ring-rose-500/25"
                        : "border-indigo-400/20 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#0a1228] focus:ring-blue-500/25"
                    }`}
                  />
                  {fieldErrors.jobDescription ? (
                    <p role="alert" className="mt-1.5 text-xs text-rose-300">
                      {fieldErrors.jobDescription}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-400">
                      Minimum {MIN_JOB_DESCRIPTION_LENGTH} characters. Include
                      skills, experience requirements, and qualifications for
                      the most accurate score.
                    </p>
                  )}
                </div>
              </div>

              {matchFeedback && (
                <div
                  role={matchFeedback.type === "error" ? "alert" : "status"}
                  className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
                    matchFeedback.type === "error"
                      ? "border-rose-500/35 bg-rose-500/10 text-rose-200"
                      : "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                  }`}
                >
                  {matchFeedback.type === "error" ? (
                    <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  ) : (
                    <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  )}
                  <span className="min-w-0 break-words font-medium">
                    {matchFeedback.message}
                  </span>
                </div>
              )}

              {isMatching && (
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90"
                  aria-hidden="true"
                >
                  <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-blue-500 via-indigo-400 to-violet-500" />
                </div>
              )}

              <div className="flex flex-col gap-3 border-t border-indigo-400/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-400">
                  {isMatching
                    ? "Comparing resume against job description with AI. This may take several seconds..."
                    : "Each match is saved automatically to your matching history."}
                </p>
                <button
                  type="submit"
                  disabled={isMatching || !selectedDocumentId}
                  className="inline-flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-900/50 transition-all duration-200 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 hover:shadow-violet-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {isMatching ? (
                    <span
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                      aria-hidden="true"
                    />
                  ) : (
                    <SparkleIcon className="h-4 w-4 shrink-0" />
                  )}
                  {isMatching ? "Analyzing Match..." : "Analyze Match"}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Selected match details */}
      {detailError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3.5 text-sm text-rose-200 shadow-md shadow-black/20"
        >
          <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <span className="min-w-0 break-words">{detailError}</span>
        </div>
      )}

      {selectedMatch && <MatchResultView match={selectedMatch} />}

      {/* Match History */}
      <section className="w-full min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-b from-[#101936]/90 to-[#0b1228]/95 shadow-xl shadow-black/25">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-400/10 px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-400/25 bg-blue-500/12 text-blue-300">
              <ClockIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold tracking-tight text-slate-50">
                  Match History
                </h3>
                {!historyError && history.length > 0 && (
                  <span className="inline-flex items-center rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-200 tabular-nums">
                    {history.length}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Newest job matches appear first. Select any record to inspect
                its full breakdown.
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
                <BriefcaseIcon className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-100">
                No job matches saved yet
              </p>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
                Run your first resume-to-job match above to view compatibility
                scores, skill gaps, and tailored recommendations here.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {history.map((item) => {
                const isSelected = selectedMatch?.id === item.id;
                const isOpening = loadingDetailId === item.id;
                const validScore =
                  typeof item.compatibilityScore === "number" &&
                  Number.isFinite(item.compatibilityScore)
                    ? item.compatibilityScore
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
                          <BriefcaseIcon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-100 transition-colors group-hover:text-white">
                              {item.jobDescription?.title || "Target Role"}
                            </p>
                            {isSelected && (
                              <span className="inline-flex shrink-0 items-center rounded-full border border-blue-400/35 bg-blue-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-200">
                                Viewing
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-slate-400">
                            {item.jobDescription?.company && (
                              <span className="inline-flex max-w-full items-center truncate rounded-md border border-indigo-400/15 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-200 sm:max-w-[14rem]">
                                {item.jobDescription.company}
                              </span>
                            )}
                            <span className="truncate">
                              {item.document?.originalFilename || "Resume"}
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
                        <ScoreBadge score={validScore} />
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
