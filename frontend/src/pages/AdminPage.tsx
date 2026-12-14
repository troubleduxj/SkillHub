import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderPlus, GitBranch, RefreshCw, ScrollText, Settings, Users } from 'lucide-react';
import { useState } from 'react';
import { adminApi, catalogApi, skillApi } from '../api/client';
import { MirrorBadge } from '../components/Badges';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import type { MirrorStatus, UserRole, UserStatus } from '../types/api';

type AdminTab = 'users' | 'categories' | 'mirrors' | 'audit';

export function AdminPage() {
  const { user, hasRole } = useAuth();
  const { t, categoryLabel } = useI18n();
  const qc = useQueryClient();
  const [tab, setTab] = useState<AdminTab>('users');
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [auditAction, setAuditAction] = useState('');

  const usersQ = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => adminApi.users(),
    enabled: hasRole('admin') && tab === 'users',
  });

  const catsQ = useQuery({
    queryKey: ['categories'],
    queryFn: () => catalogApi.categories(),
    enabled: hasRole('admin') && tab === 'categories',
  });

  const mirrorsQ = useQuery({
    queryKey: ['admin-mirrors'],
    queryFn: () => adminApi.mirrors(),
    enabled: hasRole('admin') && tab === 'mirrors',
  });

  const auditQ = useQuery({
    queryKey: ['admin-audit', auditAction],
    queryFn: () => adminApi.auditLogs({ action: auditAction || undefined, limit: 50 }),
    enabled: hasRole('admin') && tab === 'audit',
  });

  const updateUserMut = useMutation({
    mutationFn: (vars: { id: string; role?: UserRole; status?: UserStatus }) =>
      adminApi.updateUser(vars.id, { role: vars.role, status: vars.status }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-users'] }),
  });

  const createCatMut = useMutation({
    mutationFn: () =>
      adminApi.createCategory({
        name: catName.trim(),
        description: catDesc.trim(),
        sort_order: 100,
      }),
    onSuccess: () => {
      setCatName('');
      setCatDesc('');
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
  });

  const retryMirrorMut = useMutation({
    mutationFn: (vars: { slug: string; version: string }) =>
      skillApi.triggerMirror(vars.slug, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-mirrors'] }),
  });

  if (!hasRole('admin')) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        {t('admin.authRequired')}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Settings className="h-6 w-6 text-indigo-600" />
          {t('admin.title')}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{t('admin.subtitle')}</p>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {(
          [
            ['users', t('admin.tab.users'), Users],
            ['categories', t('admin.tab.categories'), FolderPlus],
            ['mirrors', t('admin.tab.mirrors'), GitBranch],
            ['audit', t('admin.tab.audit'), ScrollText],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium ${
              tab === id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'users' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">{t('admin.col.user')}</th>
                <th className="px-4 py-3 font-semibold">{t('admin.col.email')}</th>
                <th className="px-4 py-3 font-semibold">{t('admin.col.role')}</th>
                <th className="px-4 py-3 font-semibold">{t('admin.col.status')}</th>
                <th className="px-4 py-3 font-semibold">{t('admin.col.created')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {usersQ.data?.items.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{u.display_name}</div>
                    <div className="font-mono text-[11px] text-slate-500">@{u.username}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{u.email}</td>
                  <td className="px-4 py-3">
                    <select
                      disabled={u.id === user?.id}
                      value={u.role}
                      onChange={(e) =>
                        updateUserMut.mutate({ id: u.id, role: e.target.value as UserRole })
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50"
                    >
                      <option value="consumer">{t('role.consumer')}</option>
                      <option value="contributor">{t('role.contributor')}</option>
                      <option value="reviewer">{t('role.reviewer')}</option>
                      <option value="admin">{t('role.admin')}</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      disabled={u.id === user?.id}
                      value={u.status}
                      onChange={(e) =>
                        updateUserMut.mutate({ id: u.id, status: e.target.value as UserStatus })
                      }
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-50"
                    >
                      <option value="active">{t('common.active')}</option>
                      <option value="disabled">{t('common.disabled')}</option>
                    </select>
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {new Date(u.created_at).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'categories' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createCatMut.mutate();
            }}
            className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end"
          >
            <div className="sm:w-56">
              <label className="block text-xs font-semibold text-slate-600">
                {t('admin.cat.nameLabel')}
              </label>
              <input
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder={t('admin.cat.namePlaceholder')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div className="flex-1">
              <label className="block text-xs font-semibold text-slate-600">
                {t('admin.cat.descLabel')}
              </label>
              <input
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder={t('admin.cat.descPlaceholder')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              {t('admin.cat.addBtn')}
            </button>
          </form>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {catsQ.data?.items.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{categoryLabel(c.slug, c.name)}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                    {t('admin.cat.skillsCount', { count: c.skill_count })}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-xs text-slate-400">{c.slug}</div>
                <p className="mt-2 text-xs text-slate-600">{c.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'mirrors' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-700">
            {t('admin.mirror.label')}{' '}
            {mirrorsQ.data?.central_repo_configured ? (
              <strong className="font-mono text-emerald-700">
                {t('admin.mirror.connected', { repo: mirrorsQ.data.central_github_repo ?? '' })}
              </strong>
            ) : (
              <span className="text-amber-700">{t('admin.mirror.unconfigured')}</span>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('admin.mirror.colSkill')}</th>
                  <th className="px-4 py-3 font-semibold">{t('admin.mirror.colVersion')}</th>
                  <th className="px-4 py-3 font-semibold">{t('admin.mirror.colStatus')}</th>
                  <th className="px-4 py-3 font-semibold">{t('admin.mirror.colTag')}</th>
                  <th className="px-4 py-3 font-semibold">{t('admin.mirror.colAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mirrorsQ.data?.items.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-slate-900">{m.skill_name}</td>
                    <td className="px-4 py-3 font-mono">v{m.version}</td>
                    <td className="px-4 py-3">
                      <MirrorBadge status={m.mirror_status as MirrorStatus} />
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">
                      {m.mirror_tag || m.mirror_error || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() =>
                          retryMirrorMut.mutate({ slug: m.skill_slug, version: m.version })
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <RefreshCw className="h-3 w-3" />
                        {t('admin.mirror.syncBtn')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={auditAction}
              onChange={(e) => setAuditAction(e.target.value)}
              placeholder={t('admin.audit.filterPlaceholder')}
              className="w-80 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
            />
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t('admin.audit.colTime')}</th>
                  <th className="px-4 py-3 font-semibold">{t('admin.audit.colActor')}</th>
                  <th className="px-4 py-3 font-semibold">{t('admin.audit.colAction')}</th>
                  <th className="px-4 py-3 font-semibold">{t('admin.audit.colTarget')}</th>
                  <th className="px-4 py-3 font-semibold">{t('admin.audit.colMeta')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditQ.data?.items.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">
                      {log.actor_username ? `@${log.actor_username}` : t('common.system')}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-indigo-700">{log.action}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">
                      {log.target_type}:{log.target_id.slice(0, 14)}
                    </td>
                    <td className="max-w-md truncate px-4 py-2.5 font-mono text-[11px] text-slate-500">
                      {JSON.stringify(log.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
