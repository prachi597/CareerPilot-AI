import { useCallback, useEffect, useState } from "react";
import { getProfile, updateProfile } from "../api/profile";

const MAX_LENGTHS = {
  headline: 120,
  phone: 30,
  location: 100,
  educationLevel: 80,
  college: 150,
  degree: 120,
  targetRole: 100,
  bio: 2000,
};

const MAX_URL_LENGTH = 300;
const MIN_GRADUATION_YEAR = 1950;
const MAX_YEARS_OF_EXPERIENCE = 60;
const PHONE_FORMAT_REGEX = /^[+]?[0-9()\-\s.]+$/;
const INTEGER_DIGITS_REGEX = /^-?\d+$/;

const EMPTY_FORM = {
  headline: "",
  phone: "",
  location: "",
  educationLevel: "",
  college: "",
  degree: "",
  graduationYear: "",
  targetRole: "",
  yearsOfExperience: "",
  linkedinUrl: "",
  githubUrl: "",
  bio: "",
};

const PROFILE_FIELD_KEYS = Object.keys(EMPTY_FORM);

function profileToForm(profile) {
  if (!profile) {
    return { ...EMPTY_FORM };
  }

  return {
    headline: profile.headline ?? "",
    phone: profile.phone ?? "",
    location: profile.location ?? "",
    educationLevel: profile.educationLevel ?? "",
    college: profile.college ?? "",
    degree: profile.degree ?? "",
    graduationYear:
      profile.graduationYear === null || profile.graduationYear === undefined
        ? ""
        : String(profile.graduationYear),
    targetRole: profile.targetRole ?? "",
    yearsOfExperience:
      profile.yearsOfExperience === null ||
      profile.yearsOfExperience === undefined
        ? ""
        : String(profile.yearsOfExperience),
    linkedinUrl: profile.linkedinUrl ?? "",
    githubUrl: profile.githubUrl ?? "",
    bio: profile.bio ?? "",
  };
}

function getInitials(fullName, email) {
  const source = (fullName || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatUpdatedAt(isoString) {
  if (!isoString) {
    return null;
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function validateUrlField(field, rawValue) {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { value: null, error: null };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      value: null,
      error: `Must not exceed ${MAX_URL_LENGTH} characters.`,
    };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      value: null,
      error: "Enter a valid URL starting with https:// or http://.",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { value: null, error: "URL must use http:// or https://." };
  }

  if (parsed.username || parsed.password) {
    return { value: null, error: "URL must not contain credentials." };
  }

  const hostname = parsed.hostname.toLowerCase();

  if (field === "linkedinUrl") {
    const isLinkedInHost =
      hostname === "linkedin.com" || hostname.endsWith(".linkedin.com");
    if (!isLinkedInHost || !parsed.pathname || parsed.pathname === "/") {
      return {
        value: null,
        error:
          "Enter a LinkedIn profile URL (e.g., https://www.linkedin.com/in/your-name).",
      };
    }
  }

  if (field === "githubUrl") {
    const isGitHubHost =
      hostname === "github.com" || hostname === "www.github.com";
    if (!isGitHubHost || !parsed.pathname || parsed.pathname === "/") {
      return {
        value: null,
        error:
          "Enter a GitHub profile URL (e.g., https://github.com/your-username).",
      };
    }
  }

  return { value: trimmed, error: null };
}

function validateIntegerField(field, rawValue) {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { value: null, error: null };
  }

  if (!INTEGER_DIGITS_REGEX.test(trimmed)) {
    return {
      value: null,
      error: "Must be a whole number (no decimals or letters).",
    };
  }

  const numeric = Number(trimmed);
  if (!Number.isInteger(numeric)) {
    return { value: null, error: "Must be a valid whole number." };
  }

  if (field === "graduationYear") {
    const maxYear = new Date().getUTCFullYear() + 10;
    if (numeric < MIN_GRADUATION_YEAR || numeric > maxYear) {
      return {
        value: null,
        error: `Must be between ${MIN_GRADUATION_YEAR} and ${maxYear}.`,
      };
    }
  }

  if (field === "yearsOfExperience") {
    if (numeric < 0 || numeric > MAX_YEARS_OF_EXPERIENCE) {
      return {
        value: null,
        error: `Must be between 0 and ${MAX_YEARS_OF_EXPERIENCE}.`,
      };
    }
  }

  return { value: numeric, error: null };
}

function validateAndBuildPayload(form) {
  const errors = {};
  const payload = {};

  for (const [field, maxLength] of Object.entries(MAX_LENGTHS)) {
    const trimmed = form[field].trim();
    if (!trimmed) {
      payload[field] = null;
      continue;
    }

    if (trimmed.length > maxLength) {
      errors[field] = `Must not exceed ${maxLength} characters.`;
      continue;
    }

    if (field === "phone") {
      if (!PHONE_FORMAT_REGEX.test(trimmed)) {
        errors.phone =
          "Use only digits, +, spaces, hyphens, parentheses, or dots.";
        continue;
      }
      const digitCount = trimmed.replace(/\D/g, "").length;
      if (digitCount < 7 || digitCount > 15) {
        errors.phone = "Phone number must contain between 7 and 15 digits.";
        continue;
      }
    }

    payload[field] = trimmed;
  }

  for (const field of ["graduationYear", "yearsOfExperience"]) {
    const result = validateIntegerField(field, form[field]);
    if (result.error) {
      errors[field] = result.error;
    } else {
      payload[field] = result.value;
    }
  }

  for (const field of ["linkedinUrl", "githubUrl"]) {
    const result = validateUrlField(field, form[field]);
    if (result.error) {
      errors[field] = result.error;
    } else {
      payload[field] = result.value;
    }
  }

  return { payload, errors };
}

/* Icons */
function UserIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="8" r="3.8" />
      <path d="M5 19.5c1.6-3.2 4.2-4.7 7-4.7s5.4 1.5 7 4.7" strokeLinecap="round" />
    </svg>
  );
}

function IdCardIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6.5 15.5c.6-1.2 1.5-1.8 2.5-1.8s1.9.6 2.5 1.8M14.5 10h3.5M14.5 13.5h2.5" strokeLinecap="round" />
    </svg>
  );
}

function GraduationCapIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M3 9.5 12 5l9 4.5-9 4.5-9-4.5z" strokeLinejoin="round" />
      <path d="M7 11.7V16c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5v-4.3M21 9.5V15" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TargetIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function LinkIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5" strokeLinecap="round" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" strokeLinecap="round" />
    </svg>
  );
}

function FileTextIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M7 3h7l5 5v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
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

function SaveIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M5 4h11l3 3v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" strokeLinejoin="round" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ClockIcon({ className = "h-3.5 w-3.5" }) {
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

function SparkleIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.5l-1.9-5.4L5 10.2l5.1-1.9L12 3z" strokeLinejoin="round" />
    </svg>
  );
}

function FieldError({ message }) {
  if (!message) {
    return null;
  }
  return (
    <p role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs text-rose-300">
      <AlertCircleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  );
}

function SectionCard({
  title,
  description,
  icon,
  iconWrapClass,
  topBarClass,
  badge,
  children,
}) {
  return (
    <section className="group relative w-full min-w-0 overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#101936]/90 to-[#0c1228]/95 shadow-lg shadow-black/25 transition-colors duration-200 hover:border-indigo-400/30">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r opacity-65 transition-opacity duration-200 group-hover:opacity-100 ${topBarClass}`}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-400/10 px-5 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${iconWrapClass}`}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-semibold tracking-tight text-slate-50">
              {title}
            </h3>
            {description && (
              <p className="mt-0.5 text-xs text-slate-400">{description}</p>
            )}
          </div>
        </div>
        {badge}
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

function TextInput({
  id,
  label,
  value,
  onChange,
  error,
  placeholder,
  disabled,
  inputMode,
  type = "text",
  helper,
}) {
  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
      >
        {label}
      </label>
      <input
        id={id}
        name={id}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        className={`mt-2 w-full rounded-xl border bg-[#080e20]/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
          error
            ? "border-rose-500/60 focus:border-rose-400 focus:ring-rose-500/25"
            : "border-indigo-400/20 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#0a1228] focus:ring-blue-500/25"
        }`}
      />
      {helper && !error && (
        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
          {helper}
        </p>
      )}
      <FieldError message={error} />
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div
      className="mx-auto w-full min-w-0 max-w-5xl space-y-6"
      aria-busy="true"
      aria-label="Loading your profile"
    >
      <div className="h-40 animate-pulse rounded-3xl border border-indigo-400/15 bg-gradient-to-br from-[#10193a]/80 to-[#1e1645]/70" />
      <div className="h-36 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80" />
      <div className="h-56 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80" />
      <div className="h-56 animate-pulse rounded-2xl border border-indigo-400/10 bg-[#0f1733]/80" />
    </div>
  );
}

