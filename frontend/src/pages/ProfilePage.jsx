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

function FieldError({ message }) {
  if (!message) {
    return null;
  }
  return (
    <p role="alert" className="mt-1.5 text-xs text-red-300">
      {message}
    </p>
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
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-300">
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
        className={`mt-1.5 w-full rounded-lg border bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition focus:outline-none focus:ring-2 disabled:opacity-60 ${
          error
            ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/25"
            : "border-slate-700 focus:border-blue-500 focus:ring-blue-500/30"
        }`}
      />
      {helper && !error && (
        <p className="mt-1.5 text-xs text-slate-400">{helper}</p>
      )}
      <FieldError message={error} />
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
    return (
      <div className="mx-auto flex max-w-4xl items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50 py-16">
        <div className="flex flex-col items-center gap-3">
          <span
            className="h-7 w-7 animate-spin rounded-full border-2 border-slate-700 border-t-blue-500"
            aria-hidden="true"
          />
          <p className="text-sm text-slate-400">Loading your profile...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-4xl">
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center"
        >
          <p className="text-sm text-red-200">{loadError}</p>
          <button
            type="button"
            onClick={fetchProfile}
            className="mt-4 rounded-lg border border-red-400/40 bg-red-500/15 px-4 py-2 text-sm font-medium text-red-100 transition hover:bg-red-500/25"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const formattedUpdated = formatUpdatedAt(updatedAt);
  const bioLength = form.bio.length;
  const bioOverLimit = bioLength > MAX_LENGTHS.bio;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-slate-50">Profile</h2>
            <p className="mt-1 text-sm text-slate-400">
              Keep your education, links, and career goals up to date.
            </p>
          </div>
          {formattedUpdated && (
            <p className="text-xs text-slate-400">
              Last updated: {formattedUpdated}
            </p>
          )}
        </div>
      </section>

      {/* First-time setup message */}
      {!hasProfile && (
        <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 px-5 py-4 text-sm text-blue-200">
          You have not saved a profile yet. Fill in any optional details below
          and click Save Profile to get started.
        </div>
      )}

      {/* Read-only account info */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-100">
            Account Information
          </h3>
          <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs text-slate-400">
            Read-only
          </span>
        </div>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3">
            <dt className="text-xs font-medium text-slate-400">Full Name</dt>
            <dd className="mt-1 text-sm text-slate-100">
              {accountUser?.fullName || "—"}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3">
            <dt className="text-xs font-medium text-slate-400">Email</dt>
            <dd className="mt-1 text-sm text-slate-100">
              {accountUser?.email || "—"}
            </dd>
          </div>
        </dl>
      </section>

      {/* Feedback */}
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

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        {/* Personal Information */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h3 className="text-base font-semibold text-slate-100">
            Personal Information
          </h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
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
        </section>

        {/* Education */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h3 className="text-base font-semibold text-slate-100">Education</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
        </section>

        {/* Career Goals */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h3 className="text-base font-semibold text-slate-100">
            Career Goals
          </h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
        </section>

        {/* Professional Links */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h3 className="text-base font-semibold text-slate-100">
            Professional Links
          </h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
        </section>

        {/* About Me */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="bio"
              className="text-base font-semibold text-slate-100"
            >
              About Me
            </label>
            <span
              className={`text-xs ${
                bioOverLimit ? "text-red-300" : "text-slate-400"
              }`}
            >
              {bioLength} / {MAX_LENGTHS.bio}
            </span>
          </div>
          <textarea
            id="bio"
            name="bio"
            rows={5}
            value={form.bio}
            onChange={handleFieldChange("bio")}
            disabled={isSaving}
            placeholder="Write a brief summary of your background, strengths, and career interests."
            aria-invalid={Boolean(fieldErrors.bio)}
            className={`mt-3 w-full resize-y rounded-lg border bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition focus:outline-none focus:ring-2 disabled:opacity-60 ${
              fieldErrors.bio
                ? "border-red-500/60 focus:border-red-500 focus:ring-red-500/25"
                : "border-slate-700 focus:border-blue-500 focus:ring-blue-500/30"
            }`}
          />
          <FieldError message={fieldErrors.bio} />
        </section>

        {/* Save button */}
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 px-6 py-4">
          <p className="text-xs text-slate-400">
            Blank optional fields are cleared when saved.
          </p>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving && (
              <span
                className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                aria-hidden="true"
              />
            )}
            {isSaving ? "Saving..." : "Save Profile"}
          </button>
        </div>
      </form>
    </div>
  );
}
