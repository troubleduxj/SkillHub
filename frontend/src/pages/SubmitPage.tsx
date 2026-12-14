import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, GitBranch, Send } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { catalogApi, submissionApi } from '../api/client';
import { RiskBadge, StatusBadge } from '../components/Badges';
import { SecurityReportPanel } from '../components/SecurityReportPanel';
import { useAuth } from '../context/AuthContext';
import type { SubmissionResult } from '../types/api';

export function SubmitPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();

  const [githubUrl, setGithubUrl] = useState('');
  const [subpath, setSubpath] = useState('');
  const [ref, setRef] = useState('');
  const [version, setVersion] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [result, setResult] = useState<SubmissionResult | null>(null);

  const categoriesQ = useQuery({
    queryKey: ['categories'],
    queryFn: () => catalogApi.categories(),
  });

  const mineQ = useQuery({
    queryKey: ['my-submissions'],
    queryFn: () => submissionApi.mine(),
    enabled: Boolean(user),
  });

  const submitMut = useMutation({
    mutationFn: () =>
      submissionApi.submitGitHub({
        github_url: githubUrl.trim(),
        subpath: subpath.trim() || undefined,
        ref: ref.trim() || undefined,
        version: version.trim() || undefined,
        category_slug: categorySlug || undefined,
        tags: tagsRaw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      }),
    onSuccess: (res) => {
      setResult(res);
      void qc.invalidateQueries({ queryKey: ['my-submissions'] });
    },
  });

  if (!user || !hasRole('contributor')) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Please{' '}
        <Link to="/auth" className="font-semibold underline">
          sign in with a Contributor, Reviewer, or Admin account
        </Link>{' '}
        to submit GitHub Skills.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Submit Skill from GitHub</h1>
        <p className="mt-1 text-sm text-slate-600">
          Import a public GitHub repository or monorepo subdirectory containing a valid{' '}
          <code className="rounded bg-slate-200/70 px-1.5 py-0.5 text-xs">SKILL.md</code>. SkillHub pins the exact Commit SHA, runs automated security and SPDX license checks, and queues the version for human review.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitMut.mutate();
        }}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
            GitHub Repository or Subdirectory URL *
          </label>
          <div className="relative mt-1.5">
            <GitBranch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              required
              type="url"
              value={githubUrl}
              onChange={(e) => setGithubUrl(e.target.value)}
              placeholder="https://github.com/owner/repo/tree/main/skills/my-skill"
              className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-4 font-mono text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Supports root repositories, <code className="font-mono">/tree/&lt;ref&gt;/&lt;subpath&gt;</code>, or direct <code className="font-mono">/blob/&lt;ref&gt;/.../SKILL.md</code> URLs.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600">
              Subpath Override (optional)
            </label>
            <input
              type="text"
              value={subpath}
              onChange={(e) => setSubpath(e.target.value)}
              placeholder="skills/my-skill"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600">
              Branch / Tag / SHA (optional)
            </label>
            <input
              type="text"
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              placeholder="main"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600">
              Version Override (optional)
            </label>
            <input
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="1.0.0"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600">Category</label>
            <select
              value={categorySlug}
              onChange={(e) => setCategorySlug(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">Auto / Default</option>
              {categoriesQ.data?.items.map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600">
            Extra Tags (comma-separated, optional)
          </label>
          <input
            type="text"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="sql, postgres, security"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
        </div>

        {submitMut.isError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
            {(submitMut.error as Error).message}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitMut.isPending}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {submitMut.isPending ? 'Fetching & Scanning...' : 'Import & Run Security Pre-Check'}
          </button>
        </div>
      </form>

      {/* Immediate Pre-check Result */}
      {result && (
        <div className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <div>
                <div className="text-base font-bold text-slate-900">
                  Queued for Review: {result.name} (v{result.version})
                </div>
                <div className="font-mono text-xs text-slate-500">
                  slug: {result.slug} · commit: {result.upstream_commit_sha.slice(0, 10)} · {result.file_count} files ({result.total_bytes}B)
                </div>
              </div>
            </div>
            {hasRole('reviewer') && (
              <Link
                to={`/reviews/${result.version_id}`}
                className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Open in Review Workbench →
              </Link>
            )}
          </div>
          <SecurityReportPanel scan={result.security_scan} />
        </div>
      )}

      {/* My Submissions */}
      <div className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">My Submissions</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Skill</th>
                <th className="px-4 py-3 font-semibold">Version</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Security</th>
                <th className="px-4 py-3 font-semibold">License</th>
                <th className="px-4 py-3 font-semibold">Commit</th>
                <th className="px-4 py-3 font-semibold">Feedback</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mineQ.data?.items.length ? (
                mineQ.data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{item.skill_name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{item.skill_slug}</div>
                    </td>
                    <td className="px-4 py-3 font-mono font-medium">v{item.version}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="px-4 py-3">
                      <RiskBadge risk={item.risk_level} score={item.security_score} />
                    </td>
                    <td className="px-4 py-3 font-mono">{item.license_spdx}</td>
                    <td className="px-4 py-3 font-mono text-slate-500">
                      {item.upstream_commit_sha.slice(0, 8)}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-slate-500">
                      {item.status_reason || (item.status === 'published' ? 'Published' : 'Awaiting reviewer')}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No submissions yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
