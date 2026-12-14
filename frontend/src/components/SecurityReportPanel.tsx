import { CheckCircle2, FileCode, ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/translations';
import type { SecurityScanReport } from '../types/api';
import { LicenseBadge, RiskBadge } from './Badges';

export function SecurityReportPanel({ scan }: { scan: SecurityScanReport | null }) {
  const { t } = useI18n();

  if (!scan) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-500">
        {t('security.empty')}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('security.scoreTitle')}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-slate-900">{scan.score}</span>
            <span className="text-sm text-slate-400">/ 100</span>
          </div>
          <div className="mt-2">
            <RiskBadge risk={scan.risk_level} />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('security.findingsBreakdown')}
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            <div className="rounded-lg bg-rose-50 px-2 py-1.5">
              <div className="text-base font-bold text-rose-700">{scan.summary.critical}</div>
              <div className="text-[11px] text-rose-600">{t('security.critShort')}</div>
            </div>
            <div className="rounded-lg bg-orange-50 px-2 py-1.5">
              <div className="text-base font-bold text-orange-700">{scan.summary.high}</div>
              <div className="text-[11px] text-orange-600">{t('security.highShort')}</div>
            </div>
            <div className="rounded-lg bg-amber-50 px-2 py-1.5">
              <div className="text-base font-bold text-amber-700">{scan.summary.medium}</div>
              <div className="text-[11px] text-amber-600">{t('security.medShort')}</div>
            </div>
            <div className="rounded-lg bg-slate-100 px-2 py-1.5">
              <div className="text-base font-bold text-slate-700">{scan.summary.low}</div>
              <div className="text-[11px] text-slate-600">{t('security.lowShort')}</div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('security.licenseCompliance')}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <LicenseBadge spdx={scan.license_detected} />
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
              {t(`badge.license.${scan.license_compatibility}` as TranslationKey)}
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {t('security.scannerVersion', { version: scan.scanner_version })}
          </div>
        </div>
      </div>

      {scan.findings.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-800">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <div className="font-semibold">{t('security.allPassedTitle')}</div>
            <div className="text-xs text-emerald-700">{t('security.allPassedDesc')}</div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            {t('security.findingsTitle', { count: scan.findings.length })}
          </h4>
          {scan.findings.map((f, idx) => (
            <div
              key={`${f.rule_id}-${idx}`}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs text-slate-100">
                    {f.rule_id}
                  </span>
                  <span className="font-semibold text-slate-900">{f.title}</span>
                </div>
                <RiskBadge risk={f.severity} />
              </div>
              <p className="mt-2 text-sm text-slate-600">{f.message}</p>
              {f.file && (
                <div className="mt-2 flex items-center gap-1.5 font-mono text-xs text-slate-500">
                  <FileCode className="h-3.5 w-3.5" />
                  {f.file}
                  {f.line ? `:${f.line}` : ''}
                </div>
              )}
              {f.snippet && (
                <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 px-3 py-2 font-mono text-xs text-rose-200">
                  {f.snippet}
                </pre>
              )}
              <div className="mt-2.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">{t('security.recommendation')}</span>{' '}
                {f.recommendation}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
