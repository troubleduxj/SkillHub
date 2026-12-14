import type { ApiKeyScope, RiskLevel, SkillVersionStatus, UserRole } from './types.js';

const ROLE_LEVEL: Record<UserRole, number> = {
  consumer: 10,
  contributor: 20,
  reviewer: 30,
  admin: 40,
};

export function hasMinRole(role: UserRole, required: UserRole): boolean {
  return ROLE_LEVEL[role] >= ROLE_LEVEL[required];
}

export function canSubmitSkills(role: UserRole): boolean {
  return hasMinRole(role, 'contributor');
}

export function canReviewSkills(role: UserRole): boolean {
  return hasMinRole(role, 'reviewer');
}

export function canManagePlatform(role: UserRole): boolean {
  return hasMinRole(role, 'admin');
}

export function defaultScopesForRole(role: UserRole): ApiKeyScope[] {
  if (hasMinRole(role, 'contributor')) {
    return ['skills:read', 'skills:submit'];
  }
  return ['skills:read'];
}

export function allowedScopesForRole(role: UserRole, requested: ApiKeyScope[]): ApiKeyScope[] {
  const allowed = new Set(defaultScopesForRole(role));
  return requested.filter((s) => allowed.has(s));
}

const VALID_TRANSITIONS: Record<SkillVersionStatus, SkillVersionStatus[]> = {
  pending_review: ['published', 'changes_requested', 'rejected'],
  changes_requested: ['pending_review', 'published', 'rejected'],
  rejected: ['pending_review'],
  published: ['deprecated', 'yanked'],
  deprecated: ['yanked', 'published'],
  yanked: [],
};

export function canTransitionVersion(
  from: SkillVersionStatus,
  to: SkillVersionStatus,
): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

const RISK_ORDER: Record<RiskLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function isRiskWithinLimit(risk: RiskLevel, maxRisk: RiskLevel): boolean {
  return RISK_ORDER[risk] <= RISK_ORDER[maxRisk];
}
