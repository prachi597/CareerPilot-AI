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

function getScoreBadgeStyle(score) {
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

function getSafeLoadError(error, fallback) {
  if (error?.status >= 500) {
    return fallback;
  }
  return error?.message || fallback;
}

function StatCard({ label, value, suffix, hint, accent = "text-slate-50", isUnavailable }) {
  return (
    <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className={`text-3xl font-semibold tracking-tight ${isUnavailable ? "text-slate-500" : accent}`}>
          {isUnavailable ? "—" : value}
        </span>
        {!isUnavailable && suffix && (
          <span className="text-sm text-slate-400">{suffix}</span>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">
        {isUnavailable ? "Unavailable right now" : hint}
      </p>
    </div>
  );
}

function QuickActionCard({ title, description, ctaLabel, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/60 p-5 text-left transition hover:border-blue-500/40 hover:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
    >
      <div>
        <h3 className="text-base font-semibold text-slate-100 group-hover:text-blue-200">
          {title}
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          {description}
        </p>
      </div>
      <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 group-hover:text-blue-300">
        {ctaLabel}
        <span aria-hidden="true">→</span>
      </span>
    </button>
  );
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-5xl space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="h-28 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-32 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60"
          />
        ))}
      </div>
      <div className="h-56 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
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

  const recentAnalyses = hasAnalyses
    ? analyses.slice(0, RECENT_ACTIVITY_LIMIT)
    : [];

  const allFailed = !hasDocuments && !hasAnalyses;
  const partialError = Boolean(resumesError || analysesError);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Welcome header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 sm:flex-row sm:items-center sm:justify-between lg:p-8">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-blue-400">
            Dashboard Overview
          </p>
          <h2 className="mt-2 text-2xl font-semibold text-slate-50">
            Welcome, {user?.fullName || user?.email}
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
            Track your uploaded resumes, extraction readiness, and saved AI
            resume analysis results in one place.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadDashboard({ refresh: true })}
          disabled={isRefreshing}
          className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-slate-700 bg-slate-800/70 px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 sm:self-center"
        >
          {isRefreshing && (
            <span
              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-500 border-t-slate-100"
              aria-hidden="true"
            />
          )}
          {isRefreshing ? "Refreshing..." : "Refresh Data"}
        </button>
      </section>

      {/* Error alert (full or partial) */}
      {partialError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1 text-sm text-red-200">
            {resumesError && <p>{resumesError}</p>}
            {analysesError && <p>{analysesError}</p>}
          </div>
          <button
            type="button"
            onClick={() => loadDashboard({ refresh: true })}
            disabled={isRefreshing}
            className="shrink-0 self-start rounded-lg border border-red-400/40 bg-red-500/15 px-3.5 py-1.5 text-xs font-medium text-red-100 transition hover:bg-red-500/25 disabled:opacity-60 sm:self-center"
          >
            Retry
          </button>
        </div>
      )}

      {/* Real statistics */}
      {!allFailed && (
        <section
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          aria-label="Workspace statistics"
        >
          <StatCard
            label="Uploaded Resumes"
            value={totalResumes}
            isUnavailable={!hasDocuments}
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
            accent={readyResumes > 0 ? "text-emerald-300" : "text-slate-50"}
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
            accent={totalAnalyses > 0 ? "text-blue-300" : "text-slate-50"}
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
            accent={
              latestScore === null
                ? "text-slate-500"
                : latestScore >= 75
                  ? "text-emerald-300"
                  : latestScore >= 50
                    ? "text-amber-300"
                    : "text-red-300"
            }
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
      <section className="grid gap-4 md:grid-cols-3" aria-label="Quick navigation">
        <QuickActionCard
          title="My Resumes"
          description="Upload private PDF resumes, extract text, download saved copies, or remove old versions."
          ctaLabel="Manage Resumes"
          onClick={() => onNavigate("resumes")}
        />
        <QuickActionCard
          title="Profile"
          description="Keep your education, links, experience, and default target role ready for resume reviews."
          ctaLabel="Open Profile"
          onClick={() => onNavigate("profile")}
        />
        <QuickActionCard
          title="Resume Analysis"
          description="Run objective AI evaluations on ready resumes and review saved strengths and suggestions."
          ctaLabel="Analyze Resumes"
          onClick={() => onNavigate("analysis")}
        />
      </section>

      {/* Recent analysis activity */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Recent Analysis Activity
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Your latest saved resume analyses from newest to oldest.
            </p>
          </div>
          {hasAnalyses && analyses.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate("analysis")}
              className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white"
            >
              Open Resume Analysis
            </button>
          )}
        </div>

        {analysesError ? (
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 px-4 py-8 text-center text-sm text-slate-400">
            Recent analysis activity could not be loaded right now.
          </div>
        ) : recentAnalyses.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/50 px-5 py-10 text-center">
            <p className="text-sm font-medium text-slate-200">
              No analysis activity yet
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
              {readyResumes > 0
                ? "You have ready resumes waiting for review. Run your first AI analysis to see results here."
                : "Upload a PDF resume and extract its text first, then run your first AI resume analysis."}
            </p>
            <button
              type="button"
              onClick={() =>
                onNavigate(readyResumes > 0 ? "analysis" : "resumes")
              }
              className="mt-4 inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-blue-500"
            >
              {readyResumes > 0 ? "Go to Resume Analysis" : "Go to My Resumes"}
            </button>
          </div>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {recentAnalyses.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onNavigate("analysis")}
                  className="flex w-full flex-col gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-left transition hover:border-blue-500/40 hover:bg-slate-900 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-100">
                      {item.document?.originalFilename || "Resume"}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {item.targetRole || "No target role"} ·{" "}
                      {formatDate(item.createdAt)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex w-fit shrink-0 items-baseline gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${getScoreBadgeStyle(
                      item.overallScore
                    )}`}
                  >
                    <span>
                      {typeof item.overallScore === "number" &&
                      Number.isFinite(item.overallScore)
                        ? item.overallScore
                        : "—"}
                    </span>
                    <span className="text-[0.7em] font-normal opacity-80">
                      / 100
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
