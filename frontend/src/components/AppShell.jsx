import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import DashboardPage from "../pages/DashboardPage";
import ResumesPage from "../pages/ResumesPage";
import ProfilePage from "../pages/ProfilePage";
import AnalysisPage from "../pages/AnalysisPage";
import JobMatchingPage from "../pages/JobMatchingPage";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "profile", label: "Profile" },
  { id: "resumes", label: "My Resumes" },
  { id: "analysis", label: "Resume Analysis" },
  { id: "job-matching", label: "Job Matching" },
];

function getInitials(fullName, email) {
  const source = (fullName || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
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

function NavIcon({ id, className = "h-[18px] w-[18px]" }) {
  if (id === "dashboard") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
        <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
        <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
        <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
      </svg>
    );
  }
  if (id === "profile") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="12" cy="8" r="3.8" />
        <path d="M5 20c1.6-3.3 4.2-4.8 7-4.8s5.4 1.5 7 4.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "resumes") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M7 3h7l5 5v12.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20.5v-16A1.5 1.5 0 0 1 7.5 3Z" strokeLinejoin="round" />
        <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "job-matching") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="3" y="7" width="18" height="13" rx="2.5" />
        <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 19V5M4 19h16" strokeLinecap="round" />
      <path d="m8 14.5 3.4-3.8 2.9 2.3L19.5 7.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="19.5" cy="7.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function LogoutIcon({ className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SidebarToggleIcon({ collapsed, className = "h-4 w-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
      {collapsed ? (
        <path d="m13 10 2.5 2L13 14" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="m15.5 10-2.5 2 2.5 2" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export default function AppShell() {
  const { user, logout } = useAuth();
  const [activeNav, setActiveNav] = useState("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      // AuthContext clears session state in finally and records any server logout
      // failure as logoutNotice so AuthPage can display it after unmount.
      await logout();
    } finally {
      setIsLoggingOut(false);
    }
  }

  function handleSelectNav(id) {
    setActiveNav(id);
    setMobileMenuOpen(false);
  }

  const activeItem = NAV_ITEMS.find((item) => item.id === activeNav);
  const initials = getInitials(user?.fullName, user?.email);

  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-[#060b1c] text-slate-100 lg:flex">
      {/* Subtle ambient background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 right-0 h-[30rem] w-[30rem] rounded-full bg-violet-600/8 blur-3xl" />
        <div className="absolute bottom-0 left-1/4 h-[26rem] w-[26rem] rounded-full bg-blue-600/6 blur-3xl" />
      </div>

      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-[#030611]/75 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`z-40 flex h-[100dvh] shrink-0 flex-col overflow-hidden border-r border-indigo-400/15 bg-gradient-to-b from-[#0b122b] via-[#090f24] to-[#080d20] shadow-2xl shadow-black/40 transition-[transform,width] duration-200 max-lg:fixed max-lg:inset-y-0 max-lg:left-0 lg:sticky lg:top-0 lg:h-screen lg:self-start lg:translate-x-0 ${
          sidebarCollapsed ? "w-64 lg:w-20" : "w-64"
        } ${mobileMenuOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        {/* Top sheen line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/50 to-violet-400/50"
        />

        {/* Brand header */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-indigo-400/12 px-4 ${
            sidebarCollapsed ? "lg:justify-center lg:px-0" : "justify-between gap-2"
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectNav("dashboard")}
            className="flex min-w-0 items-center gap-3 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60"
            aria-label="CareerPilot AI Dashboard"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-900/60 ring-1 ring-white/15">
              <BrandMark className="h-5 w-5" />
            </div>
            <div className={`min-w-0 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
              <p className="truncate text-sm font-bold tracking-tight text-white">
                CareerPilot{" "}
                <span className="bg-gradient-to-r from-sky-300 to-violet-300 bg-clip-text text-transparent">
                  AI
                </span>
              </p>
              <p className="truncate text-[11px] font-medium text-indigo-200/55">
                Career Workspace
              </p>
            </div>
          </button>

          {/* Close button on mobile */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-lg border border-indigo-400/20 p-1.5 text-slate-400 transition hover:bg-indigo-500/15 hover:text-white lg:hidden"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Navigation */}
        <nav
          className={`min-h-0 flex-1 overflow-y-auto p-3 ${
            sidebarCollapsed ? "lg:px-2.5" : ""
          }`}
          aria-label="Main navigation"
        >
          <p
            className={`mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-200/45 ${
              sidebarCollapsed ? "lg:hidden" : ""
            }`}
          >
            Workspace
          </p>

          <div className="space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const isActive = item.id === activeNav;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectNav(item.id)}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={item.label}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`group relative flex w-full items-center rounded-xl text-sm font-medium transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 ${
                    sidebarCollapsed
                      ? "gap-3 px-3.5 py-2.5 lg:justify-center lg:px-0 lg:py-2.5"
                      : "gap-3 px-3.5 py-2.5"
                  } ${
                    isActive
                      ? "bg-gradient-to-r from-blue-600/25 via-indigo-600/20 to-violet-600/20 text-white shadow-md shadow-indigo-950/40 ring-1 ring-inset ring-indigo-400/35"
                      : "text-slate-400 hover:bg-indigo-500/10 hover:text-slate-100"
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-gradient-to-b from-sky-400 via-blue-400 to-violet-400"
                    />
                  )}
                  <NavIcon
                    id={item.id}
                    className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                      isActive
                        ? "text-sky-300"
                        : "text-slate-400 group-hover:text-indigo-200"
                    }`}
                  />
                  <span
                    className={`truncate ${
                      sidebarCollapsed ? "lg:hidden" : ""
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* User footer */}
        <div
          className={`mt-auto shrink-0 border-t border-indigo-400/12 p-3.5 ${
            sidebarCollapsed ? "lg:px-2.5" : ""
          }`}
        >
          <div
            className={`mb-3 flex items-center rounded-xl border border-indigo-400/15 bg-[#070c1e]/80 p-2.5 ${
              sidebarCollapsed ? "gap-3 lg:justify-center lg:p-2" : "gap-3"
            }`}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600/80 to-violet-600/80 text-xs font-bold text-white shadow-inner ring-1 ring-white/10">
              {initials}
            </div>
            <div
              className={`min-w-0 flex-1 ${sidebarCollapsed ? "lg:hidden" : ""}`}
            >
              <p className="truncate text-xs font-semibold text-slate-100">
                {user?.fullName || "Authenticated User"}
              </p>
              <p className="truncate text-[11px] text-indigo-200/55">
                {user?.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            title={sidebarCollapsed ? "Sign out" : undefined}
            aria-label={isLoggingOut ? "Signing out" : "Sign out"}
            className={`inline-flex w-full items-center justify-center rounded-xl border border-indigo-400/20 bg-indigo-500/10 py-2 text-xs font-semibold text-indigo-100 transition-all duration-200 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 disabled:cursor-not-allowed disabled:opacity-60 ${
              sidebarCollapsed ? "gap-2 px-3 lg:px-0" : "gap-2 px-3"
            }`}
          >
            {isLoggingOut ? (
              <span
                className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-indigo-200/30 border-t-indigo-100"
                aria-hidden="true"
              />
            ) : (
              <LogoutIcon className="h-4 w-4 shrink-0" />
            )}
            <span className={sidebarCollapsed ? "lg:hidden" : ""}>
              {isLoggingOut ? "Signing out..." : "Sign out"}
            </span>
          </button>
        </div>
      </aside>

      {/* Main area */}
      <div className="relative z-10 flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 min-w-0 items-center justify-between gap-4 border-b border-indigo-400/12 bg-[#080e22]/80 px-4 backdrop-blur-xl lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            {/* Mobile menu toggle */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="shrink-0 rounded-xl border border-indigo-400/20 bg-indigo-500/10 p-2 text-indigo-100 transition hover:bg-indigo-500/20 lg:hidden"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
              </svg>
            </button>

            {/* Desktop collapse toggle */}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden shrink-0 rounded-xl border border-indigo-400/15 bg-indigo-500/8 p-2 text-indigo-200/80 transition hover:border-indigo-400/35 hover:bg-indigo-500/15 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 lg:inline-flex"
            >
              <SidebarToggleIcon collapsed={sidebarCollapsed} />
            </button>

            <div className="flex min-w-0 items-center gap-2.5">
              <span className="hidden h-2 w-2 shrink-0 rounded-full bg-gradient-to-r from-sky-400 to-violet-400 sm:inline-block" aria-hidden="true" />
              <h1 className="truncate text-base font-semibold tracking-tight text-slate-50">
                {activeItem?.label}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleSelectNav("profile")}
            className="flex min-w-0 max-w-[16rem] items-center gap-2.5 rounded-full border border-indigo-400/20 bg-indigo-500/10 py-1 pl-1 pr-3 text-left transition hover:border-indigo-400/40 hover:bg-indigo-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 sm:max-w-[20rem] md:max-w-[24rem]"
            aria-label="Open profile"
          >
            <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-[11px] font-bold text-white ring-1 ring-white/15">
              {initials}
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#080e22] bg-emerald-400"
              />
            </div>
            <div className="hidden min-w-0 sm:block">
              <p className="truncate text-xs font-semibold leading-tight text-slate-100">
                {user?.fullName || "Account"}
              </p>
              <p className="truncate text-[10px] leading-tight text-indigo-200/65">
                {user?.email}
              </p>
            </div>
          </button>
        </header>

        <main className="w-full min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          {activeNav === "dashboard" ? (
            <DashboardPage onNavigate={handleSelectNav} />
          ) : activeNav === "profile" ? (
            <ProfilePage />
          ) : activeNav === "resumes" ? (
            <ResumesPage />
          ) : activeNav === "analysis" ? (
            <AnalysisPage />
          ) : (
            <JobMatchingPage />
          )}
        </main>
      </div>
    </div>
  );
}
