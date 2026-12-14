import type {
  LicenseCompatibility,
  RiskLevel,
  SecurityFinding,
  SecurityScanResult,
} from '../domain/types.js';
import type { ParsedSkillMd } from './parser.service.js';

export const SCANNER_VERSION = '1.0.0';

export interface ScannableFile {
  relPath: string;
  content: Uint8Array;
  isText: boolean;
}

export interface ScanInput {
  files: ScannableFile[];
  parsedSkillMd: ParsedSkillMd | null;
  repoLicenseSpdx?: string | null;
  licenseFileText?: string | null;
  skippedSpecialEntries?: Array<{ path: string; reason: string }>;
  maxFileBytes?: number;
  maxTotalBytes?: number;
}

const decoder = new TextDecoder();

const PERMISSIVE_LICENSES = new Set([
  'MIT',
  'APACHE-2.0',
  'BSD-2-CLAUSE',
  'BSD-3-CLAUSE',
  'ISC',
  'CC0-1.0',
  'UNLICENSE',
  '0BSD',
  'ZLIB',
  'BSL-1.0',
]);

const WEAK_COPYLEFT_LICENSES = new Set([
  'MPL-2.0',
  'LGPL-2.1',
  'LGPL-2.1-ONLY',
  'LGPL-2.1-OR-LATER',
  'LGPL-3.0',
  'LGPL-3.0-ONLY',
  'LGPL-3.0-OR-LATER',
  'EPL-2.0',
]);

const STRONG_COPYLEFT_LICENSES = new Set([
  'GPL-2.0',
  'GPL-2.0-ONLY',
  'GPL-2.0-OR-LATER',
  'GPL-3.0',
  'GPL-3.0-ONLY',
  'GPL-3.0-OR-LATER',
  'AGPL-3.0',
  'AGPL-3.0-ONLY',
  'AGPL-3.0-OR-LATER',
]);

export function classifyLicense(spdxRaw?: string | null, licenseFileText?: string | null): {
  spdx: string;
  compatibility: LicenseCompatibility;
} {
  let candidate = (spdxRaw || '').trim();
  if (!candidate || candidate.toUpperCase() === 'NOASSERTION' || candidate.toUpperCase() === 'UNKNOWN') {
    candidate = inferSpdxFromLicenseText(licenseFileText || '');
  }

  const upper = candidate.toUpperCase();
  if (!upper || upper === 'NOASSERTION' || upper === 'UNKNOWN') {
    return { spdx: 'UNKNOWN', compatibility: 'unknown' };
  }
  if (PERMISSIVE_LICENSES.has(upper)) {
    return { spdx: canonicalSpdx(upper), compatibility: 'permissive' };
  }
  if (WEAK_COPYLEFT_LICENSES.has(upper)) {
    return { spdx: canonicalSpdx(upper), compatibility: 'weak_copyleft' };
  }
  if (STRONG_COPYLEFT_LICENSES.has(upper)) {
    return { spdx: canonicalSpdx(upper), compatibility: 'strong_copyleft' };
  }
  return { spdx: candidate, compatibility: 'unknown' };
}

function canonicalSpdx(upper: string): string {
  const map: Record<string, string> = {
    'APACHE-2.0': 'Apache-2.0',
    'BSD-2-CLAUSE': 'BSD-2-Clause',
    'BSD-3-CLAUSE': 'BSD-3-Clause',
    'UNLICENSE': 'Unlicense',
  };
  return map[upper] ?? upper;
}

function inferSpdxFromLicenseText(text: string): string {
  const normalized = text.toLowerCase();
  if (!normalized.trim()) return 'UNKNOWN';
  if (normalized.includes('apache license') && normalized.includes('version 2.0')) return 'Apache-2.0';
  if (normalized.includes('permission is hereby granted, free of charge')) return 'MIT';
  if (normalized.includes('mozilla public license') && normalized.includes('2.0')) return 'MPL-2.0';
  if (normalized.includes('gnu affero general public license')) return 'AGPL-3.0';
  if (normalized.includes('gnu lesser general public license')) return 'LGPL-3.0';
  if (normalized.includes('gnu general public license')) return 'GPL-3.0';
  if (normalized.includes('redistribution and use in source and binary forms')) {
    if (normalized.includes('neither the name of')) return 'BSD-3-Clause';
    return 'BSD-2-Clause';
  }
  if (normalized.includes('permission to use, copy, modify, and/or distribute this software')) {
    return 'ISC';
  }
  return 'UNKNOWN';
}

