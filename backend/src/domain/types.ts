export type UserRole = 'admin' | 'reviewer' | 'contributor' | 'consumer';
export type UserStatus = 'active' | 'disabled';

export type SkillSourceType = 'github_external' | 'github_central';
export type SkillStatus = 'active' | 'archived' | 'suspended';

export type SkillVersionStatus =
  | 'pending_review'
  | 'changes_requested'
  | 'rejected'
  | 'published'
  | 'deprecated'
  | 'yanked';

export type MirrorStatus =
  | 'not_configured'
  | 'local_archived'
  | 'pending'
  | 'mirrored'
  | 'failed';

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type LicenseCompatibility =
  | 'permissive'
  | 'weak_copyleft'
  | 'strong_copyleft'
  | 'unknown';

export type FileKind = 'skill_md' | 'reference' | 'script' | 'asset' | 'other';
export type ApiKeyScope = 'skills:read' | 'skills:submit';
export type ReviewDecision = 'approve' | 'request_changes' | 'reject' | 'deprecate' | 'yank';
export type StorageDriverName = 'sqlite' | 'fs' | 'r2';

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: UserRole;
  status: UserStatus;
  created_at: string;
  updated_at: string;
}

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

export interface AuthActor {
  type: 'user' | 'api_key';
  userId: string;
  username: string;
  role: UserRole;
  apiKeyId?: string;
  scopes: ApiKeyScope[];
}

export interface CategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  sort_order: number;
  created_at: string;
}

export interface SecurityFinding {
  rule_id: string;
  category: 'spec' | 'filesystem' | 'injection' | 'execution' | 'secret' | 'license';
  severity: RiskLevel;
  title: string;
  message: string;
  file?: string;
  line?: number;
  snippet?: string;
  recommendation: string;
}

export interface SecurityScanSummary {
  critical: number;
  high: number;
  medium: number;
  low: number;
  total: number;
}

export interface SecurityScanResult {
  scanner_version: string;
  score: number;
  risk_level: RiskLevel;
  license_detected: string;
  license_compatibility: LicenseCompatibility;
  summary: SecurityScanSummary;
  findings: SecurityFinding[];
}

export interface SkillFrontmatter {
  name: string;
  description: string;
  version?: string;
  license?: string;
  tags?: string[];
  compatibility?: string[];
  allowed_tools?: string[];
  author?: string;
  homepage?: string;
  [key: string]: unknown;
}

export interface SkillProvenance {
  source_type: SkillSourceType;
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
}

export interface SkillFileMeta {
  rel_path: string;
  file_kind: FileKind;
  mime_type: string;
  size_bytes: number;
  sha256: string;
}

export interface VersionManifest {
  schema_version: '1.0';
  skill_slug: string;
  version: string;
  integrity_sha256: string;
  generated_at: string;
  frontmatter: SkillFrontmatter;
  provenance: {
    github_owner: string;
    github_repo: string;
    github_url: string;
    github_subpath: string;
    upstream_ref: string;
    upstream_commit_sha: string;
    license_spdx: string;
  };
  files: SkillFileMeta[];
}
