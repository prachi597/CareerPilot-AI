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

export default function AuthPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isRegister = mode === "register";

  function switchMode(nextMode) {
    setMode(nextMode);
    setErrorMessage("");
    setSuccessMessage("");
    setPassword("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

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
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-12 px-6 py-12 lg:grid-cols-2 lg:px-10">
        {/* Left brand panel */}
        <div className="hidden lg:block">
          <div className="inline-flex items-center gap-3 rounded-full border border-slate-800 bg-slate-900/80 px-4 py-1.5 text-xs font-medium tracking-wide text-blue-400">
            <span className="h-2 w-2 rounded-full bg-blue-400" />
            CareerPilot AI
          </div>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-slate-50">
            Your workspace for resume clarity and placement readiness.
          </h1>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-slate-400">
            Sign in to manage your profile, upload PDF resumes, and run
            AI-powered analysis grounded only in your real saved documents.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <p className="text-sm font-medium text-slate-200">
                Session Security
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Access tokens stay in memory only, backed by HttpOnly refresh
                cookies.
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <p className="text-sm font-medium text-slate-200">
                Private Documents
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Every profile, resume, and analysis is scoped strictly to your
                account.
              </p>
            </div>
          </div>
        </div>

        {/* Auth card */}
        <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-8 shadow-2xl shadow-black/40 backdrop-blur">
          <div className="mb-6 lg:hidden">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-blue-400">
              <span className="h-2 w-2 rounded-full bg-blue-400" />
              CareerPilot AI
            </span>
          </div>

          <h2 className="text-2xl font-semibold text-slate-50">
            {isRegister ? "Create your account" : "Welcome back"}
          </h2>
          <p className="mt-1.5 text-sm text-slate-400">
            {isRegister
              ? "Register to start building your career workspace."
              : "Sign in to continue to your dashboard."}
          </p>

          {/* Mode switch */}
          <div
            className="mt-6 grid grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-slate-950/70 p-1"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isRegister}
              onClick={() => switchMode("login")}
              disabled={isSubmitting}
              className={`rounded-md px-3 py-2 text-sm font-medium transition ${
                !isRegister
                  ? "bg-blue-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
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
              className={`rounded-md px-3 py-2 text-sm font-medium transition ${
                isRegister
                  ? "bg-blue-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Create account
            </button>
          </div>

          {successMessage && (
            <div
              role="status"
              className="mt-5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
            >
              {successMessage}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mt-5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {isRegister && (
              <div>
                <label
                  htmlFor="auth-full-name"
                  className="block text-sm font-medium text-slate-300"
                >
                  Full name
                </label>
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
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-sm font-medium text-slate-300"
              >
                Email address
              </label>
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
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-sm font-medium text-slate-300"
              >
                Password
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                autoComplete={isRegister ? "new-password" : "current-password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isRegister ? "At least 8 characters" : "Enter your password"}
                disabled={isSubmitting}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60"
              />
              {isRegister && (
                <p className="mt-1.5 text-xs text-slate-400">
                  Minimum 8 characters with uppercase, lowercase, and a number
                  (special characters optional).
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting && (
                <span
                  className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                  aria-hidden="true"
                />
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
        </div>
      </div>
    </div>
  );
}
