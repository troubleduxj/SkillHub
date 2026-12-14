import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ExternalLink, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { reviewApi } from '../api/client';
import { LicenseBadge, RiskBadge, StatusBadge } from '../components/Badges';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import type { RiskLevel, SkillVersionStatus } from '../types/api';

export function ReviewQueuePage() {
  const { hasRole } = useAuth();
  const { t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<SkillVersionStatus | ''>('');
  const [riskFilter, setRiskFilter] = useState<RiskLevel | ''>('');

  const queueQ = useQuery({
    queryKey: ['review-queue', { statusFilter, riskFilter }],
    queryFn: () =>
      reviewApi.queue({
        status: statusFilter || undefined,
        risk_level: riskFilter || undefined,
      }),
    enabled: hasRole('reviewer'),
  });

  if (!hasRole('reviewer')) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        {t('review.authRequired')}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <ShieldCheck className="h-6 w-6 text-indigo-600" />
            {t('review.title')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t('review.subtitle')}</p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as SkillVersionStatus | '')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
          >
            <option value="">{t('review.filter.active')}</option>
            <option value="pending_review">{t('badge.status.pending_review')}</option>
            <option value="changes_requested">{t('badge.status.changes_requested')}</option>
            <option value="published">{t('badge.status.published')}</option>
            <option value="rejected">{t('badge.status.rejected')}</option>
          </select>

          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as RiskLevel | '')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
          >
            <option value="">{t('review.filter.allRisks')}</option>
            <option value="critical">{t('badge.risk.critical')}</option>
            <option value="high">{t('badge.risk.high')}</option>
            <option value="medium">{t('badge.risk.medium')}</option>
            <option value="low">{t('badge.risk.low')}</option>
          </select>
        </div>
      </div>

      {queueQ.isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : queueQ.isError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {(queueQ.error as Error).message}
        </div>
      ) : queueQ.data && queueQ.data.items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <div className="text-base font-semibold text-slate-800">{t('review.clearTitle')}</div>
          <p className="mt-1 text-sm text-slate-500">{t('review.clearDesc')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {queueQ.data?.items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-slate-900">{item.skill_name}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                    v{item.version}
                  </span>
                  <StatusBadge status={item.status} />
                  <RiskBadge risk={item.risk_level} score={item.security_score} />
                  <LicenseBadge spdx={item.license_spdx} />
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span>
                    {t('review.submittedBy')}{' '}
                    <strong className="text-slate-700">@{item.submitted_by_username}</strong>
                  </span>
                  <span>·</span>
                  <a
                    href={item.github_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-indigo-700 hover:underline"
                  >
                    {item.github_owner}/{item.github_repo}
                    {item.github_subpath ? `/${item.github_subpath}` : ''}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <span>·</span>
                  <span className="font-mono">
                    {item.upstream_commit_sha.slice(0, 8)} (
                    {t('common.filesCount', { count: item.file_count })})
                  </span>
                </div>
              </div>

              <Link
                to={`/reviews/${item.id}`}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {t('review.inspectBtn')}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
