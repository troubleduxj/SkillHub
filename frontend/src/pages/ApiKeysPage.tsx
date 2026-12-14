import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiKeyApi } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { ApiKeyScope } from '../types/api';

export function ApiKeysPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();

  const [name, setName] = useState('');
  const [allowSubmit, setAllowSubmit] = useState(false);
  const [expiresDays, setExpiresDays] = useState('90');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const keysQ = useQuery({
    queryKey: ['api-keys'],
    queryFn: () => apiKeyApi.list(),
    enabled: Boolean(user),
  });

  const createMut = useMutation({
    mutationFn: () => {
      const scopes: ApiKeyScope[] = allowSubmit && hasRole('contributor')
        ? ['skills:read', 'skills:submit']
        : ['skills:read'];
      return apiKeyApi.create({
        name: name.trim(),
        scopes,
        expires_in_days: expiresDays ? Number(expiresDays) : undefined,
      });
    },
    onSuccess: (res) => {
      setRevealedKey(res.api_key);
      setName('');
      void qc.invalidateQueries({ queryKey: ['api-keys'] });
    },
  });

  const revokeMut = useMutation({
    mutationFn: (id: string) => apiKeyApi.revoke(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['api-keys'] }),
  });

  if (!user) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Please{' '}
        <Link to="/auth" className="font-semibold underline">
          sign in
        </Link>{' '}
        to issue and manage scoped API Keys for third-party Agents.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <KeyRound className="h-6 w-6 text-indigo-600" />
          Developer API Keys
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Issue scoped tokens (<code className="font-mono text-xs">skh_live_...</code>) for any third-party Agent to search and load skills on demand via OpenAPI v1. Plaintext secrets are displayed only once.
        </p>
      </div>

      {revealedKey && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5">
          <div className="text-sm font-bold text-emerald-900">
            New API Key Issued — Copy It Now (Shown Only Once)
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <code className="flex-1 break-all rounded-lg bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300">
              {revealedKey}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(revealedKey);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Key'}
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          createMut.mutate();
        }}
        className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <label className="block text-xs font-semibold text-slate-600">Key Label *</label>
          <input
            required
            minLength={2}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. CI-Code-Reviewer-Agent"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="w-full sm:w-40">
          <label className="block text-xs font-semibold text-slate-600">Expires (days)</label>
          <input
            type="number"
            min={1}
            max={365}
            value={expiresDays}
            onChange={(e) => setExpiresDays(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {hasRole('contributor') && (
          <label className="flex items-center gap-2 pb-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={allowSubmit}
              onChange={(e) => setAllowSubmit(e.target.checked)}
            />
            Include <code className="font-mono">skills:submit</code>
          </label>
        )}

        <button
          type="submit"
          disabled={createMut.isPending}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          Issue Key
        </button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Name</th>
              <th className="px-4 py-3 font-semibold">Prefix</th>
              <th className="px-4 py-3 font-semibold">Scopes</th>
              <th className="px-4 py-3 font-semibold">Last Used</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {keysQ.data?.items.length ? (
              keysQ.data.items.map((k) => (
                <tr key={k.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">{k.name}</td>
                  <td className="px-4 py-3 font-mono text-slate-600">{k.key_prefix}…</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {k.scopes.map((s) => (
                        <span
                          key={s}
                          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {k.last_used_at ? new Date(k.last_used_at).toLocaleString() : 'Never'}
                  </td>
                  <td className="px-4 py-3">
                    {k.revoked_at ? (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700 ring-1 ring-rose-200">
                        Revoked
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 ring-1 ring-emerald-200">
                        Active
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {!k.revoked_at && (
                      <button
                        type="button"
                        onClick={() => revokeMut.mutate(k.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3 w-3" />
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No API keys issued yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