export default function ProfilePage() {
  const [accountUser, setAccountUser] = useState(null);
  const [hasProfile, setHasProfile] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM }));
  const [fieldErrors, setFieldErrors] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const maxGraduationYear = new Date().getUTCFullYear() + 10;

  const fetchProfile = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");

    try {
      const data = await getProfile();
      setAccountUser(data?.user ?? null);
      setHasProfile(Boolean(data?.profile));
      setUpdatedAt(data?.profile?.updatedAt ?? null);
      setForm(profileToForm(data?.profile ?? null));
    } catch (error) {
      setLoadError(
        error?.status >= 500
          ? "Unable to load your profile right now. Please try again."
          : error?.message || "Unable to load your profile right now."
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  function handleFieldChange(field) {
    return (event) => {
      const nextValue = event.target.value;
      setForm((prev) => ({ ...prev, [field]: nextValue }));
      if (fieldErrors[field]) {
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next[field];
          return next;
        });
      }
      if (feedback) {
        setFeedback(null);
      }
    };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSaving) {
      return;
    }

    setFeedback(null);
    const { payload, errors } = validateAndBuildPayload(form);

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFeedback({
        type: "error",
        message: "Please fix the highlighted fields before saving.",
      });
      return;
    }

    setFieldErrors({});
    setIsSaving(true);

    try {
      const data = await updateProfile(payload);
      const savedProfile = data?.profile ?? null;
      setHasProfile(Boolean(savedProfile));
      setUpdatedAt(savedProfile?.updatedAt ?? null);
      setForm(profileToForm(savedProfile));
      setFeedback({
        type: "success",
        message: "Profile saved successfully.",
      });
    } catch (error) {
      setFeedback({
        type: "error",
        message:
          error?.status >= 500
            ? "Unable to save your profile right now. Please try again."
            : error?.message || "Unable to save your profile right now.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return <ProfileSkeleton />;
  }

  if (loadError) {
    return (
      <div className="mx-auto w-full min-w-0 max-w-5xl">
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
            onClick={fetchProfile}
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25"
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const formattedUpdated = formatUpdatedAt(updatedAt);
  const bioLength = form.bio.length;
  const bioOverLimit = bioLength > MAX_LENGTHS.bio;
  const bioPercent = Math.min(100, Math.round((bioLength / MAX_LENGTHS.bio) * 100));

  // Real completion count across the 12 actual editable profile fields.
  const completedCount = PROFILE_FIELD_KEYS.filter(
    (key) => form[key].trim().length > 0
  ).length;
  const totalFields = PROFILE_FIELD_KEYS.length;
  const completionPercent = Math.round((completedCount / totalFields) * 100);
  const initials = getInitials(accountUser?.fullName, accountUser?.email);

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6 lg:space-y-7">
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

        <div className="relative flex min-w-0 flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-indigo-300/30 bg-gradient-to-br from-blue-600/80 via-indigo-600/80 to-violet-600/80 text-xl font-bold tracking-tight text-white shadow-lg shadow-indigo-950/60">
              {initials}
            </div>

            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-300/25 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-100 backdrop-blur">
                <SparkleIcon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                <span>Career Profile</span>
              </div>

              <h2 className="mt-3 break-words text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {accountUser?.fullName ? (
                  <>
                    {accountUser.fullName}
                  </>
                ) : (
                  <>
                    Your{" "}
                    <span className="bg-gradient-to-r from-sky-300 via-blue-300 to-violet-300 bg-clip-text text-transparent">
                      Profile
                    </span>
                  </>
                )}
              </h2>

              <p className="mt-1.5 text-sm leading-relaxed text-indigo-100/75">
                Keep your personal details, education, experience, links, and
                career goals up to date.
              </p>

              {formattedUpdated && (
                <p className="mt-2.5 inline-flex items-center gap-1.5 text-xs text-indigo-200/70">
                  <ClockIcon className="h-3.5 w-3.5 shrink-0 text-blue-300" />
                  <span>Last updated {formattedUpdated}</span>
                </p>
              )}
            </div>
          </div>

          {/* Real field completion meter */}
          <div className="w-full min-w-0 rounded-2xl border border-indigo-300/20 bg-slate-950/40 p-4 backdrop-blur xl:w-64 xl:shrink-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-indigo-100/80">
                Profile fields filled
              </span>
              <span className="font-semibold text-sky-300 tabular-nums">
                {completionPercent}%
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-400 to-violet-500 transition-all duration-500"
                style={{ width: `${completionPercent}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-indigo-200/65 tabular-nums">
              {completedCount} of {totalFields} optional fields completed
            </p>
          </div>
        </div>
      </section>

      {/* First-time setup message */}
      {!hasProfile && (
        <div className="flex items-start gap-3 rounded-2xl border border-blue-400/30 bg-gradient-to-r from-blue-500/12 to-indigo-500/10 px-5 py-4 text-sm text-blue-100 shadow-md shadow-black/20">
          <SparkleIcon className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />
          <p className="min-w-0 break-words leading-relaxed">
            You have not saved a profile yet. Fill in any optional details below
            and click <span className="font-semibold text-white">Save Profile</span>{" "}
            to get started.
          </p>
        </div>
      )}

      {/* Read-only account info */}
      <SectionCard
        title="Account Information"
        description="Managed by your CareerPilot AI login account."
        icon={<UserIcon className="h-4.5 w-4.5" />}
        iconWrapClass="border-blue-400/30 bg-blue-500/15 text-blue-300"
        topBarClass="from-transparent via-blue-400/60 to-transparent"
        badge={
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-800/70 px-2.5 py-1 text-[11px] font-medium text-slate-300">
            <LockIcon className="h-3 w-3" />
            Read-only
          </span>
        }
      >
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-indigo-400/15 bg-[#080e20]/80 px-4 py-3.5">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-indigo-200/65">
              Full Name
            </dt>
            <dd className="mt-1.5 break-words text-sm font-medium text-slate-100">
              {accountUser?.fullName || "—"}
            </dd>
          </div>
          <div className="min-w-0 rounded-xl border border-indigo-400/15 bg-[#080e20]/80 px-4 py-3.5">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-indigo-200/65">
              Email Address
            </dt>
            <dd className="mt-1.5 truncate text-sm font-medium text-slate-100">
              {accountUser?.email || "—"}
            </dd>
          </div>
        </dl>
      </SectionCard>

      {/* Feedback */}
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
          <span className="min-w-0 flex-1 break-words font-medium">
            {feedback.message}
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        {/* Personal Information */}
        <SectionCard
          title="Personal Information"
          description="Your headline and contact details."
          icon={<IdCardIcon className="h-4.5 w-4.5" />}
          iconWrapClass="border-indigo-400/30 bg-indigo-500/15 text-indigo-300"
          topBarClass="from-transparent via-indigo-400/60 to-transparent"
        >
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
              <TextInput
                id="headline"
                label="Headline"
                value={form.headline}
                onChange={handleFieldChange("headline")}
                error={fieldErrors.headline}
                placeholder="Final-year Computer Science student"
                disabled={isSaving}
                helper="Up to 120 characters."
              />
            </div>
            <TextInput
              id="phone"
              label="Phone"
              type="tel"
              value={form.phone}
              onChange={handleFieldChange("phone")}
              error={fieldErrors.phone}
              placeholder="+91 98765 43210"
              disabled={isSaving}
              helper="7–15 digits. Allows +, spaces, hyphens, parentheses, and dots."
            />
            <TextInput
              id="location"
              label="Location"
              value={form.location}
              onChange={handleFieldChange("location")}
              error={fieldErrors.location}
              placeholder="Pune, India"
              disabled={isSaving}
              helper="Up to 100 characters."
            />
          </div>
        </SectionCard>

        {/* Education */}
        <SectionCard
          title="Education"
          description="Your academic background and graduation timeline."
          icon={<GraduationCapIcon className="h-4.5 w-4.5" />}
          iconWrapClass="border-sky-400/30 bg-sky-500/15 text-sky-300"
          topBarClass="from-transparent via-sky-400/60 to-transparent"
        >
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <TextInput
              id="educationLevel"
              label="Education Level"
              value={form.educationLevel}
              onChange={handleFieldChange("educationLevel")}
              error={fieldErrors.educationLevel}
              placeholder="Undergraduate"
              disabled={isSaving}
            />
            <TextInput
              id="graduationYear"
              label="Graduation Year"
              inputMode="numeric"
              value={form.graduationYear}
              onChange={handleFieldChange("graduationYear")}
              error={fieldErrors.graduationYear}
              placeholder="2027"
              disabled={isSaving}
              helper={`Whole year between ${MIN_GRADUATION_YEAR} and ${maxGraduationYear}.`}
            />
            <TextInput
              id="college"
              label="College / University"
              value={form.college}
              onChange={handleFieldChange("college")}
              error={fieldErrors.college}
              placeholder="Institute of Technology"
              disabled={isSaving}
            />
            <TextInput
              id="degree"
              label="Degree"
              value={form.degree}
              onChange={handleFieldChange("degree")}
              error={fieldErrors.degree}
              placeholder="B.Tech in Computer Science"
              disabled={isSaving}
            />
          </div>
        </SectionCard>

        {/* Career Goals & Experience */}
        <SectionCard
          title="Career Goals & Experience"
          description="Target role used as the default for AI Resume Analysis and your experience level."
          icon={<TargetIcon className="h-4.5 w-4.5" />}
          iconWrapClass="border-violet-400/30 bg-violet-500/15 text-violet-300"
          topBarClass="from-transparent via-violet-400/65 to-transparent"
        >
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <TextInput
              id="targetRole"
              label="Target Role"
              value={form.targetRole}
              onChange={handleFieldChange("targetRole")}
              error={fieldErrors.targetRole}
              placeholder="Backend Developer"
              disabled={isSaving}
              helper="Used as the default target role during AI Resume Analysis. You can override it for an individual analysis."
            />
            <TextInput
              id="yearsOfExperience"
              label="Years of Experience"
              inputMode="numeric"
              value={form.yearsOfExperience}
              onChange={handleFieldChange("yearsOfExperience")}
              error={fieldErrors.yearsOfExperience}
              placeholder="0"
              disabled={isSaving}
              helper={`Whole number between 0 and ${MAX_YEARS_OF_EXPERIENCE}.`}
            />
          </div>
        </SectionCard>

        {/* Professional Links */}
        <SectionCard
          title="Professional Links"
          description="Connect your LinkedIn and GitHub profiles."
          icon={<LinkIcon className="h-4.5 w-4.5" />}
          iconWrapClass="border-cyan-400/30 bg-cyan-500/15 text-cyan-300"
          topBarClass="from-transparent via-cyan-400/60 to-transparent"
        >
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <TextInput
              id="linkedinUrl"
              label="LinkedIn URL"
              type="url"
              value={form.linkedinUrl}
              onChange={handleFieldChange("linkedinUrl")}
              error={fieldErrors.linkedinUrl}
              placeholder="https://www.linkedin.com/in/your-name"
              disabled={isSaving}
              helper="Example: https://www.linkedin.com/in/your-name"
            />
            <TextInput
              id="githubUrl"
              label="GitHub URL"
              type="url"
              value={form.githubUrl}
              onChange={handleFieldChange("githubUrl")}
              error={fieldErrors.githubUrl}
              placeholder="https://github.com/your-username"
              disabled={isSaving}
              helper="Example: https://github.com/your-username"
            />
          </div>
        </SectionCard>

        {/* About Me */}
        <SectionCard
          title="About Me"
          description="A short summary of your background, strengths, and career interests."
          icon={<FileTextIcon className="h-4.5 w-4.5" />}
          iconWrapClass="border-purple-400/30 bg-purple-500/15 text-purple-300"
          topBarClass="from-transparent via-purple-400/60 to-transparent"
          badge={
            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                bioOverLimit
                  ? "border-rose-400/40 bg-rose-500/15 text-rose-200"
                  : "border-indigo-400/20 bg-indigo-500/10 text-indigo-200"
              }`}
            >
              {bioLength} / {MAX_LENGTHS.bio}
            </span>
          }
        >
          <label htmlFor="bio" className="sr-only">
            About Me
          </label>
          <textarea
            id="bio"
            name="bio"
            rows={5}
            value={form.bio}
            onChange={handleFieldChange("bio")}
            disabled={isSaving}
            placeholder="Write a brief summary of your background, strengths, and career interests."
            aria-invalid={Boolean(fieldErrors.bio)}
            className={`w-full resize-y rounded-xl border bg-[#080e20]/90 px-4 py-3 text-sm leading-relaxed text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
              fieldErrors.bio
                ? "border-rose-500/60 focus:border-rose-400 focus:ring-rose-500/25"
                : "border-indigo-400/20 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#0a1228] focus:ring-blue-500/25"
            }`}
          />
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-slate-800/90" aria-hidden="true">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                bioOverLimit
                  ? "bg-rose-500"
                  : "bg-gradient-to-r from-blue-500 to-violet-500"
              }`}
              style={{ width: `${bioPercent}%` }}
            />
          </div>
          <FieldError message={fieldErrors.bio} />
        </SectionCard>

        {/* Save action bar */}
        <div className="flex flex-col gap-4 rounded-2xl border border-indigo-400/20 bg-gradient-to-r from-[#101936]/95 to-[#18153d]/95 px-5 py-4 shadow-xl shadow-black/25 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium text-slate-100">
              Ready to save your changes?
            </p>
            <p className="text-xs text-slate-400">
              Blank optional fields are cleared when saved.
            </p>
          </div>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-900/50 transition-all duration-200 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 hover:shadow-violet-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            {isSaving ? (
              <span
                className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                aria-hidden="true"
              />
            ) : (
              <SaveIcon className="h-4 w-4 shrink-0" />
            )}
            {isSaving ? "Saving..." : "Save Profile"}
          </button>
        </div>
      </form>
    </div>
  );
}
