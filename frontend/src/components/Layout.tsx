import {
  BookOpen,
  Compass,
  Hexagon,
  KeyRound,
  Languages,
  LogIn,
  LogOut,
  PlusCircle,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { apiUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/translations';

export function Layout() {
  const { user, hasRole, logout } = useAuth();
  const { locale, setLocale, t } = useI18n();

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
                <div className="text-[11px] font-medium text-slate-500">{t('app.subtitle')}</div>
              </div>
            </Link>

            <nav className="hidden items-center gap-1 md:flex">
              <NavLink to="/" end className={navClass}>
                <Compass className="h-4 w-4" />
                {t('nav.explore')}
              </NavLink>
              {user && hasRole('contributor') && (
                <NavLink to="/submit" className={navClass}>
                  <PlusCircle className="h-4 w-4" />
                  {t('nav.submit')}
                </NavLink>
              )}
              {user && hasRole('reviewer') && (
                <NavLink to="/reviews" className={navClass}>
                  <ShieldCheck className="h-4 w-4" />
                  {t('nav.reviews')}
                </NavLink>
              )}
              {user && (
                <NavLink to="/api-keys" className={navClass}>
                  <KeyRound className="h-4 w-4" />
                  {t('nav.apiKeys')}
                </NavLink>
              )}
              {user && hasRole('admin') && (
                <NavLink to="/admin" className={navClass}>
                  <Settings className="h-4 w-4" />
                  {t('nav.admin')}
                </NavLink>
              )}
              <a
                href={apiUrl('/docs')}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <BookOpen className="h-4 w-4" />
                {t('nav.docs')}
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Bilingual Switcher */}
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold"
            >
              <Languages className="mx-1.5 h-3.5 w-3.5 text-slate-500" />
              <button
                type="button"
                onClick={() => setLocale('zh')}
                className={`rounded-md px-2 py-1 transition ${
                  locale === 'zh'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                中文
              </button>
              <button
                type="button"
                onClick={() => setLocale('en')}
                className={`rounded-md px-2 py-1 transition ${
                  locale === 'en'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                EN
              </button>
            </div>

            {user ? (
              <>
                <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs sm:flex">
                  <span className="font-semibold text-slate-800">{user.username}</span>
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                    {t(`role.${user.role}` as TranslationKey)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">{t('nav.signOut')}</span>
                </button>
              </>
            ) : (
              <Link
                to="/auth"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                <LogIn className="h-4 w-4" />
                {t('nav.signIn')}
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
            <span className="font-semibold text-slate-700">SkillHub</span> — {t('app.footer.desc')}
          </div>
          <div className="flex items-center gap-4">
            <a href={apiUrl('/openapi.json')} target="_blank" rel="noreferrer" className="hover:text-slate-800">
              {t('app.footer.spec')}
            </a>
            <a href={apiUrl('/api/v1/health')} target="_blank" rel="noreferrer" className="hover:text-slate-800">
              {t('app.footer.health')}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
