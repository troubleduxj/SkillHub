import {
  BookOpen,
  Compass,
  Hexagon,
  KeyRound,
  LogIn,
  LogOut,
  PlusCircle,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { apiUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function Layout() {
  const { user, hasRole, logout } = useAuth();

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
      isActive
        ? 'bg-slate-900 text-white'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-sky-400 shadow-xs">
                <Hexagon className="h-5 w-5" />
              </span>
              <div className="leading-tight">
                <div className="text-base font-bold tracking-tight text-slate-900">SkillHub</div>
                <div className="text-[11px] font-medium text-slate-500">
                  Agent Skills Registry
                </div>
              </div>
            </Link>

            <nav className="hidden items-center gap-1 md:flex">
              <NavLink to="/" end className={navClass}>
                <Compass className="h-4 w-4" />
                Explore
              </NavLink>
              {user && hasRole('contributor') && (
                <NavLink to="/submit" className={navClass}>
                  <PlusCircle className="h-4 w-4" />
                  Submit Skill
                </NavLink>
              )}
              {user && hasRole('reviewer') && (
                <NavLink to="/reviews" className={navClass}>
                  <ShieldCheck className="h-4 w-4" />
                  Review Queue
                </NavLink>
              )}
              {user && (
                <NavLink to="/api-keys" className={navClass}>
                  <KeyRound className="h-4 w-4" />
                  API Keys
                </NavLink>
              )}
              {user && hasRole('admin') && (
                <NavLink to="/admin" className={navClass}>
                  <Settings className="h-4 w-4" />
                  Admin
                </NavLink>
              )}
              <a
                href={apiUrl('/docs')}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <BookOpen className="h-4 w-4" />
                OpenAPI Docs
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {user ? (
              <>
                <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs sm:flex">
                  <span className="font-semibold text-slate-800">{user.username}</span>
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase text-indigo-700">
                    {user.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out
                </button>
              </>
            ) : (
              <Link
                to="/auth"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:px-6">
          <div>
            <span className="font-semibold text-slate-700">SkillHub</span> — Independent, GitHub-driven Curated Agent Skills Registry (OpenAPI v1)
          </div>
          <div className="flex items-center gap-4">
            <a href={apiUrl('/openapi.json')} target="_blank" rel="noreferrer" className="hover:text-slate-800">
              OpenAPI 3.1 Spec
            </a>
            <a href={apiUrl('/api/v1/health')} target="_blank" rel="noreferrer" className="hover:text-slate-800">
              API Health
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
