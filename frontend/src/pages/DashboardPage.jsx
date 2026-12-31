import { useCallback, useEffect, useState } from "react";
import { listResumes } from "../api/documents";
import { getAnalysisHistory } from "../api/resumeAnalysis";
import { useAuth } from "../context/AuthContext";

const RECENT_ACTIVITY_LIMIT = 5;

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
      text: "text-slate-400",
      bar: "from-slate-500 to-slate-400",
      iconWrap: "border-slate-700/70 bg-slate-800/70 text-slate-400",
    };
  }
  if (score >= 75) {
    return {
      badge: "border-emerald-400/35 bg-emerald-500/12 text-emerald-300",
      text: "text-emerald-300",
      bar: "from-emerald-500 to-teal-400",
      iconWrap: "border-emerald-400/25 bg-emerald-500/10 text-emerald-300",
    };
  }
  if (score >= 50) {
    return {
      badge: "border-amber-400/35 bg-amber-500/12 text-amber-300",
      text: "text-amber-300",
      bar: "from-amber-500 to-yellow-400",
      iconWrap: "border-amber-400/25 bg-amber-500/10 text-amber-300",
    };
  }
  return {
    badge: "border-rose-400/35 bg-rose-500/12 text-rose-300",
    text: "text-rose-300",
    bar: "from-rose-500 to-orange-400",
    iconWrap: "border-rose-400/25 bg-rose-500/10 text-rose-300",
  };
}

function getSafeLoadError(error, fallback) {
  if (error?.status >= 500) {
    return fallback;
  }
  return error?.message || fallback;
}

function SparkleIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.5l-1.9-5.4L5 10.2l5.1-1.9L12 3z" strokeLinejoin="round" />
      <path d="M19 16l.7 2 .3.3 2 .7-2 .7-.3.3-.7 2-.7-2-.3-.3-2-.7 2-.7.3-.3.7-2z" strokeLinejoin="round" />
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

function DocumentIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M7 3h7l5 5v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
    </svg>
  );
}

function CheckBadgeIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3l7 3v5c0 5-3.1 8.5-7 10-3.9-1.5-7-5-7-10V6l7-3z" strokeLinejoin="round" />
      <path d="m9 12 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AnalyticsIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 19V5M4 19h16" strokeLinecap="round" />
      <path d="m8 15 3.5-4 3 2.5L20 7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="7" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ScoreGaugeIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4.5 16a8 8 0 1 1 15 0" strokeLinecap="round" />
      <path d="M12 14l4-4" strokeLinecap="round" />
      <circle cx="12" cy="14" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

function UserProfileIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="8" r="3.8" />
      <path d="M5 19.5c1.6-3.2 4.2-4.7 7-4.7s5.4 1.5 7 4.7" strokeLinecap="round" />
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

function StatCard({
  label,
  value,
  suffix,
  hint,
  icon,
  iconWrapClass,
  topBarClass,
  accentClass = "text-white",
  progressPercent = null,
  progressBarClass = "from-blue-500 to-violet-500",
  isUnavailable,
}) {
  const clampedProgress =
    typeof progressPercent === "number" && Number.isFinite(progressPercent)
      ? Math.max(0, Math.min(100, progressPercent))
      : null;

  return (
    <div className="group relative flex h-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-b from-[#111a3a]/90 to-[#0c132b]/95 p-4 shadow-lg shadow-black/25 backdrop-blur transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400/35 hover:shadow-xl hover:shadow-indigo-950/50 sm:p-5">
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r opacity-70 transition-opacity duration-200 group-hover:opacity-100 ${topBarClass}`}
      />

      <div className="flex min-w-0 items-start justify-between gap-2.5">
        <p className="min-w-0 text-xs font-semibold uppercase tracking-wider text-indigo-200/70 break-words">
          {label}
        </p>
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-transform duration-200 group-hover:scale-105 sm:h-10 sm:w-10 ${
            isUnavailable
              ? "border-slate-700/70 bg-slate-800/60 text-slate-500"
              : iconWrapClass
          }`}
        >
          {icon}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        <span
          className={`text-2xl font-bold tracking-tight tabular-nums sm:text-3xl ${
            isUnavailable ? "text-slate-500" : accentClass
          }`}
        >
          {isUnavailable ? "—" : value}
        </span>
        {!isUnavailable && suffix && (
          <span className="text-sm font-medium text-indigo-200/55">
            {suffix}
          </span>
        )}
      </div>

      <div className="mt-3 min-w-0 space-y-2">
        {!isUnavailable && clampedProgress !== null && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
            <div
              className={`h-full rounded-full bg-gradient-to-r transition-all duration-500 ${progressBarClass}`}
              style={{ width: `${clampedProgress}%` }}
            />
          </div>
        )}
        <p className="break-words text-xs leading-relaxed text-slate-400">
          {isUnavailable ? "Unavailable right now" : hint}
        </p>
      </div>
    </div>
  );
}

