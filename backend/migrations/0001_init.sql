-- SkillHub Core Schema v1 (Compatible with Cloudflare D1 & Node.js 24 node:sqlite)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'reviewer', 'contributor', 'consumer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL,
  rate_limit_per_min INTEGER NOT NULL DEFAULT 120,
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(user_id);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL DEFAULT 'github_external' CHECK (source_type IN ('github_external', 'github_central')),
  github_owner TEXT NOT NULL,
  github_repo TEXT NOT NULL,
  github_url TEXT NOT NULL,
  github_subpath TEXT NOT NULL DEFAULT '',
  github_default_branch TEXT NOT NULL DEFAULT 'main',
  license_spdx TEXT NOT NULL DEFAULT 'UNKNOWN',
  license_url TEXT,
  is_curated INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'suspended')),
  latest_published_version_id TEXT,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  api_fetch_count INTEGER NOT NULL DEFAULT 0,
  bundle_download_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skills_category ON skills(category_id);
CREATE INDEX IF NOT EXISTS idx_skills_curated ON skills(is_curated);
CREATE INDEX IF NOT EXISTS idx_skills_status ON skills(status);
CREATE INDEX IF NOT EXISTS idx_skills_github_repo ON skills(github_owner, github_repo, github_subpath);

CREATE TABLE IF NOT EXISTS skill_tags (
  skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (skill_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_skill_tags_tag ON skill_tags(tag);

CREATE TABLE IF NOT EXISTS skill_versions (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending_review', 'changes_requested', 'rejected', 'published', 'deprecated', 'yanked')),
  upstream_ref TEXT NOT NULL,
  upstream_commit_sha TEXT NOT NULL,
  upstream_commit_url TEXT NOT NULL,
  mirror_status TEXT NOT NULL DEFAULT 'not_configured' CHECK (mirror_status IN ('not_configured', 'local_archived', 'pending', 'mirrored', 'failed')),
  mirror_repo TEXT,
  mirror_commit_sha TEXT,
  mirror_tag TEXT,
  mirror_url TEXT,
  mirror_error TEXT,
  storage_driver TEXT NOT NULL DEFAULT 'sqlite',
  storage_prefix TEXT NOT NULL,
  integrity_sha256 TEXT NOT NULL,
  file_count INTEGER NOT NULL DEFAULT 0,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  frontmatter_json TEXT NOT NULL,
  skill_md_excerpt TEXT NOT NULL DEFAULT '',
  security_score INTEGER NOT NULL DEFAULT 0,
  risk_level TEXT NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  license_spdx TEXT NOT NULL DEFAULT 'UNKNOWN',
  license_compatibility TEXT NOT NULL DEFAULT 'unknown' CHECK (license_compatibility IN ('permissive', 'weak_copyleft', 'strong_copyleft', 'unknown')),
  submitted_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  published_at TEXT,
  status_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(skill_id, version)
);
CREATE INDEX IF NOT EXISTS idx_skill_versions_skill_id ON skill_versions(skill_id);
CREATE INDEX IF NOT EXISTS idx_skill_versions_status ON skill_versions(status);
CREATE INDEX IF NOT EXISTS idx_skill_versions_commit ON skill_versions(skill_id, upstream_commit_sha);

CREATE TABLE IF NOT EXISTS skill_version_files (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES skill_versions(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  file_kind TEXT NOT NULL CHECK (file_kind IN ('skill_md', 'reference', 'script', 'asset', 'other')),
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  UNIQUE(version_id, rel_path)
);
CREATE INDEX IF NOT EXISTS idx_skill_version_files_version ON skill_version_files(version_id);

CREATE TABLE IF NOT EXISTS skill_version_blobs (
  storage_key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  encoding TEXT NOT NULL CHECK (encoding IN ('utf8', 'base64')),
  content TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS security_scans (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES skill_versions(id) ON DELETE CASCADE,
  scanner_version TEXT NOT NULL,
  score INTEGER NOT NULL,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  license_detected TEXT NOT NULL,
  license_compatibility TEXT NOT NULL CHECK (license_compatibility IN ('permissive', 'weak_copyleft', 'strong_copyleft', 'unknown')),
  summary_json TEXT NOT NULL,
  findings_json TEXT NOT NULL,
  scanned_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_security_scans_version ON security_scans(version_id);

CREATE TABLE IF NOT EXISTS review_records (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES skill_versions(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('approve', 'request_changes', 'reject', 'deprecate', 'yank')),
  comment TEXT NOT NULL,
  curated_grant INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_review_records_version ON review_records(version_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_api_key_id TEXT REFERENCES api_keys(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);

-- Full-text search index over published skills (SQLite FTS5, natively supported by Cloudflare D1 & Node 24 sqlite)
CREATE VIRTUAL TABLE IF NOT EXISTS skills_fts USING fts5(
  skill_id UNINDEXED,
  slug,
  name,
  summary,
  tags_text,
  skill_md_text,
  tokenize = 'unicode61'
);
