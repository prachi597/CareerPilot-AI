import { useState } from "react";
import { useAuth } from "../context/AuthContext";

const EMAIL_LOCAL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
const EMAIL_DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const utf8Encoder = new TextEncoder();

function isValidEmail(rawEmail) {
  const email = rawEmail.trim().toLowerCase();
  if (!email || email.length > 254) {
    return false;
  }

  const parts = email.split("@");
  if (parts.length !== 2) {
    return false;
  }

  const [localPart, domain] = parts;
  if (!localPart || !domain || localPart.length > 64) {
    return false;
  }

  if (
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    localPart.includes("..") ||
    !EMAIL_LOCAL_REGEX.test(localPart)
  ) {
    return false;
  }

  const labels = domain.split(".");
  if (labels.length < 2) {
    return false;
  }

  const tld = labels[labels.length - 1];
  if (tld.length < 2 || !/^[a-z]+$/i.test(tld)) {
    return false;
  }

  return labels.every((label) => EMAIL_DOMAIN_LABEL_REGEX.test(label));
}

function validateForm(mode, { fullName, email, password }) {
  const trimmedEmail = email.trim().toLowerCase();

  if (mode === "register") {
    const trimmedName = fullName.trim();
    if (!trimmedName || !trimmedEmail || !password.trim()) {
      return "Full name, email, and password are required.";
    }
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      return "Full name must be between 2 and 100 characters.";
    }
    if (!isValidEmail(trimmedEmail)) {
      return "Please enter a valid email address.";
    }
    if (password.length < 8) {
      return "Password must be at least 8 characters long.";
    }
    if (utf8Encoder.encode(password).length > 72) {
      return "Password must not exceed 72 bytes.";
    }
    if (
      !/[a-z]/.test(password) ||
      !/[A-Z]/.test(password) ||
      !/[0-9]/.test(password)
    ) {
      return "Password must include at least one uppercase letter, one lowercase letter, and one number.";
    }
    return null;
  }

  if (!trimmedEmail || !password.trim()) {
    return "Email and password are required.";
  }
  if (!isValidEmail(trimmedEmail)) {
    return "Please enter a valid email address.";
  }
  if (password.length > 128) {
    return "Password must not exceed 128 characters.";
  }
  return null;
}

function BrandMark({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.5 14.3 8.2 20 10.5l-5.7 2.3L12 18.5l-2.3-5.7L4 10.5l5.7-2.3L12 2.5Z"
        fill="currentColor"
      />
      <path
        d="M18.5 16 19.3 18.1 21.4 18.9l-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8.8-2.1Z"
        fill="currentColor"
        opacity="0.8"
      />
    </svg>
  );
}

function ShieldIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 3l7 3v5c0 5-3.1 8.5-7 10-3.9-1.5-7-5-7-10V6l7-3z" strokeLinejoin="round" />
      <path d="m9 12 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FileTextIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M7 3h7l5 5v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
    </svg>
  );
}

function AnalyticsIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 19V5M4 19h16" strokeLinecap="round" />
      <path d="m8 15 3.5-4 3 2.5L20 7" strokeLinecap="round" strokeLinejoin="round" />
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

function MailIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LockIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" strokeLinecap="round" />
    </svg>
  );
}

