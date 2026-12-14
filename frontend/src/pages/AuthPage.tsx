import { Hexagon, KeyRound, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/translations';
import type { UserRole } from '../types/api';

const DEMO_ACCOUNTS: Array<{ role: UserRole; id: string; pw: string }> = [
  { role: 'admin', id: 'admin', pw: 'Admin@SkillHub2026!' },
  { role: 'reviewer', id: 'reviewer', pw: 'Reviewer@SkillHub2026!' },
  { role: 'contributor', id: 'contributor', pw: 'Contrib@SkillHub2026!' },
  { role: 'consumer', id: 'consumer', pw: 'Consumer@SkillHub2026!' },
];

export function AuthPage() {
  const { login, register } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(identifier, password);
      } else {
        await register({
          username,
          email,
          password,
          display_name: displayName || undefined,
        });
      }
      navigate('/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-5 py-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-sky-400">
            <Hexagon className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {mode === 'login' ? t('auth.signInTitle') : t('auth.registerTitle')}
            </h1>
            <p className="text-xs text-slate-500">{t('auth.subtitle')}</p>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t('auth.tab.signIn')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {t('auth.tab.register')}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'login' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                {t('auth.identifierLabel')}
              </label>
              <input
                required
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={t('auth.identifierPlaceholder')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  {t('auth.usernameLabel')}
                </label>
                <input
                  required
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="alice-dev"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  {t('auth.emailLabel')}
                </label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alice@example.com"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  {t('auth.displayNameLabel')}
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alice Chen"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600">
              {t('auth.passwordLabel')}
            </label>
            <input
              required
              minLength={8}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('auth.passwordPlaceholder')}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {mode === 'login' ? <KeyRound className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {busy ? t('auth.busy') : mode === 'login' ? t('auth.submitLogin') : t('auth.submitRegister')}
          </button>
        </form>
      </div>

      {/* Local Demo Accounts Quick-Fill */}
      {mode === 'login' && (
        <div className="rounded-xl border border-slate-200 bg-slate-100/70 p-4 text-xs">
          <div className="font-semibold text-slate-700">{t('auth.demoTitle')}</div>
          <p className="mt-0.5 text-slate-500">{t('auth.demoHint')}</p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  setIdentifier(acc.id);
                  setPassword(acc.pw);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left hover:border-slate-400"
              >
                <div className="font-semibold text-slate-800">
                  {t(`role.${acc.role}` as TranslationKey)}
                </div>
                <div className="font-mono text-[11px] text-slate-500">{acc.id}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