function QuickActionCard({
  title,
  description,
  ctaLabel,
  badge,
  icon,
  iconWrapClass,
  hoverBorderClass,
  ctaColorClass,
  badgeClass,
  onClick,
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex h-full w-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#101936]/90 to-[#0c1228]/95 p-5 text-left shadow-lg shadow-black/20 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#131e42]/95 hover:shadow-xl hover:shadow-indigo-950/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 sm:p-6 ${hoverBorderClass}`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-transform duration-200 group-hover:scale-105 ${iconWrapClass}`}
          >
            {icon}
          </div>
          {badge && (
            <span
              className={`inline-flex max-w-full items-center truncate rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeClass}`}
            >
              {badge}
            </span>
          )}
        </div>

        <h3 className="mt-4 break-words text-base font-semibold tracking-tight text-slate-50 transition-colors group-hover:text-white">
          {title}
        </h3>
        <p className="mt-2 break-words text-xs leading-relaxed text-slate-400 sm:text-[13px]">
          {description}
        </p>
      </div>

      <span
        className={`mt-5 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${ctaColorClass}`}
      >
        {ctaLabel}
        <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
      </span>
    </button>
  );
}

function DashboardSkeleton() {
  return (
    <div
      className="mx-auto w-full min-w-0 max-w-6xl space-y-6 lg:space-y-8"
      aria-busy="true"
      aria-label="Loading dashboard"
    >
      <div className="h-44 animate-pulse rounded-3xl border border-indigo-400/15 bg-gradient-to-br from-[#10193a]/80 to-[#1e1645]/70" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-40 min-w-0 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="h-48 min-w-0 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80"
          />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80" />
    </div>
  );
}