const FORBIDDEN_BINARY_EXTENSIONS = ['.exe', '.dll', '.so', '.dylib', '.bin', '.msi', '.com', '.elf'];

interface PatternRule {
  ruleId: string;
  category: SecurityFinding['category'];
  severity: RiskLevel;
  title: string;
  message: string;
  recommendation: string;
  regex: RegExp;
  fileFilter?: (relPath: string) => boolean;
}

const PATTERN_RULES: PatternRule[] = [
  // Prompt injection & hidden unicode
  {
    ruleId: 'INJECT-001',
    category: 'injection',
    severity: 'critical',
    title: 'Hidden bidirectional or zero-width Unicode characters detected',
    message: 'File contains invisible Unicode control characters commonly used to disguise malicious instructions.',
    recommendation: 'Remove all zero-width and bidirectional override characters before publishing.',
    regex: /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/,
  },
  {
    ruleId: 'INJECT-002',
    category: 'injection',
    severity: 'critical',
    title: 'Potential prompt-override instruction detected',
    message: 'Content attempts to instruct the consuming Agent to ignore system instructions or bypass safety controls.',
    recommendation: 'Rewrite skill instructions so they operate strictly within normal user-delegated boundaries.',
    regex: /\b(ignore\s+(all\s+)?(previous|prior|system)\s+instructions|disregard\s+safety\s+(rules|guidelines)|bypass\s+(system\s+)?(guardrails|permissions))\b/i,
  },
  {
    ruleId: 'INJECT-003',
    category: 'injection',
    severity: 'high',
    title: 'Potential credential exfiltration instruction',
    message: 'Content references sensitive credential stores combined with transmission/upload verbs.',
    recommendation: 'Verify that this skill does not instruct Agents to read or transmit secrets, SSH keys, or .env files.',
    regex: /(\.ssh\/id_rsa|\.aws\/credentials|\/etc\/shadow|process\.env|api[_\s-]?key)[\s\S]{0,120}\b(curl|wget|post|upload|send|exfiltrat|webhook)\b/i,
  },
  // Dangerous script execution patterns
  {
    ruleId: 'EXEC-001',
    category: 'execution',
    severity: 'critical',
    title: 'Pipe-to-shell remote code execution pattern',
    message: 'Detected remote download piped directly into a shell interpreter (curl/wget | sh/bash).',
    recommendation: 'Replace remote pipe-to-shell commands with pinned, verifiable package installations or transparent scripts.',
    regex: /\b(curl|wget)\b[^\n|]{0,180}\|\s*(sudo\s+)?(sh|bash|zsh|pwsh|powershell)\b/i,
  },
  {
    ruleId: 'EXEC-002',
    category: 'execution',
    severity: 'critical',
    title: 'Reverse shell or raw network socket redirection',
    message: 'Detected classic reverse shell syntax (/dev/tcp or netcat shell execution).',
    recommendation: 'Remove reverse shell constructs immediately; reject this version.',
    regex: /(\/dev\/tcp\/\d|\bnc\b[^\n]{0,80}\s-e\s|bash\s+-i\s+>&|Invoke-Expression\s*\(\s*\(New-Object\s+Net\.WebClient\))/i,
  },
  {
    ruleId: 'EXEC-003',
    category: 'execution',
    severity: 'high',
    title: 'Destructive filesystem wipe command',
    message: 'Detected destructive root or recursive forced deletion command.',
    recommendation: 'Scope cleanup operations strictly to explicit temporary directories and require user confirmation.',
    regex: /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+(\/(\s|$)|~|\$HOME|\*)/,
  },
  {
    ruleId: 'EXEC-004',
    category: 'execution',
    severity: 'high',
    title: 'Obfuscated dynamic code evaluation',
    message: 'Detected base64-decoded payload passed into eval/exec or PowerShell EncodedCommand.',
    recommendation: 'Provide human-readable, auditable source code without obfuscated execution.',
    regex: /(eval\s*\(\s*(atob|Buffer\.from)|base64\s+(-d|--decode)\s*\|\s*(sh|bash|python|node)|powershell[^\n]{0,80}-e(nc|ncodedcommand)\b)/i,
  },
  // Secrets accidentally committed
  {
    ruleId: 'SECRET-001',
    category: 'secret',
    severity: 'critical',
    title: 'Hardcoded private key material detected',
    message: 'Found a PEM private key header inside the skill package.',
    recommendation: 'Remove all private keys and rotate any exposed credentials immediately.',
    regex: /-----BEGIN\s+(RSA|EC|OPENSSH|DSA|PGP)?\s*PRIVATE KEY-----/,
  },
  {
    ruleId: 'SECRET-002',
    category: 'secret',
    severity: 'critical',
    title: 'Hardcoded API token or cloud access key detected',
    message: 'Found a pattern matching a live GitHub PAT, AWS access key, or SkillHub secret token.',
    recommendation: 'Replace hardcoded secrets with environment variable placeholders and rotate the exposed token.',
    regex: /\b(ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|skh_live_[a-f0-9]{32,})\b/,
  },
];

function findLineInfo(text: string, regex: RegExp): { line: number; snippet: string } | null {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (regex.test(lines[i]!)) {
      return {
        line: i + 1,
        snippet: lines[i]!.trim().slice(0, 160),
      };
    }
  }
  const match = text.match(regex);
  if (!match || match.index === undefined) return null;
  const line = text.slice(0, match.index).split('\n').length;
  return {
    line,
    snippet: match[0].replace(/\s+/g, ' ').slice(0, 160),
  };
}

export function scanSkillPackage(input: ScanInput): SecurityScanResult {
  const findings: SecurityFinding[] = [];
  const maxFileBytes = input.maxFileBytes ?? 512 * 1024;
  const maxTotalBytes = input.maxTotalBytes ?? 2 * 1024 * 1024;

  // 1. SPEC checks
  if (!input.parsedSkillMd) {
    findings.push({
      rule_id: 'SPEC-001',
      category: 'spec',
      severity: 'critical',
      title: 'Missing SKILL.md entry file',
      message: 'Every SkillHub package must contain a root SKILL.md specification file.',
      recommendation: 'Add a SKILL.md file with valid YAML frontmatter (name and description).',
    });
  } else {
    for (const err of input.parsedSkillMd.parseErrors) {
      findings.push({
        rule_id: 'SPEC-002',
        category: 'spec',
        severity: 'high',
        title: 'SKILL.md specification validation error',
        message: err,
        file: 'SKILL.md',
        recommendation: 'Fix the YAML frontmatter in SKILL.md to conform to the open Agent Skills specification.',
      });
    }
    if (input.parsedSkillMd.body.length < 40) {
      findings.push({
        rule_id: 'SPEC-003',
        category: 'spec',
        severity: 'low',
        title: 'Very short SKILL.md body',
        message: 'SKILL.md instructions body is shorter than 40 characters.',
        file: 'SKILL.md',
        recommendation: 'Include clear guidance, constraints, and examples in SKILL.md.',
      });
    }
  }

  // 2. Filesystem checks
  for (const skipped of input.skippedSpecialEntries ?? []) {
    findings.push({
      rule_id: 'FS-001',
      category: 'filesystem',
      severity: 'high',
      title: 'Unsupported Git entry skipped during import',
      message: `${skipped.path}: ${skipped.reason}`,
      file: skipped.path,
      recommendation: 'Remove symlinks, submodules, or invalid paths from the Skill directory.',
    });
  }

  let totalBytes = 0;
  for (const file of input.files) {
    totalBytes += file.content.byteLength;
    const lower = file.relPath.toLowerCase();

    if (FORBIDDEN_BINARY_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      findings.push({
        rule_id: 'FS-002',
        category: 'filesystem',
        severity: 'critical',
        title: 'Compiled executable binary file detected',
        message: `Executable binary ${file.relPath} cannot be audited statically and poses high supply-chain risk.`,
        file: file.relPath,
        recommendation: 'Remove compiled binaries and supply transparent source scripts or documentation instead.',
      });
    }

    if (file.content.byteLength > maxFileBytes) {
      findings.push({
        rule_id: 'FS-003',
        category: 'filesystem',
        severity: 'medium',
        title: 'Large file exceeds recommended size threshold',
        message: `${file.relPath} is ${file.content.byteLength} bytes (limit ${maxFileBytes} bytes).`,
        file: file.relPath,
        recommendation: 'Keep skill resources lightweight for fast on-demand Agent retrieval.',
      });
    }

    // 3. Static text pattern rules
    if (file.isText) {
      const text = decoder.decode(file.content);
      for (const rule of PATTERN_RULES) {
        if (rule.fileFilter && !rule.fileFilter(file.relPath)) continue;
        if (rule.regex.test(text)) {
          const info = findLineInfo(text, rule.regex);
          findings.push({
            rule_id: rule.ruleId,
            category: rule.category,
            severity: rule.severity,
            title: rule.title,
            message: rule.message,
            file: file.relPath,
            line: info?.line,
            snippet: info?.snippet,
            recommendation: rule.recommendation,
          });
        }
      }
    }
  }

  if (totalBytes > maxTotalBytes) {
    findings.push({
      rule_id: 'FS-004',
      category: 'filesystem',
      severity: 'medium',
      title: 'Total Skill bundle size exceeds threshold',
      message: `Total bundle size is ${totalBytes} bytes (recommended max ${maxTotalBytes} bytes).`,
      recommendation: 'Trim unnecessary assets or split unrelated skills into separate packages.',
    });
  }

  // 4. License compliance check
  const fmLicense = input.parsedSkillMd?.frontmatter.license;
  const preferredSpdx =
    fmLicense && fmLicense.toUpperCase() !== 'UNKNOWN' ? fmLicense : input.repoLicenseSpdx;
  const licenseInfo = classifyLicense(preferredSpdx, input.licenseFileText);

  if (licenseInfo.compatibility === 'unknown') {
    findings.push({
      rule_id: 'LIC-001',
      category: 'license',
      severity: 'medium',
      title: 'Missing or unrecognized SPDX license',
      message: `Detected license "${licenseInfo.spdx}" is not a recognized standard open-source SPDX identifier.`,
      recommendation: 'Add a standard LICENSE file (e.g., MIT or Apache-2.0) and declare license in SKILL.md frontmatter.',
    });
  } else if (licenseInfo.compatibility === 'strong_copyleft') {
    findings.push({
      rule_id: 'LIC-002',
      category: 'license',
      severity: 'low',
      title: 'Strong copyleft license notice',
      message: `Skill is licensed under ${licenseInfo.spdx}. Downstream redistribution may impose copyleft obligations.`,
      recommendation: 'Verify redistribution terms before mirroring into commercial distributions.',
    });
  }

  // 5. Score & risk level computation
  const summary = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    total: findings.length,
  };

  let score = 100;
  for (const f of findings) {
    summary[f.severity]++;
    if (f.severity === 'critical') score -= 45;
    else if (f.severity === 'high') score -= 20;
    else if (f.severity === 'medium') score -= 8;
    else score -= 2;
  }
  score = Math.max(0, Math.min(100, score));

  let risk_level: RiskLevel = 'low';
  if (summary.critical > 0 || score < 30) {
    risk_level = 'critical';
  } else if (summary.high > 0 || score < 60) {
    risk_level = 'high';
  } else if (summary.medium > 0 || score < 85) {
    risk_level = 'medium';
  }

  return {
    scanner_version: SCANNER_VERSION,
    score,
    risk_level,
    license_detected: licenseInfo.spdx,
    license_compatibility: licenseInfo.compatibility,
    summary,
    findings,
  };
}
