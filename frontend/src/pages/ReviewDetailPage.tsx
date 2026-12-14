import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  GitBranch,
  GitCommit,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { reviewApi } from '../api/client';
import {
  LicenseBadge,
  MirrorBadge,
  RiskBadge,
  StatusBadge,
} from '../components/Badges';
import { SecurityReportPanel } from '../components/SecurityReportPanel';
import { useAuth } from '../context/AuthContext';

export function ReviewDetailPage() {
  const { versionId = '' } = useParams();
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [selectedFile, setSelectedFile] = useState<string>('SKILL.md');
  const [decision, setDecision] = useState<'approve' | 'request_changes' | 'reject'>('approve');
  const [comment, setComment] = useState('');
  const [curated, setCurated] = useState(true);
  const [triggerMirror, setTriggerMirror] = useState(true);
  const [ackCritical, setAckCritical] = useState(false);

  const detailQ = useQuery({
    queryKey: ['review-detail', versionId],
    queryFn: () => reviewApi.detail(versionId),
    enabled: hasRole('reviewer') && Boolean(versionId),
  });

  useEffect(() => {
    if (detailQ.data?.files.length) {
      setSelectedFile(detailQ.data.files[0]!.rel_path);
    }
    if (detailQ.data?.security_scan?.risk_level === 'critical') {
      setCurated(false);
    }
  }, [detailQ.data]);

  const decideMut = useMutation({
    mutationFn: () =>
      reviewApi.decide(versionId, {
        decision,
        comment: comment.trim(),
        curated: decision === 'approve' ? curated : undefined,
        trigger_mirror: decision === 'approve' ? triggerMirror : undefined,
        acknowledge_critical_risk: ackCritical,
      }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['review-queue'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      if (res.status === 'published') {
        navigate(`/skills/${res.skill_slug}`);
      } else {
        navigate('/reviews');
      }
    },
  });

  if (!hasRole('reviewer')) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        Reviewer or Admin permissions are required.
      </div>
    );
  }

  if (detailQ.isLoading) {
    return <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  }

  if (detailQ.isError || !detailQ.data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {(detailQ.error as Error)?.message || 'Review item not found.'}
      </div>
    );
  }

  const item = detailQ.data;
  const isCritical = item.security_scan?.risk_level === 'critical';
  const activeFileObj = item.files.find((f) => f.rel_path === selectedFile) ?? item.files[0];
  const canDecide = item.status === 'pending_review' || item.status === 'changes_requested';

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link
          to="/reviews"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Queue
        </Link>
        <span className="font-mono text-xs text-slate-400">{item.id}</span>
      </div>

      {/* Header & Provenance */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900">{item.skill_name}</h1>
          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">
            v{item.version}
          </span>
          <StatusBadge status={item.status} />
          {item.security_scan && (
            <RiskBadge risk={item.security_scan.risk_level} score={item.security_scan.score} />
          )}
          <LicenseBadge spdx={item.provenance.license_spdx} />
          <MirrorBadge status={item.provenance.mirror_status} />
        </div>

        <p className="mt-2 text-sm text-slate-600">{item.skill_summary}</p>

        <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-slate-400" />
            <a
              href={item.provenance.github_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-indigo-700 hover:underline"
            >
              {item.provenance.github_owner}/{item.provenance.github_repo}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="flex items-center gap-2">
            <GitCommit className="h-4 w-4 text-slate-400" />
            <a
              href={item.provenance.upstream_commit_url}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-slate-800 hover:underline"
            >
              {item.provenance.upstream_commit_sha.slice(0, 12)} ({item.provenance.upstream_ref})
            </a>
          </div>
          <div className="font-mono text-slate-600">
            Submitted by <strong>@{item.submitted_by}</strong>
          </div>
        </div>
      </div>

      {/* Automated Security & License Scan */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">1. Automated Security & License Audit</h2>
        <SecurityReportPanel scan={item.security_scan} />
      </section>

      {/* Diff against previous published version */}
      {item.diff && (
        <section className="space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            2. SKILL.md Diff vs Published v{item.diff.previous_version}
          </h2>
          <pre className="max-h-80 overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed">
            {item.diff.unified_patch.split('\n').map((line, i) => {
              const cls = line.startsWith('+') && !line.startsWith('+++')
                ? 'text-emerald-300'
                : line.startsWith('-') && !line.startsWith('---')
                  ? 'text-rose-300'
                  : line.startsWith('@@')
                    ? 'text-sky-300'
                    : 'text-slate-300';
              return (
                <div key={i} className={cls}>
                  {line}
                </div>
              );
            })}
          </pre>
        </section>
      )}

      {/* Source File Inspection */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">
          {item.diff ? '3.' : '2.'} Full Package File Inspection ({item.files.length} files)
        </h2>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-3 lg:col-span-4">
            <div className="space-y-1">
              {item.files.map((f) => (
                <button
                  key={f.rel_path}
                  type="button"
                  onClick={() => setSelectedFile(f.rel_path)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs ${
                    activeFileObj?.rel_path === f.rel_path
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-mono">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{f.rel_path}</span>
                  </span>
                  <span className="font-mono opacity-70">{f.size_bytes}B</span>
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-8">
            <div className="mb-2 flex items-center justify-between font-mono text-xs text-slate-600">
              <span>{activeFileObj?.rel_path}</span>
              <span>SHA-256: {activeFileObj?.sha256.slice(0, 14)}…</span>
            </div>
            {activeFileObj?.text_content !== null && activeFileObj?.text_content !== undefined ? (
              <pre className="max-h-[460px] overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                {activeFileObj.text_content}
              </pre>
            ) : (
              <div className="rounded-xl bg-slate-100 p-6 text-xs text-slate-600">
                Binary or large file ({activeFileObj?.mime_type}, {activeFileObj?.size_bytes} bytes). Inspect SHA-256 and security findings carefully.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Review Decision Form */}
      {canDecide && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-bold text-slate-900">Reviewer Decision</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              decideMut.mutate();
            }}
            className="mt-4 space-y-4"
          >
            <div className="grid gap-2.5 sm:grid-cols-3">
              {(
                [
                  ['approve', 'Approve & Publish', 'border-emerald-300 bg-emerald-50 text-emerald-900'],
                  ['request_changes', 'Request Changes', 'border-amber-300 bg-amber-50 text-amber-900'],
                  ['reject', 'Reject Version', 'border-rose-300 bg-rose-50 text-rose-900'],
                ] as const
              ).map(([val, label, activeCls]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDecision(val)}
                  className={`rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                    decision === val
                      ? activeCls
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {decision === 'approve' && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <label className="flex items-center gap-2 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={curated}
                    disabled={isCritical}
                    onChange={(e) => setCurated(e.target.checked)}
                  />
                  Grant Curated Seal (verified quality & trusted provenance)
                  {isCritical && (
                    <span className="text-rose-600">(disabled due to critical findings)</span>
                  )}
                </label>

                <label className="flex items-center gap-2 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={triggerMirror}
                    onChange={(e) => setTriggerMirror(e.target.checked)}
                  />
                  Archive & mirror immutable version to Central Curated GitHub Repository
                </label>

                {isCritical && (
                  <label className="mt-2 flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 p-2.5 font-semibold text-rose-800">
                    <input
                      type="checkbox"
                      checked={ackCritical}
                      onChange={(e) => setAckCritical(e.target.checked)}
                    />
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    I have manually verified all critical security findings and explicitly approve publishing this version.
                  </label>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Review Comment (recorded permanently in audit trail) *
              </label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Document your security review, license verification, or requested fixes..."
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {decideMut.isError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {(decideMut.error as Error).message}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={decideMut.isPending}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {decideMut.isPending ? 'Submitting...' : 'Submit Review Decision'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Past Review History */}
      {item.review_history.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-bold text-slate-800">Review History</h3>
          <div className="space-y-2">
            {item.review_history.map((h) => (
              <div key={h.id} className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    @{h.reviewer_username} · <span className="uppercase">{h.decision}</span>
                  </span>
                  <span className="text-slate-400">{new Date(h.created_at).toLocaleString()}</span>
                </div>
                <p className="mt-1 text-slate-600">{h.comment}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
