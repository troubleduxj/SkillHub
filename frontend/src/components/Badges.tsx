import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  GitBranch,
  Scale,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/translations';
import type { MirrorStatus, RiskLevel, SkillVersionStatus } from '../types/api';

export function CuratedBadge() {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
      <Award className="h-3.5 w-3.5" />
      {t('badge.curated')}
    </span>
  );
}

export function RiskBadge({ risk, score }: { risk: RiskLevel; score?: number }) {
  const { t } = useI18n();
  const styles: Record<RiskLevel, string> = {
    low: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    medium: 'bg-amber-50 text-amber-800 ring-amber-200',
    high: 'bg-orange-50 text-orange-800 ring-orange-200',
    critical: 'bg-rose-50 text-rose-700 ring-rose-200',
  };
  const Icon = risk === 'low' ? ShieldCheck : risk === 'medium' ? AlertTriangle : ShieldAlert;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${styles[risk]}`}
    >
      <Icon className="h-3.5 w-3.5" />
      <span>{t(`badge.risk.${risk}` as TranslationKey)}</span>
      {score !== undefined && <span className="font-mono opacity-80">({score})</span>}
    </span>
  );
}

export function LicenseBadge({ spdx }: { spdx: string }) {
  const isUnknown = !spdx || spdx.toUpperCase() === 'UNKNOWN';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-xs ring-1 ring-inset ${
        isUnknown
          ? 'bg-amber-50 text-amber-800 ring-amber-200'
          : 'bg-slate-100 text-slate-700 ring-slate-200'
      }`}
    >
      <Scale className="h-3 w-3" />
      {spdx || 'UNKNOWN'}
    </span>
  );
}

export function StatusBadge({ status }: { status: SkillVersionStatus }) {
  const { t } = useI18n();
  const cfg: Record<SkillVersionStatus, { cls: string; Icon: typeof CheckCircle2 }> = {
    published: {
      cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
      Icon: CheckCircle2,
    },
    pending_review: {
      cls: 'bg-sky-50 text-sky-700 ring-sky-200',
      Icon: Clock,
    },
    changes_requested: {
      cls: 'bg-amber-50 text-amber-800 ring-amber-200',
      Icon: AlertTriangle,
    },
    rejected: {
      cls: 'bg-rose-50 text-rose-700 ring-rose-200',
      Icon: XCircle,
    },
    deprecated: {
      cls: 'bg-orange-50 text-orange-800 ring-orange-200',
      Icon: AlertTriangle,
    },
    yanked: {
      cls: 'bg-rose-100 text-rose-800 ring-rose-300',
      Icon: XCircle,
    },
  };
  const { cls, Icon } = cfg[status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {t(`badge.status.${status}` as TranslationKey)}
    </span>
  );
}

export function MirrorBadge({ status }: { status: MirrorStatus }) {
  const { t } = useI18n();
  const clsMap: Record<MirrorStatus, string> = {
    mirrored: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
    local_archived: 'bg-slate-100 text-slate-700 ring-slate-200',
    pending: 'bg-sky-50 text-sky-700 ring-sky-200',
    failed: 'bg-rose-50 text-rose-700 ring-rose-200',
    not_configured: 'bg-slate-50 text-slate-500 ring-slate-200',
  };
  const cls = clsMap[status] ?? clsMap.not_configured;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}
    >
      <GitBranch className="h-3 w-3" />
      {t(`badge.mirror.${status}` as TranslationKey)}
    </span>
  );
}