export default function DashboardPage({ onNavigate }) {
  const { user } = useAuth();
  const [documents, setDocuments] = useState(null);
  const [analyses, setAnalyses] = useState(null);
  const [resumesError, setResumesError] = useState("");
  const [analysesError, setAnalysesError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadDashboard = useCallback(async ({ refresh = false } = {}) => {
    if (refresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    setResumesError("");
    setAnalysesError("");

    const [resumesResult, analysesResult] = await Promise.allSettled([
      listResumes(),
      getAnalysisHistory(),
    ]);

    if (resumesResult.status === "fulfilled") {
      setDocuments(
        Array.isArray(resumesResult.value?.documents)
          ? resumesResult.value.documents
          : []
      );
    } else {
      setDocuments(null);
      setResumesError(
        getSafeLoadError(
          resumesResult.reason,
          "Unable to load your resume statistics right now."
        )
      );
    }

    if (analysesResult.status === "fulfilled") {
      setAnalyses(
        Array.isArray(analysesResult.value?.analyses)
          ? analysesResult.value.analyses
          : []
      );
    } else {
      setAnalyses(null);
      setAnalysesError(
        getSafeLoadError(
          analysesResult.reason,
          "Unable to load your analysis history right now."
        )
      );
    }

    setIsLoading(false);
    setIsRefreshing(false);
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  const hasDocuments = Array.isArray(documents);
  const hasAnalyses = Array.isArray(analyses);

  const totalResumes = hasDocuments ? documents.length : 0;
  const readyResumes = hasDocuments
    ? documents.filter((doc) => doc.status === "ready").length
    : 0;
  const totalAnalyses = hasAnalyses ? analyses.length : 0;

  // Backend returns analyses sorted newest first (createdAt desc).
  const latestAnalysis = hasAnalyses && analyses.length > 0 ? analyses[0] : null;
  const latestScore =
    latestAnalysis &&
    typeof latestAnalysis.overallScore === "number" &&
    Number.isFinite(latestAnalysis.overallScore)
      ? latestAnalysis.overallScore
      : null;
  const latestScoreTheme = getScoreTheme(latestScore);

  const recentAnalyses = hasAnalyses
    ? analyses.slice(0, RECENT_ACTIVITY_LIMIT)
    : [];

  const allFailed = !hasDocuments && !hasAnalyses;
  const partialError = Boolean(resumesError || analysesError);

  const readyPercent =
    hasDocuments && totalResumes > 0
      ? Math.round((readyResumes / totalResumes) * 100)
      : null;

  const primaryCtaTarget = readyResumes > 0 ? "analysis" : "resumes";
  const primaryCtaLabel =
    readyResumes > 0 ? "Run AI Analysis" : "Upload Resume";

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 lg:space-y-8">
      {/* Welcome hero */}
      <section className="relative w-full min-w-0 overflow-hidden rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-[#0e1738] via-[#131e4a] to-[#24194d] p-5 shadow-2xl shadow-indigo-950/40 sm:p-8 lg:p-9">
        {/* Subtle ambient glows */}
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
              <SparkleIcon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
              <span>AI Career Workspace</span>
            </div>

            <h2 className="mt-4 break-words text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-[2rem]">
              Welcome back,{" "}
              <span className="bg-gradient-to-r from-sky-300 via-blue-300 to-violet-300 bg-clip-text text-transparent">
                {user?.fullName || user?.email}
              </span>
            </h2>

            <p className="mt-2.5 text-sm leading-relaxed text-indigo-100/75 sm:text-[15px]">
              Track your uploaded resumes, extraction readiness, and saved AI
              resume analysis results in one unified workspace.
            </p>

            {/* Real workspace summary pills (shown only when data is available) */}
            {!allFailed && (
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                {hasDocuments && (
                  <span className="inline-flex items-center gap-2 rounded-full border border-blue-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-blue-100 backdrop-blur">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        readyResumes > 0 ? "bg-emerald-400" : "bg-amber-400"
                      }`}
                      aria-hidden="true"
                    />
                    {totalResumes === 0
                      ? "No resumes uploaded yet"
                      : `${readyResumes} of ${totalResumes} ${
                          totalResumes === 1 ? "resume" : "resumes"
                        } ready`}
                  </span>
                )}
                {hasAnalyses && latestScore !== null && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/20 bg-slate-950/35 px-3 py-1 text-xs font-medium text-violet-100 backdrop-blur tabular-nums">
                    Latest score: {latestScore}/100
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 xl:shrink-0 xl:flex-nowrap xl:justify-end">
            <button
              type="button"
              onClick={() => loadDashboard({ refresh: true })}
              disabled={isRefreshing}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-indigo-300/25 bg-slate-950/40 px-4 py-2.5 text-xs font-semibold text-indigo-100 backdrop-blur transition-all duration-200 hover:border-indigo-300/45 hover:bg-slate-900/70 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshIcon
                className={`h-3.5 w-3.5 shrink-0 ${isRefreshing ? "animate-spin" : ""}`}
              />
              {isRefreshing ? "Refreshing..." : "Refresh Data"}
            </button>

            <button
              type="button"
              onClick={() => onNavigate(primaryCtaTarget)}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-900/50 transition-all duration-200 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 hover:shadow-violet-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70"
            >
              <SparkleIcon className="h-3.5 w-3.5 shrink-0" />
              {primaryCtaLabel}
            </button>
          </div>
        </div>
      </section>

      {/* Error alert (full or partial) */}
      {partialError && (
        <div
          role="alert"
          className="flex min-w-0 flex-col gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 shadow-md shadow-black/20 backdrop-blur sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-1 break-words text-sm text-rose-200">
            {resumesError && <p>{resumesError}</p>}
            {analysesError && <p>{analysesError}</p>}
          </div>
          <button
            type="button"
            onClick={() => loadDashboard({ refresh: true })}
            disabled={isRefreshing}
            className="shrink-0 self-start rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25 disabled:opacity-60 sm:self-center"
          >
            Retry
          </button>
        </div>
      )}

      {/* Real statistics */}
      {!allFailed && (
        <section
          className="grid w-full min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          aria-label="Workspace statistics"
        >
          <StatCard
            label="Uploaded Resumes"
            value={totalResumes}
            isUnavailable={!hasDocuments}
            icon={<DocumentIcon className="h-5 w-5" />}
            iconWrapClass="border-blue-400/30 bg-gradient-to-br from-blue-500/20 to-indigo-500/20 text-blue-300"
            topBarClass="from-transparent via-blue-400/60 to-transparent"
            accentClass="text-white"
            hint={
              totalResumes === 0
                ? "Upload a PDF to get started."
                : `${totalResumes} saved PDF ${
                    totalResumes === 1 ? "resume" : "resumes"
                  }.`
            }
          />
          <StatCard
            label="Ready Resumes"
            value={readyResumes}
            isUnavailable={!hasDocuments}
            icon={<CheckBadgeIcon className="h-5 w-5" />}
            iconWrapClass="border-emerald-400/30 bg-gradient-to-br from-emerald-500/20 to-teal-500/20 text-emerald-300"
            topBarClass="from-transparent via-emerald-400/60 to-transparent"
            accentClass={readyResumes > 0 ? "text-emerald-300" : "text-slate-100"}
            progressPercent={readyPercent}
            progressBarClass="from-emerald-500 to-cyan-400"
            hint={
              totalResumes === 0
                ? "Extract text after uploading a PDF."
                : readyResumes === 0
                  ? "Extract text on My Resumes to analyze."
                  : `${readyResumes} of ${totalResumes} ready for analysis.`
            }
          />
          <StatCard
            label="Saved Analyses"
            value={totalAnalyses}
            isUnavailable={!hasAnalyses}
            icon={<AnalyticsIcon className="h-5 w-5" />}
            iconWrapClass="border-violet-400/30 bg-gradient-to-br from-violet-500/20 to-purple-500/20 text-violet-300"
            topBarClass="from-transparent via-violet-400/60 to-transparent"
            accentClass={totalAnalyses > 0 ? "text-violet-200" : "text-slate-100"}
            hint={
              totalAnalyses === 0
                ? "No AI analyses saved yet."
                : `${totalAnalyses} completed ${
                    totalAnalyses === 1 ? "review" : "reviews"
                  }.`
            }
          />
          <StatCard
            label="Latest Score"
            value={latestScore !== null ? latestScore : "—"}
            suffix={latestScore !== null ? "/ 100" : undefined}
            isUnavailable={!hasAnalyses}
            icon={<ScoreGaugeIcon className="h-5 w-5" />}
            iconWrapClass={latestScoreTheme.iconWrap}
            topBarClass="from-transparent via-indigo-400/60 to-purple-400/50"
            accentClass={latestScore === null ? "text-slate-500" : latestScoreTheme.text}
            progressPercent={latestScore}
            progressBarClass={latestScoreTheme.bar}
            hint={
              latestAnalysis
                ? latestAnalysis.targetRole
                  ? `Role: ${latestAnalysis.targetRole}`
                  : `Analyzed ${formatDate(latestAnalysis.createdAt)}`
                : "Run an analysis to see your score."
            }
          />
        </section>
      )}

      {/* Quick navigation */}
      <section aria-label="Quick navigation" className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-slate-50">
              Quick Actions
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Jump straight into your resume workflow and career profile.
            </p>
          </div>
        </div>

        <div className="grid w-full min-w-0 grid-cols-1 gap-4 md:grid-cols-3">
          <QuickActionCard
            title="My Resumes"
            description="Upload private PDF resumes, extract text, download saved copies, or remove old versions."
            ctaLabel="Manage Resumes"
            badge={
              hasDocuments
                ? `${totalResumes} saved`
                : null
            }
            badgeClass="border-blue-400/25 bg-blue-500/10 text-blue-200"
            icon={<DocumentIcon className="h-5 w-5" />}
            iconWrapClass="border-blue-400/30 bg-gradient-to-br from-blue-500/20 to-indigo-500/15 text-blue-300"
            hoverBorderClass="hover:border-blue-400/40"
            ctaColorClass="text-blue-400 group-hover:text-blue-300"
            onClick={() => onNavigate("resumes")}
          />
          <QuickActionCard
            title="Profile"
            description="Keep your education, links, experience, and default target role ready for resume reviews."
            ctaLabel="Open Profile"
            icon={<UserProfileIcon className="h-5 w-5" />}
            iconWrapClass="border-indigo-400/30 bg-gradient-to-br from-indigo-500/20 to-sky-500/15 text-indigo-300"
            hoverBorderClass="hover:border-indigo-400/40"
            ctaColorClass="text-indigo-300 group-hover:text-indigo-200"
            onClick={() => onNavigate("profile")}
          />
          <QuickActionCard
            title="Resume Analysis"
            description="Run objective AI evaluations on ready resumes and review saved strengths and suggestions."
            ctaLabel="Analyze Resumes"
            badge={
              hasDocuments && readyResumes > 0
                ? `${readyResumes} ready`
                : null
            }
            badgeClass="border-violet-400/25 bg-violet-500/10 text-violet-200"
            icon={<SparkleIcon className="h-5 w-5" />}
            iconWrapClass="border-violet-400/30 bg-gradient-to-br from-violet-500/20 to-purple-500/15 text-violet-300"
            hoverBorderClass="hover:border-violet-400/40"
            ctaColorClass="text-violet-300 group-hover:text-violet-200"
            onClick={() => onNavigate("analysis")}
          />
        </div>
      </section>

      {/* Recent analysis activity */}
      <section className="w-full min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-b from-[#101936]/90 to-[#0b1228]/95 shadow-xl shadow-black/25">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-400/10 px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-400/25 bg-violet-500/10 text-violet-300">
              <AnalyticsIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold tracking-tight text-slate-50">
                  Recent Analysis Activity
                </h3>
                {hasAnalyses && analyses.length > 0 && (
                  <span className="inline-flex items-center rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-200 tabular-nums">
                    {recentAnalyses.length}
                    {analyses.length > RECENT_ACTIVITY_LIMIT
                      ? ` of ${analyses.length}`
                      : ""}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Your latest saved resume analyses from newest to oldest.
              </p>
            </div>
          </div>

          {hasAnalyses && analyses.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate("analysis")}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-400/20 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition hover:border-indigo-400/40 hover:bg-indigo-500/20 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
            >
              Open Resume Analysis
              <ArrowRightIcon className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}
        </div>

        <div className="p-4 sm:p-6">
          {analysesError ? (
            <div className="rounded-xl border border-slate-800/90 bg-slate-950/50 px-5 py-10 text-center text-sm text-slate-400">
              Recent analysis activity could not be loaded right now.
            </div>
          ) : recentAnalyses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-indigo-400/20 bg-[#0b1126]/70 px-6 py-12 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/25 bg-gradient-to-br from-blue-500/15 to-violet-500/20 text-violet-300 shadow-inner">
                <SparkleIcon className="h-6 w-6" />
              </div>
              <p className="mt-4 text-sm font-semibold text-slate-100">
                No analysis activity yet
              </p>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400 sm:text-[13px]">
                {readyResumes > 0
                  ? "You have ready resumes waiting for review. Run your first AI analysis to see results here."
                  : "Upload a PDF resume and extract its text first, then run your first AI resume analysis."}
              </p>
              <button
                type="button"
                onClick={() =>
                  onNavigate(readyResumes > 0 ? "analysis" : "resumes")
                }
                className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-950/50 transition hover:from-blue-500 hover:to-violet-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70"
              >
                <SparkleIcon className="h-3.5 w-3.5" />
                {readyResumes > 0
                  ? "Go to Resume Analysis"
                  : "Go to My Resumes"}
              </button>
            </div>
          ) : (
            <ul className="space-y-3">
              {recentAnalyses.map((item) => {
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
                      onClick={() => onNavigate("analysis")}
                      className="group flex w-full flex-col gap-3 rounded-xl border border-indigo-400/12 bg-[#0a1024]/80 p-4 text-left transition-all duration-200 hover:border-indigo-400/35 hover:bg-indigo-950/45 hover:shadow-md hover:shadow-indigo-950/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${theme.iconWrap}`}
                        >
                          <DocumentIcon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-100 transition-colors group-hover:text-white">
                            {item.document?.originalFilename || "Resume"}
                          </p>
                          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span className="inline-flex max-w-full items-center truncate rounded-md border border-indigo-400/15 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-200 sm:max-w-[14rem]">
                              {item.targetRole || "No target role"}
                            </span>
                            <span aria-hidden="true" className="text-slate-600">
                              •
                            </span>
                            <span className="whitespace-nowrap">{formatDate(item.createdAt)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                        {validScore !== null && (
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
                        <span
                          className={`inline-flex w-fit items-baseline gap-1 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums ${theme.badge}`}
                        >
                          <span>{validScore !== null ? validScore : "—"}</span>
                          <span className="text-[0.7em] font-normal opacity-75">
                            / 100
                          </span>
                        </span>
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
