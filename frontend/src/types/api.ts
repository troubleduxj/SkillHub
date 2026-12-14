export type UserRole = 'admin' | 'reviewer' | 'contributor' | 'consumer';
export type UserStatus = 'active' | 'disabled';
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type LicenseCompatibility = 'permissive' | 'weak_copyleft' | 'strong_copyleft' | 'unknown';
export type SkillVersionStatus =
  | 'pending_review'
  | 'changes_requested'
  | 'rejected'
  | 'published'
  | 'deprecated'
  | 'yanked';
export type MirrorStatus = 'not_configured' | 'local_archived' | 'pending' | 'mirrored' | 'failed';
export type ApiKeyScope = 'skills:read' | 'skills:submit';

export interface PublicUser {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: UserRole;
  status: UserStatus;
  created_at: string;
  updated_at: string;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  token_type: 'Bearer';
  expires_in: number;
  user: PublicUser;
}

export interface CategoryItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  sort_order: number;
  skill_count: number;
}

export interface TagItem {
  tag: string;
  skill_count: number;
}

export interface CatalogSkillItem {
  id: string;
  slug: string;
  name: string;
  summary: string;
  category: { slug: string; name: string } | null;
  tags: string[];
  latest_version: string;
  license_spdx: string;
  is_curated: boolean;
  security_score: number;
  risk_level: RiskLevel;
  mirror_status: MirrorStatus;
  source: {
    type: string;
    github_owner: string;
    github_repo: string;
    github_url: string;
    github_subpath: string;
  };
  stats: {
    api_fetch_count: number;
    bundle_download_count: number;
  };
  published_at: string | null;
  updated_at: string;
}

export interface SkillVersionSummary {
  id: string;
  version: string;
  status: SkillVersionStatus;
  upstream_ref: string;
  upstream_commit_sha: string;
  upstream_commit_url: string;
  mirror_status: MirrorStatus;
  mirror_repo: string | null;
  mirror_commit_sha: string | null;
  mirror_tag: string | null;
  mirror_url: string | null;
  integrity_sha256: string;
  file_count: number;
  total_bytes: number;
  security_score: number;
  risk_level: RiskLevel;
  license_spdx: string;
  license_compatibility: LicenseCompatibility;
  published_at: string | null;
  status_reason: string | null;
  created_at: string;
}

export interface SkillDetailResponse {
  id: string;
  slug: string;
  name: string;
  summary: string;
  category: { slug: string; name: string } | null;
  tags: string[];
  is_curated: boolean;
  status: string;
  owner_username: string;
  license_spdx: string;
  license_url: string | null;
  source: {
    type: string;
    github_owner: string;
    github_repo: string;
    github_url: string;
    github_subpath: string;
    github_default_branch: string;
  };
  stats: {
    api_fetch_count: number;
    bundle_download_count: number;
  };
  latest_version: SkillVersionSummary | null;
  versions: SkillVersionSummary[];
  created_at: string;
  updated_at: string;
}

export interface SecurityFinding {
  rule_id: string;
  category: string;
  severity: RiskLevel;
  title: string;
  message: string;
  file?: string;
  line?: number;
  snippet?: string;
  recommendation: string;
}

export interface SecurityScanReport {
  scanner_version: string;
  score: number;
  risk_level: RiskLevel;
  license_detected: string;
  license_compatibility: LicenseCompatibility;
  summary: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    total: number;
  };
  findings: SecurityFinding[];
  scanned_at?: string;
}

export interface SkillFileMeta {
  rel_path: string;
  file_kind: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
}

export interface VersionDetailResponse {
  id: string;
  skill_slug: string;
  skill_name: string;
  version: string;
  status: SkillVersionStatus;
  status_reason: string | null;
  is_curated: boolean;
  integrity_sha256: string;
  file_count: number;
  total_bytes: number;
  frontmatter: Record<string, unknown>;
  provenance: {
    source_type: string;
    github_owner: string;
    github_repo: string;
    github_url: string;
    github_subpath: string;
    upstream_ref: string;
    upstream_commit_sha: string;
    upstream_commit_url: string;
    license_spdx: string;
    license_compatibility: LicenseCompatibility;
    mirror_status: MirrorStatus;
    mirror_repo: string | null;
    mirror_commit_sha: string | null;
    mirror_tag: string | null;
    mirror_url: string | null;
  };
  security_scan: SecurityScanReport | null;
  files: SkillFileMeta[];
  published_at: string | null;
}

export interface SkillContentResponse {
  skill_slug: string;
  version: string;
  status: SkillVersionStatus;
  integrity_sha256: string;
  sha256: string;
  frontmatter: Record<string, unknown>;
  content: string;
  resources: SkillFileMeta[];
}

export interface SubmissionResult {
  skill_id: string;
  slug: string;
  name: string;
  version_id: string;
  version: string;
  status: SkillVersionStatus;
  upstream_commit_sha: string;
  integrity_sha256: string;
  file_count: number;
  total_bytes: number;
  security_scan: SecurityScanReport;
}

export interface MySubmissionItem {
  id: string;
  skill_id: string;
  skill_slug: string;
  skill_name: string;
  version: string;
  status: SkillVersionStatus;
  security_score: number;
  risk_level: RiskLevel;
  license_spdx: string;
  upstream_commit_sha: string;
  mirror_status: MirrorStatus;
  status_reason: string | null;
  created_at: string;
  published_at: string | null;
}

export interface ReviewQueueItem {
  id: string;
  skill_id: string;
  skill_slug: string;
  skill_name: string;
  version: string;
  status: SkillVersionStatus;
  security_score: number;
  risk_level: RiskLevel;
  license_spdx: string;
  license_compatibility: LicenseCompatibility;
  github_owner: string;
  github_repo: string;
  github_url: string;
  github_subpath: string;
  upstream_commit_sha: string;
  file_count: number;
  total_bytes: number;
  submitted_by_username: string;
  created_at: string;
}

export interface ReviewDetailResponse {
  id: string;
  skill_id: string;
  skill_slug: string;
  skill_name: string;
  skill_summary: string;
  is_curated: boolean;
  version: string;
  status: SkillVersionStatus;
  status_reason: string | null;
  integrity_sha256: string;
  submitted_by: string;
  frontmatter: Record<string, unknown>;
  provenance: {
    github_owner: string;
    github_repo: string;
    github_url: string;
    github_subpath: string;
    upstream_ref: string;
    upstream_commit_sha: string;
    upstream_commit_url: string;
    license_spdx: string;
    license_compatibility: LicenseCompatibility;
    mirror_status: MirrorStatus;
    mirror_repo: string | null;
    mirror_tag: string | null;
    mirror_url: string | null;
    mirror_error: string | null;
  };
  security_scan: SecurityScanReport | null;
  files: Array<SkillFileMeta & { text_content: string | null }>;
  diff: { previous_version: string | null; unified_patch: string } | null;
  review_history: Array<{
    id: string;
    reviewer_username: string;
    decision: string;
    comment: string;
    curated_grant: boolean;
    created_at: string;
  }>;
  created_at: string;
}

export interface ApiKeyItem {
  id: string;
  name: string;
  key_prefix: string;
  scopes: ApiKeyScope[];
  rate_limit_per_min: number;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  actor_user_id: string | null;
  actor_username: string | null;
  actor_api_key_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  metadata: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}
