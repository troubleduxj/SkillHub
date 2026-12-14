export interface SeedSkillSpec {
  slug: string;
  name: string;
  categorySlug: string;
  githubOwner: string;
  githubRepo: string;
  githubSubpath: string;
  version: string;
  commitSha: string;
  licenseSpdx: string;
  publish: boolean;
  curated: boolean;
  tags: string[];
  apiFetches: number;
  bundleDownloads: number;
  files: Record<string, string>;
}

export const SEED_SKILLS: SeedSkillSpec[] = [
  {
    slug: 'sql-migration-auditor',
    name: 'SQL Migration Auditor',
    categorySlug: 'database-sql',
    githubOwner: 'skillhub-curated',
    githubRepo: 'database-skills',
    githubSubpath: 'skills/sql-migration-auditor',
    version: '1.2.0',
    commitSha: 'a84f3c91d2b670e1a449b120c7f231e8902d110a',
    licenseSpdx: 'Apache-2.0',
    publish: true,
    curated: true,
    tags: ['sql', 'postgres', 'sqlite', 'migrations', 'zero-downtime'],
    apiFetches: 1420,
    bundleDownloads: 318,
    files: {
      'SKILL.md': `---
name: sql-migration-auditor
description: Audit SQL DDL migrations for table-locking hazards, backward compatibility, index safety, and zero-downtime rollout readiness.
version: 1.2.0
license: Apache-2.0
tags:
  - sql
  - postgres
  - sqlite
  - migrations
compatibility:
  - openapi-v1
---

# SQL Migration Auditor

Use this skill whenever reviewing or authoring relational database schema migrations before production deployment.

## Audit Workflow

1. **Detect Blocking Locks**: Inspect every \`ALTER TABLE\`, \`CREATE INDEX\`, and constraint addition against \`references/postgres-lock-matrix.md\`.
2. **Verify Expand-Contract Safety**: Never drop or rename columns in the same release that removes application reads/writes.
3. **Check Backfill Batching**: Reject unbounded \`UPDATE\` statements over large tables; require primary-key chunked backfills.
4. **Validate Rollback Strategy**: Ensure every destructive or stateful migration documents a safe forward-fix or tested downgrade path.

## Output Format

Provide findings grouped by severity (\`BLOCKER\`, \`WARN\`, \`INFO\`) with exact SQL line references and concrete safe rewrite examples.
`,
      'references/postgres-lock-matrix.md': `# PostgreSQL DDL Lock Matrix Reference

| Operation | Lock Acquired | Production Guidance |
| :--- | :--- | :--- |
| \`CREATE INDEX\` (without \`CONCURRENTLY\`) | \`SHARE\` (blocks writes) | Always use \`CREATE INDEX CONCURRENTLY\` outside a transaction block |
| \`ALTER TABLE ... ADD COLUMN ... DEFAULT\` (PG 11+, non-volatile) | Brief \`ACCESS EXCLUSIVE\` | Safe if default is constant; set \`lock_timeout = '2s'\` |
| \`ALTER TABLE ... ADD CONSTRAINT ... CHECK\` | \`ACCESS EXCLUSIVE\` | Add as \`NOT VALID\` first, then \`VALIDATE CONSTRAINT\` |
| \`ALTER TABLE ... ALTER COLUMN TYPE\` | \`ACCESS EXCLUSIVE\` (table rewrite) | Use expand-contract dual-column migration instead |
`,
      'scripts/check_ddl.py': `#!/usr/bin/env python3
"""Static helper to flag common locking DDL statements in SQL migration files."""
import re
import sys

HAZARDS = [
    (re.compile(r"CREATE\\s+INDEX\\s+(?!CONCURRENTLY)", re.I), "CREATE INDEX without CONCURRENTLY blocks writes"),
    (re.compile(r"DROP\\s+TABLE\\b", re.I), "DROP TABLE is destructive; confirm zero active readers"),
    (re.compile(r"ALTER\\s+TABLE\\s+\\S+\\s+ALTER\\s+COLUMN\\s+\\S+\\s+TYPE\\b", re.I), "Column type change may trigger full table rewrite"),
]

def audit(sql_text: str) -> list[str]:
    findings = []
    for idx, line in enumerate(sql_text.splitlines(), start=1):
        for pattern, msg in HAZARDS:
            if pattern.search(line):
                findings.append(f"Line {idx}: {msg}")
    return findings

if __name__ == "__main__":
    data = sys.stdin.read()
    for item in audit(data):
        print(item)
`,
    },
  },
  {
    slug: 'openapi-contract-reviewer',
    name: 'OpenAPI Contract Reviewer',
    categorySlug: 'code-quality',
    githubOwner: 'skillhub-curated',
    githubRepo: 'api-craft-skills',
    githubSubpath: 'skills/openapi-contract-reviewer',
    version: '2.0.1',
    commitSha: 'c7129e40f92b55a8d109c3b81f72a6e3358d009f',
    licenseSpdx: 'MIT',
    publish: true,
    curated: true,
    tags: ['openapi', 'rest', 'api-design', 'breaking-changes'],
    apiFetches: 1185,
    bundleDownloads: 274,
    files: {
      'SKILL.md': `---
name: openapi-contract-reviewer
description: Detect breaking REST API changes, inconsistent error schemas, pagination drift, and missing auth definitions in OpenAPI 3.0/3.1 specs.
version: 2.0.1
license: MIT
tags:
  - openapi
  - rest
  - api-design
  - breaking-changes
---

# OpenAPI Contract Reviewer

Evaluate OpenAPI 3.0 and 3.1 specifications for backward compatibility and developer ergonomics.

## Core Checklist

- Compare against \`references/breaking-change-rules.md\` whenever modifying an existing endpoint.
- Confirm every error response uses a unified machine-readable error envelope (\`code\`, \`message\`, \`details\`).
- Ensure list endpoints declare explicit pagination limits and stable default sort order.
- Verify security schemes cover all mutating endpoints and avoid leaking sensitive tokens in query strings.
`,
      'references/breaking-change-rules.md': `# Breaking API Change Rules

1. Removing or renaming an existing path, HTTP method, response property, or enum value.
2. Tightening request validation (e.g., adding a new required field or narrowing string pattern/length).
3. Changing a field data type or nullable semantics from optional to strictly required on input.
4. Altering HTTP success status codes expected by strict clients (e.g., 200 to 204).
`,
    },
  },
  {
    slug: 'dockerfile-hardening-guide',
    name: 'Dockerfile Hardening Guide',
    categorySlug: 'devops-infra',
    githubOwner: 'skillhub-curated',
    githubRepo: 'infra-skills',
    githubSubpath: 'skills/dockerfile-hardening-guide',
    version: '1.4.0',
    commitSha: 'f03b88e214ac1984d623b907e19c4410d35e221b',
    licenseSpdx: 'Apache-2.0',
    publish: true,
    curated: true,
    tags: ['docker', 'containers', 'security', 'devops'],
    apiFetches: 960,
    bundleDownloads: 205,
    files: {
      'SKILL.md': `---
name: dockerfile-hardening-guide
description: Harden Dockerfiles for production using multi-stage builds, non-root users, pinned digests, minimal base images, and clean layer caching.
version: 1.4.0
license: Apache-2.0
tags:
  - docker
  - containers
  - security
  - devops
---

# Dockerfile Hardening Guide

Apply defense-in-depth practices when authoring or reviewing container build files.

## Hardening Controls

1. **Multi-Stage Separation**: Keep compilers, package managers, and build secrets strictly in the builder stage.
2. **Non-Root Execution**: Always create a dedicated UID/GID and switch via \`USER\` before \`CMD\`.
3. **Minimal Surface**: Prefer \`slim\`, \`distroless\`, or minimal runtime bases; remove apt/apk caches in the same \`RUN\` layer.
4. **Deterministic Dependencies**: Copy lockfiles first and use frozen lockfile installs.
5. Reference \`assets/hardened-node.Dockerfile\` for a clean baseline template.
`,
      'assets/hardened-node.Dockerfile': `FROM node:24-slim AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
RUN pnpm run build

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup --system app && adduser --system --ingroup app app
COPY --from=builder --chown=app:app /app/dist ./dist
COPY --from=builder --chown=app:app /app/node_modules ./node_modules
USER app
EXPOSE 8080
CMD ["node", "dist/index.js"]
`,
    },
  },
  {
    slug: 'secret-hygiene-scanner',
    name: 'Secret Hygiene Scanner',
    categorySlug: 'security-audit',
    githubOwner: 'skillhub-curated',
    githubRepo: 'secops-skills',
    githubSubpath: 'skills/secret-hygiene-scanner',
    version: '1.1.0',
    commitSha: '93d44f0190c87e62b21f5e7130d998123ab4567c',
    licenseSpdx: 'MIT',
    publish: true,
    curated: true,
    tags: ['security', 'secrets', 'git', 'compliance'],
    apiFetches: 842,
    bundleDownloads: 164,
    files: {
      'SKILL.md': `---
name: secret-hygiene-scanner
description: Audit repositories and configuration diffs for accidental API keys, private certificates, weak JWT secrets, and missing env templates.
version: 1.1.0
license: MIT
tags:
  - security
  - secrets
  - git
  - compliance
---

# Secret Hygiene Scanner

Systematically review pull requests and configuration directories to prevent credential leaks before commit or release.

## Steps

1. Verify \`.gitignore\` excludes \`.env\`, \`.dev.vars\`, \`*.pem\`, \`*.key\`, and local SQLite snapshots.
2. Check \`.env.example\` uses clearly marked placeholder values rather than real tokens.
3. Inspect high-entropy literals against \`references/entropy-thresholds.md\` and confirm secret rotation steps if any live credential was exposed.
`,
      'references/entropy-thresholds.md': `# Shannon Entropy Reference

- Base64 strings >= 20 chars with entropy > 4.5 bits/char merit manual inspection.
- Hex strings >= 32 chars with entropy > 3.2 bits/char outside hash fixtures should be verified.
- Always treat committed credentials as compromised even after force-pushing Git history; rotate immediately.
`,
    },
  },
  {
    slug: 'incident-postmortem-scribe',
    name: 'Incident Postmortem Scribe',
    categorySlug: 'documentation',
    githubOwner: 'skillhub-curated',
    githubRepo: 'sre-doc-skills',
    githubSubpath: 'skills/incident-postmortem-scribe',
    version: '1.0.3',
    commitSha: '4490ab721ef83d65100c994a8b32110ef543210d',
    licenseSpdx: 'BSD-3-Clause',
    publish: true,
    curated: true,
    tags: ['sre', 'postmortem', 'incident', 'documentation'],
    apiFetches: 615,
    bundleDownloads: 129,
    files: {
      'SKILL.md': `---
name: incident-postmortem-scribe
description: Draft blameless incident postmortems with UTC timelines, customer impact metrics, 5-Whys root cause analysis, and tracked corrective actions.
version: 1.0.3
license: BSD-3-Clause
tags:
  - sre
  - postmortem
  - incident
  - documentation
---

# Incident Postmortem Scribe

Structure engineering incident reviews so teams learn systematically without assigning personal blame.

## Guidelines

1. Start with a concise executive summary: severity, duration, affected user percentage, and mitigation time.
2. Build a strict UTC timeline separating detection, triage, mitigation, and full recovery milestones.
3. Distinguish **trigger**, **root cause**, and **contributing factors**.
4. Use \`assets/postmortem-template.md\` and ensure every action item has a concrete owner, priority, and verification signal.
`,
      'assets/postmortem-template.md': `# Incident Postmortem: [INC-XXXX]

- **Severity**: SEV-2
- **Date (UTC)**: YYYY-MM-DD
- **Duration**: XX minutes
- **Customer Impact**: Describe observable impact quantitatively.

## Timeline (UTC)
- \`HH:MM\` — Alert fired
- \`HH:MM\` — Mitigation applied
- \`HH:MM\` — Metrics returned to baseline

## Root Cause & Contributing Factors
...

## Action Items
| Priority | Action | Owner | Verification |
| :--- | :--- | :--- | :--- |
| P0 | Add regression test | @team | CI passes |
`,
    },
  },
  {
    slug: 'react-a11y-regression-audit',
    name: 'React A11y Regression Audit',
    categorySlug: 'testing-qa',
    githubOwner: 'community-contrib',
    githubRepo: 'frontend-a11y-skills',
    githubSubpath: 'skills/react-a11y-regression-audit',
    version: '0.9.0',
    commitSha: '77bc1209de554a183f0021c9844ba123456789ef',
    licenseSpdx: 'MIT',
    publish: false, // Left in pending_review so Reviewers immediately have a live candidate in the queue
    curated: false,
    tags: ['react', 'accessibility', 'wcag', 'testing'],
    apiFetches: 0,
    bundleDownloads: 0,
    files: {
      'SKILL.md': `---
name: react-a11y-regression-audit
description: Inspect React components for WCAG 2.2 AA accessibility regressions including keyboard focus traps, ARIA semantics, and color contrast.
version: 0.9.0
license: MIT
tags:
  - react
  - accessibility
  - wcag
  - testing
---

# React A11y Regression Audit

Review React JSX/TSX components for keyboard navigation, semantic landmarks, and assistive technology support.

## Review Checklist

- Interactive controls must use native \`<button>\` or \`<a>\` elements rather than clickable \`<div>\` tags.
- Dialogs and modals must manage initial focus, trap Tab navigation, and restore focus on close.
- Form controls must associate explicit \`<label htmlFor>\` and \`aria-describedby\` error hints.
- Verify contrast ratios meet >= 4.5:1 for body text and >= 3:1 for large headings and UI borders.
`,
      'references/wcag-quick-checks.md': `# WCAG 2.2 AA Quick Checks

- **2.4.7 Focus Visible**: Never apply \`outline: none\` without an accessible focus-visible ring.
- **2.5.8 Target Size**: Interactive touch/pointer targets should be at least 24x24 CSS px.
- **4.1.2 Name, Role, Value**: Every icon-only button requires \`aria-label\`.
`,
    },
  },
];
