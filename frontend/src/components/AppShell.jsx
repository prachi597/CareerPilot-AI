import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import DashboardPage from "../pages/DashboardPage";
import ResumesPage from "../pages/ResumesPage";
import ProfilePage from "../pages/ProfilePage";
import AnalysisPage from "../pages/AnalysisPage";

const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "profile", label: "Profile" },
  { id: "resumes", label: "My Resumes" },
  { id: "analysis", label: "Resume Analysis" },
];

function NavIcon({ id }) {
  if (id === "dashboard") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    );
  }
  if (id === "profile") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="8" r="4" />
        <path d="M5 20c1.5-3.5 4.2-5 7-5s5.5 1.5 7 5" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "resumes") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M7 3h7l5 5v13a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 21V4.5A1.5 1.5 0 0 1 7.5 3Z" />
        <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 19V5M4 19h16" strokeLinecap="round" />
      <path d="m8 15 3.5-4 3 2.5L20 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function AppShell() {
  const { user, logout } = useAuth();
  const [activeNav, setActiveNav] = useState("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  async function handleLogout() {
    setLogoutError("");
    setIsLoggingOut(true);
    try {
      await logout();
    } catch {
      setLogoutError(
        "Session cleared locally, but the server logout request failed."
      );
    } finally {
      setIsLoggingOut(false);
    }
  }

  function handleSelectNav(id) {
    setActiveNav(id);
    setMobileMenuOpen(false);
  }

  const activeItem = NAV_ITEMS.find((item) => item.id === activeNav);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 lg:flex">
      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-800 bg-slate-900 transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center gap-3 border-b border-slate-800 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-semibold text-white">
            CP
          </div>
          <div>
            <p className="text-sm font-semibold leading-tight text-slate-50">
              CareerPilot AI
            </p>
            <p className="text-xs text-slate-400">Student Workspace</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = item.id === activeNav;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-blue-600/15 text-blue-300 ring-1 ring-inset ring-blue-500/30"
                    : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                }`}
              >
                <NavIcon id={item.id} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4">
          <div className="mb-3 rounded-lg bg-slate-950/60 p-3">
            <p className="truncate text-sm font-medium text-slate-100">
              {user?.fullName || "Authenticated User"}
            </p>
            <p className="truncate text-xs text-slate-400">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoggingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-h-screen flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-slate-800 bg-slate-900/60 px-4 backdrop-blur lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800 lg:hidden"
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
              </svg>
            </button>
            <h1 className="text-base font-semibold text-slate-100">
              {activeItem?.label}
            </h1>
          </div>
          <span className="hidden text-xs text-slate-400 sm:inline">
            Signed in as{" "}
            <span className="font-medium text-slate-200">{user?.email}</span>
          </span>
        </header>

        <main className="flex-1 p-6 lg:p-8">
          {logoutError && (
            <div
              role="alert"
              className="mb-6 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
            >
              {logoutError}
            </div>
          )}

          {activeNav === "dashboard" ? (
            <DashboardPage onNavigate={handleSelectNav} />
          ) : activeNav === "profile" ? (
            <ProfilePage />
          ) : activeNav === "resumes" ? (
            <ResumesPage />
          ) : (
            <AnalysisPage />
          )}
        </main>
      </div>
    </div>
  );
}
