import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  FolderTree,
  GitBranch,
  GitCommit,
  RefreshCw,
  Shield,
  Terminal,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiUrl, fetchResourceText, skillApi } from '../api/client';
import {
  CuratedBadge,
  LicenseBadge,
  MirrorBadge,
  RiskBadge,
  StatusBadge,
} from '../components/Badges';
import { MarkdownView } from '../components/MarkdownView';
import { SecurityReportPanel } from '../components/SecurityReportPanel';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/translations';

type DetailTab = 'overview' | 'resources' | 'versions' | 'security' | 'api';

export function SkillDetailPage() {
  const { slug = '' } = useParams();
  const { hasRole } = useAuth();
  const { t, categoryLabel } = useI18n();
  const qc = useQueryClient();

  const [selectedVersion, setSelectedVersion] = useState<string>('latest');
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [showRawMd, setShowRawMd] = useState(false);
  const [selectedFile, setSelectedFile] = useState<string>('SKILL.md');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const skillQ = useQuery({
    queryKey: ['skill', slug],
    queryFn: () => skillApi.detail(slug),
    enabled: Boolean(slug),
  });

  const effectiveVersion =
    selectedVersion === 'latest'
      ? skillQ.data?.latest_version?.version || 'latest'
      : selectedVersion;

  const versionQ = useQuery({
    queryKey: ['skill-version', slug, effectiveVersion],
    queryFn: () => skillApi.versionDetail(slug, effectiveVersion),
    enabled: Boolean(slug) && Boolean(skillQ.data),
  });

  const contentQ = useQuery({
    queryKey: ['skill-content', slug, effectiveVersion],
    queryFn: () => skillApi.versionContent(slug, effectiveVersion),
    enabled: Boolean(slug) && Boolean(skillQ.data),
  });

  const resourceQ = useQuery({
    queryKey: ['skill-resource', slug, effectiveVersion, selectedFile],
    queryFn: () => fetchResourceText(slug, effectiveVersion, selectedFile),
    enabled: activeTab === 'resources' && Boolean(selectedFile) && Boolean(versionQ.data),
  });

  useEffect(() => {
    setSelectedFile('SKILL.md');
  }, [slug, effectiveVersion]);

  const syncMut = useMutation({
    mutationFn: () => skillApi.syncUpstream(slug),
    onSuccess: (res) => {
      setActionBanner({ kind: 'ok', text: res.message });
      void qc.invalidateQueries({ queryKey: ['skill', slug] });
    },
    onError: (err) => setActionBanner({ kind: 'err', text: (err as Error).message }),
  });

  const mirrorMut = useMutation({
    mutationFn: (ver: string) => skillApi.triggerMirror(slug, ver),
    onSuccess: (res) => {
      setActionBanner({ kind: 'ok', text: res.message });
      void qc.invalidateQueries({ queryKey: ['skill', slug] });
      void qc.invalidateQueries({ queryKey: ['skill-version', slug, effectiveVersion] });
    },
    onError: (err) => setActionBanner({ kind: 'err', text: (err as Error).message }),
  });

  const lifecycleMut = useMutation({
    mutationFn: (vars: { ver: string; action: 'deprecate' | 'yank'; reason: string }) =>
      vars.action === 'deprecate'
        ? skillApi.deprecate(slug, vars.ver, vars.reason)
        : skillApi.yank(slug, vars.ver, vars.reason),
    onSuccess: (_, vars) => {
      const statusKey = (vars.action === 'deprecate' ? 'badge.status.deprecated' : 'badge.status.yanked') as TranslationKey;
      setActionBanner({
        kind: 'ok',
        text: t('detail.lifecycleUpdated', { version: vars.ver, status: t(statusKey) }),
      });
      void qc.invalidateQueries({ queryKey: ['skill', slug] });
      void qc.invalidateQueries({ queryKey: ['skill-version', slug, effectiveVersion] });
    },
    onError: (err) => setActionBanner({ kind: 'err', text: (err as Error).message }),
  });

  const copyText = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  if (skillQ.isLoading) {
    return <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white p-8" />;
  }

  if (skillQ.isError || !skillQ.data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {(skillQ.error as Error)?.message || t('detail.notFound')}{' '}
        <Link to="/" className="font-semibold underline">
          {t('detail.returnExplore')}
        </Link>
      </div>
    );
  }

  const skill = skillQ.data;
  const ver = versionQ.data;
  const baseOrigin = window.location.origin;
  const endpointBase = apiUrl('').startsWith('http') ? apiUrl('') : baseOrigin;

  const curlSnippet = `# 1. Fetch SKILL.md on demand (supports ETag caching)
curl -H "Authorization: Bearer $SKILLHUB_API_KEY" \\
     -H "Accept: text/markdown" \\
     "${endpointBase}/api/v1/skills/${skill.slug}/versions/${effectiveVersion}/content"

# 2. Fetch version manifest & resource list
curl -H "Authorization: Bearer $SKILLHUB_API_KEY" \\
     "${endpointBase}/api/v1/skills/${skill.slug}/versions/${effectiveVersion}"`;

  const tsSnippet = `const base = "${endpointBase}/api/v1";
const res = await fetch(\`\${base}/skills/${skill.slug}/versions/${effectiveVersion}/content\`, {
  headers: {
    "Authorization": \`Bearer \${process.env.SKILLHUB_API_KEY}\`,
    "Accept": "application/json",
  },
});
const { version, content, resources, integrity_sha256 } = await res.json();`;

  const pySnippet = `import os, requests

url = "${endpointBase}/api/v1/skills/${skill.slug}/versions/${effectiveVersion}/content"
resp = requests.get(
    url,
    headers={"X-API-Key": os.environ["SKILLHUB_API_KEY"], "Accept": "text/markdown"},
    timeout=10,
)
resp.raise_for_status()
skill_markdown = resp.text`;

  return (
    <div className="space-y-6">
      {actionBanner && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            actionBanner.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {actionBanner.text}
        </div>
      )}

      {/* Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900">{skill.name}</h1>
              {skill.is_curated && <CuratedBadge />}
              {ver && <StatusBadge status={ver.status} />}
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-500">
              <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">{skill.slug}</span>
              <span>·</span>
              <span>{t('detail.owner', { username: skill.owner_username })}</span>
              {skill.category && (
                <>
                  <span>·</span>
                  <span>{categoryLabel(skill.category.slug, skill.category.name)}</span>
                </>
              )}
            </div>

            <p className="max-w-3xl text-sm leading-relaxed text-slate-600">{skill.summary}</p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {ver?.security_scan && (
                <RiskBadge risk={ver.security_scan.risk_level} score={ver.security_scan.score} />
              )}
              <LicenseBadge spdx={ver?.provenance.license_spdx || skill.license_spdx} />
              {ver && <MirrorBadge status={ver.provenance.mirror_status} />}
              {skill.tags.map((tg) => (
                <span
                  key={tg}
                  className="rounded-md bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-600 ring-1 ring-slate-200"
                >
                  #{tg}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t('detail.col.version')}
              value={effectiveVersion}
              onChange={(e) => setSelectedVersion(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-semibold text-slate-800"
            >
              {skill.versions.map((v) => (
                <option key={v.id} value={v.version}>
                  v{v.version} ({t(`badge.status.${v.status}` as TranslationKey)})
                </option>
              ))}
            </select>

            <a
              href={apiUrl(`/api/v1/skills/${skill.slug}/versions/${effectiveVersion}/bundle`)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              {t('detail.bundleBtn')}
            </a>

            {hasRole('contributor') && (
              <button
                type="button"
                disabled={syncMut.isPending}
                onClick={() => syncMut.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncMut.isPending ? 'animate-spin' : ''}`} />
                {t('detail.syncBtn')}
              </button>
            )}
          </div>
        </div>

        {/* Provenance Strip */}
        {ver && (
          <div className="mt-5 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs sm:grid-cols-3">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 shrink-0 text-slate-400" />
              <div className="min-w-0">
                <div className="text-slate-500">{t('detail.upstreamSource')}</div>
                <a
                  href={ver.provenance.github_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-medium text-indigo-700 hover:underline"
                >
                  {ver.provenance.github_owner}/{ver.provenance.github_repo}
                  {ver.provenance.github_subpath ? `/${ver.provenance.github_subpath}` : ''}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <GitCommit className="h-4 w-4 shrink-0 text-slate-400" />
              <div className="min-w-0">
                <div className="text-slate-500">{t('detail.pinnedCommit')}</div>
                <a
                  href={ver.provenance.upstream_commit_url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono font-medium text-slate-800 hover:text-indigo-700 hover:underline"
                >
                  {ver.provenance.upstream_commit_sha.slice(0, 12)} ({ver.provenance.upstream_ref})
                </a>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 shrink-0 text-slate-400" />
              <div className="min-w-0">
                <div className="text-slate-500">{t('detail.integritySha')}</div>
                <div className="truncate font-mono text-slate-800" title={ver.integrity_sha256}>
                  {ver.integrity_sha256.slice(0, 20)}…
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {(
          [
            ['overview', t('detail.tab.overview'), FileText],
            ['resources', t('detail.tab.resources', { count: ver?.files.length ?? 0 }), FolderTree],
            ['versions', t('detail.tab.versions', { count: skill.versions.length }), GitBranch],
            ['security', t('detail.tab.security'), Shield],
            ['api', t('detail.tab.api'), Terminal],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
              activeTab === id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="font-mono text-xs font-semibold text-slate-500">
              SKILL.md · v{effectiveVersion}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRawMd((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <Code2 className="h-3.5 w-3.5" />
                {showRawMd ? t('detail.renderedView') : t('detail.rawMarkdown')}
              </button>
              {contentQ.data && (
                <button
                  type="button"
                  onClick={() => copyText('skillmd', contentQ.data.content)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  {copiedId === 'skillmd' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedId === 'skillmd' ? t('common.copied') : t('common.copy')}
                </button>
              )}
            </div>
          </div>

          {contentQ.isLoading ? (
            <div className="h-48 animate-pulse rounded-xl bg-slate-100" />
          ) : contentQ.data ? (
            showRawMd ? (
              <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                {contentQ.data.content}
              </pre>
            ) : (
              <MarkdownView content={contentQ.data.content} />
            )
          ) : (
            <div className="text-sm text-slate-500">{t('detail.skillMdUnavailable')}</div>
          )}
        </div>
      )}

      {activeTab === 'resources' && ver && (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-3 lg:col-span-4">
            <div className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {t('detail.packageFiles', { count: ver.files.length })}
            </div>
            <div className="space-y-1">
              {ver.files.map((f) => (
                <button
                  key={f.rel_path}
                  type="button"
                  onClick={() => setSelectedFile(f.rel_path)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    selectedFile === f.rel_path
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2 font-mono">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{f.rel_path}</span>
                  </span>
                  <span className="ml-2 shrink-0 font-mono opacity-70">{f.size_bytes}B</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-8">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="font-mono text-xs font-semibold text-slate-800">{selectedFile}</div>
              {resourceQ.data?.sha256 && (
                <div className="font-mono text-[11px] text-slate-500">
                  SHA-256: {resourceQ.data.sha256.slice(0, 16)}…
                </div>
              )}
            </div>
            {resourceQ.isLoading ? (
              <div className="h-48 animate-pulse rounded-lg bg-slate-100" />
            ) : resourceQ.data ? (
              <pre className="max-h-[520px] overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                {resourceQ.data.text}
              </pre>
            ) : (
              <div className="text-sm text-slate-500">{t('detail.selectFileHint')}</div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'versions' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">{t('detail.col.version')}</th>
                <th className="px-4 py-3 font-semibold">{t('detail.col.status')}</th>
                <th className="px-4 py-3 font-semibold">{t('detail.col.security')}</th>
                <th className="px-4 py-3 font-semibold">{t('detail.col.commit')}</th>
                <th className="px-4 py-3 font-semibold">{t('detail.col.mirror')}</th>
                <th className="px-4 py-3 font-semibold">{t('detail.col.published')}</th>
                {hasRole('reviewer') && (
                  <th className="px-4 py-3 font-semibold">{t('detail.col.governance')}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {skill.versions.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">v{v.version}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={v.status} />
                  </td>
                  <td className="px-4 py-3">
                    <RiskBadge risk={v.risk_level} score={v.security_score} />
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600">
                    <a
                      href={v.upstream_commit_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-indigo-700 hover:underline"
                    >
                      {v.upstream_commit_sha.slice(0, 8)}
                    </a>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <MirrorBadge status={v.mirror_status} />
                      {v.mirror_url && v.mirror_tag && (
                        <a
                          href={v.mirror_url}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-indigo-700 hover:underline"
                        >
                          {v.mirror_tag}
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {v.published_at ? new Date(v.published_at).toLocaleDateString() : '—'}
                  </td>
                  {hasRole('reviewer') && (
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {v.status === 'published' && (
                          <>
                            <button
                              type="button"
                              onClick={() => mirrorMut.mutate(v.version)}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              {t('detail.action.mirror')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const reason = window.prompt(t('detail.prompt.deprecate'));
                                if (reason && reason.trim().length >= 3) {
                                  lifecycleMut.mutate({ ver: v.version, action: 'deprecate', reason });
                                }
                              }}
                              className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                            >
                              {t('detail.action.deprecate')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const reason = window.prompt(t('detail.prompt.yank'));
                                if (reason && reason.trim().length >= 3) {
                                  lifecycleMut.mutate({ ver: v.version, action: 'yank', reason });
                                }
                              }}
                              className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                            >
                              {t('detail.action.yank')}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'security' && <SecurityReportPanel scan={ver?.security_scan ?? null} />}

      {activeTab === 'api' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-sm text-indigo-900">
            {t('detail.apiNotice')}{' '}
            <Link to="/api-keys" className="font-semibold underline">
              {t('nav.apiKeys')}
            </Link>
            .
          </div>

          {[
            { id: 'curl', title: t('detail.apiSnippet.curl'), code: curlSnippet },
            { id: 'ts', title: t('detail.apiSnippet.ts'), code: tsSnippet },
            { id: 'py', title: t('detail.apiSnippet.py'), code: pySnippet },
          ].map((block) => (
            <div key={block.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                <span className="text-xs font-semibold text-slate-700">{block.title}</span>
                <button
                  type="button"
                  onClick={() => copyText(block.id, block.code)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {copiedId === block.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedId === block.id ? t('common.copied') : t('common.copy')}
                </button>
              </div>
              <pre className="overflow-x-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-sky-100">
                {block.code}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