function EyeIcon({ open, className = "h-4 w-4" }) {
  if (open) {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" />
        <circle cx="12" cy="12" r="2.8" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M3 3l18 18" strokeLinecap="round" />
      <path d="M10.6 5.6A10.6 10.6 0 0 1 12 5.5c6.4 0 10 6.5 10 6.5a17 17 0 0 1-3.1 4M6.7 6.7C4.2 8.4 2 12 2 12s3.6 6.5 10 6.5a10 10 0 0 0 5.3-1.5" strokeLinecap="round" strokeLinejoin="round" />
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

const FEATURES = [
  {
    title: "Session Security",
    description:
      "In-memory access tokens paired with HttpOnly rotated refresh cookies.",
    icon: ShieldIcon,
    iconClass: "border-emerald-400/30 bg-emerald-500/12 text-emerald-300",
  },
  {
    title: "Private PDF Resumes",
    description:
      "Validated 5 MB PDF uploads with isolated storage and text extraction.",
    icon: FileTextIcon,
    iconClass: "border-blue-400/30 bg-blue-500/12 text-blue-300",
  },
  {
    title: "AI Resume Analysis",
    description:
      "Structured scoring, strengths, weaknesses, and prioritized suggestions.",
    icon: AnalyticsIcon,
    iconClass: "border-violet-400/30 bg-violet-500/12 text-violet-300",
  },
  {
    title: "Profile Defaults",
    description:
      "Save education, links, and your target role directly to your workspace.",
    icon: UserIcon,
    iconClass: "border-sky-400/30 bg-sky-500/12 text-sky-300",
  },
];

export default function AuthPage() {
  const { login, register, logoutNotice, clearLogoutNotice } = useAuth();
  const [mode, setMode] = useState("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isRegister = mode === "register";

  function switchMode(nextMode) {
    setMode(nextMode);
    setErrorMessage("");
    setSuccessMessage("");
    clearLogoutNotice();
    setPassword("");
    setShowPassword(false);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    clearLogoutNotice();

    const validationError = validateForm(mode, { fullName, email, password });
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSubmitting(true);
    try {
      if (isRegister) {
        await register({
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
        });
        setPassword("");
        setFullName("");
        setShowPassword(false);
        setMode("login");
        setSuccessMessage(
          "Account created successfully. Please sign in with your email and password."
        );
      } else {
        await login({
          email: email.trim().toLowerCase(),
          password,
        });
      }
    } catch (error) {
      setErrorMessage(
        error?.message || "Authentication failed. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#060b1c] text-slate-100">
      {/* Background ambient glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -left-32 -top-32 h-[32rem] w-[32rem] rounded-full bg-blue-600/18 blur-3xl" />
        <div className="absolute -bottom-32 right-0 h-[34rem] w-[34rem] rounded-full bg-violet-600/20 blur-3xl" />
        <div
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              "radial-gradient(rgba(129, 140, 248, 0.25) 1px, transparent 1px)",
            backgroundSize: "28px 28px",
          }}
        />
      </div>

      <div className="relative mx-auto grid min-h-screen w-full max-w-7xl items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-10">
        {/* Left AI SaaS showcase panel */}
        <div className="hidden min-w-0 flex-col justify-center lg:col-span-6 lg:flex">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 text-white shadow-xl shadow-indigo-900/60 ring-1 ring-white/15">
              <BrandMark className="h-6 w-6" />
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight text-white">
                CareerPilot{" "}
                <span className="bg-gradient-to-r from-sky-300 to-violet-300 bg-clip-text text-transparent">
                  AI
                </span>
              </p>
              <p className="text-xs font-medium text-indigo-200/65">
                AI-Powered Career &amp; Placement Platform
              </p>
            </div>
          </div>

          <div className="mt-8 inline-flex w-fit items-center gap-2 rounded-full border border-indigo-300/25 bg-indigo-500/15 px-3.5 py-1 text-xs font-medium text-indigo-100 backdrop-blur">
            <BrandMark className="h-3.5 w-3.5 text-violet-300" />
            <span>Built for Resume Clarity</span>
          </div>

          <h1 className="mt-5 text-4xl font-bold leading-tight tracking-tight text-white xl:text-[2.75rem]">
            Elevate your resume with{" "}
            <span className="bg-gradient-to-r from-sky-300 via-blue-300 to-violet-300 bg-clip-text text-transparent">
              focused AI insights.
            </span>
          </h1>

          <p className="mt-4 max-w-lg text-base leading-relaxed text-indigo-100/75">
            Sign in to manage your career profile, upload private PDF resumes,
            extract text cleanly, and review structured AI feedback grounded
            only in your real documents.
          </p>

          <div className="mt-9 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#0f1838]/85 to-[#0b1128]/90 p-4 shadow-lg shadow-black/25 backdrop-blur transition-colors duration-200 hover:border-indigo-400/35"
                >
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-xl border ${feature.iconClass}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-slate-100">
                    {feature.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {feature.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right authentication card */}
        <div className="mx-auto w-full min-w-0 max-w-md lg:col-span-6 lg:max-w-lg">
          <div className="relative overflow-hidden rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-[#0f1838]/95 via-[#0d1430]/95 to-[#151238]/95 p-6 shadow-2xl shadow-black/50 backdrop-blur-xl sm:p-9">
            {/* Top accent hairline */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/60 to-violet-400/60"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-violet-500/15 blur-3xl"
            />

            {/* Mobile branding */}
            <div className="relative mb-6 flex items-center gap-3 lg:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-900/50 ring-1 ring-white/15">
                <BrandMark className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-white">
                  CareerPilot{" "}
                  <span className="bg-gradient-to-r from-sky-300 to-violet-300 bg-clip-text text-transparent">
                    AI
                  </span>
                </p>
                <p className="text-[11px] text-indigo-200/65">
                  AI Career Workspace
                </p>
              </div>
            </div>

            <div className="relative">
              <h2 className="text-2xl font-bold tracking-tight text-white sm:text-[1.7rem]">
                {isRegister ? "Create your account" : "Welcome back"}
              </h2>
              <p className="mt-1.5 text-sm text-indigo-100/65">
                {isRegister
                  ? "Register to start building your AI-powered career workspace."
                  : "Sign in to continue to your CareerPilot AI workspace."}
              </p>

              {/* Mode switch */}
              <div
                className="mt-6 grid grid-cols-2 gap-1.5 rounded-2xl border border-indigo-400/15 bg-[#070c1e]/90 p-1.5"
                role="tablist"
                aria-label="Authentication mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isRegister}
                  onClick={() => switchMode("login")}
                  disabled={isSubmitting}
                  className={`rounded-xl px-3 py-2 text-xs font-semibold transition-all duration-200 sm:text-sm ${
                    !isRegister
                      ? "bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-950/60"
                      : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isRegister}
                  onClick={() => switchMode("register")}
                  disabled={isSubmitting}
                  className={`rounded-xl px-3 py-2 text-xs font-semibold transition-all duration-200 sm:text-sm ${
                    isRegister
                      ? "bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-950/60"
                      : "text-slate-400 hover:text-slate-100"
                  }`}
                >
                  Create account
                </button>
              </div>

              {logoutNotice && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
                >
                  <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <span className="min-w-0 break-words">{logoutNotice}</span>
                </div>
              )}

              {successMessage && (
                <div
                  role="status"
                  className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
                >
                  <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  <span className="min-w-0 break-words">{successMessage}</span>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
                >
                  <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  <span className="min-w-0 break-words">{errorMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
                {isRegister && (
                  <div>
                    <label
                      htmlFor="auth-full-name"
                      className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                    >
                      Full name
                    </label>
                    <div className="relative mt-2">
                      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-indigo-300/60">
                        <UserIcon className="h-4 w-4" />
                      </span>
                      <input
                        id="auth-full-name"
                        name="fullName"
                        type="text"
                        autoComplete="name"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Priya Sharma"
                        disabled={isSubmitting}
                        className="w-full rounded-xl border border-indigo-400/20 bg-[#070c1e]/90 py-2.5 pl-10 pr-3.5 text-sm text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#091029] focus:outline-none focus:ring-2 focus:ring-blue-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                  >
                    Email address
                  </label>
                  <div className="relative mt-2">
                    <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-indigo-300/60">
                      <MailIcon className="h-4 w-4" />
                    </span>
                    <input
                      id="auth-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      disabled={isSubmitting}
                      className="w-full rounded-xl border border-indigo-400/20 bg-[#070c1e]/90 py-2.5 pl-10 pr-3.5 text-sm text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#091029] focus:outline-none focus:ring-2 focus:ring-blue-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold uppercase tracking-wider text-indigo-100/80"
                  >
                    Password
                  </label>
                  <div className="relative mt-2">
                    <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-indigo-300/60">
                      <LockIcon className="h-4 w-4" />
                    </span>
                    <input
                      id="auth-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={
                        isRegister ? "new-password" : "current-password"
                      }
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        isRegister
                          ? "At least 8 characters"
                          : "Enter your password"
                      }
                      disabled={isSubmitting}
                      className="w-full rounded-xl border border-indigo-400/20 bg-[#070c1e]/90 py-2.5 pl-10 pr-11 text-sm text-slate-100 placeholder-slate-500 shadow-inner shadow-black/20 transition-all duration-200 hover:border-indigo-400/35 focus:border-blue-400 focus:bg-[#091029] focus:outline-none focus:ring-2 focus:ring-blue-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      disabled={isSubmitting}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 transition hover:text-indigo-200 focus:outline-none disabled:opacity-50"
                    >
                      <EyeIcon open={showPassword} className="h-4 w-4" />
                    </button>
                  </div>
                  {isRegister && (
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                      Minimum 8 characters with uppercase, lowercase, and a
                      number (special characters optional).
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-900/50 transition-all duration-200 hover:from-blue-500 hover:via-indigo-500 hover:to-violet-500 hover:shadow-violet-800/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <span
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                      aria-hidden="true"
                    />
                  ) : (
                    <BrandMark className="h-4 w-4 shrink-0" />
                  )}
                  {isSubmitting
                    ? isRegister
                      ? "Creating account..."
                      : "Signing in..."
                    : isRegister
                      ? "Create account"
                      : "Sign in"}
                </button>
              </form>

              <div className="mt-6 border-t border-indigo-400/12 pt-5 text-center text-xs text-slate-400">
                {isRegister ? (
                  <>
                    Already have an account?{" "}
                    <button
                      type="button"
                      onClick={() => switchMode("login")}
                      disabled={isSubmitting}
                      className="font-semibold text-sky-300 transition hover:text-sky-200 disabled:opacity-50"
                    >
                      Sign in
                    </button>
                  </>
                ) : (
                  <>
                    New to CareerPilot AI?{" "}
                    <button
                      type="button"
                      onClick={() => switchMode("register")}
                      disabled={isSubmitting}
                      className="font-semibold text-sky-300 transition hover:text-sky-200 disabled:opacity-50"
                    >
                      Create an account
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
