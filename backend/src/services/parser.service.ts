import YAML from 'yaml';
import type { FileKind, SkillFrontmatter } from '../domain/types.js';

export interface ParsedSkillMd {
  hasFrontmatter: boolean;
  frontmatter: SkillFrontmatter;
  body: string;
  parseErrors: string[];
}

export function slugify(raw: string): string {
  const normalized = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (normalized.length < 2) {
    return `skill-${normalized || 'unnamed'}`;
  }
  return normalized;
}

export function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const unique = new Set<string>();
  for (const item of tags) {
    if (typeof item !== 'string') continue;
    const cleaned = item
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    if (cleaned.length >= 2) {
      unique.add(cleaned);
    }
    if (unique.size >= 10) break;
  }
  return [...unique];
}

export function classifyFileKind(relPath: string): FileKind {
  const lower = relPath.toLowerCase();
  if (lower === 'skill.md') return 'skill_md';
  if (lower.startsWith('references/') || lower.startsWith('docs/')) return 'reference';
  if (lower.startsWith('scripts/') || lower.startsWith('bin/')) return 'script';
  if (lower.startsWith('assets/') || lower.startsWith('templates/') || lower.startsWith('examples/')) {
    return 'asset';
  }
  return 'other';
}

export function parseSkillMd(markdown: string): ParsedSkillMd {
  const parseErrors: string[] = [];
  const normalized = markdown.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);

  if (!match) {
    parseErrors.push('SKILL.md is missing YAML frontmatter delimited by ---');
    return {
      hasFrontmatter: false,
      frontmatter: { name: '', description: '' },
      body: normalized.trim(),
      parseErrors,
    };
  }

  const yamlBlock = match[1] ?? '';
  const body = (match[2] ?? '').trim();

  let parsedObj: Record<string, unknown> = {};
  try {
    const rawParsed = YAML.parse(yamlBlock);
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      parseErrors.push('SKILL.md frontmatter must be a YAML key-value mapping');
    } else {
      parsedObj = rawParsed as Record<string, unknown>;
    }
  } catch (err) {
    parseErrors.push(`Invalid YAML frontmatter: ${(err as Error).message}`);
  }

  const name = typeof parsedObj.name === 'string' ? parsedObj.name.trim() : '';
  const description = typeof parsedObj.description === 'string' ? parsedObj.description.trim() : '';
  const version =
    typeof parsedObj.version === 'string' || typeof parsedObj.version === 'number'
      ? String(parsedObj.version).trim()
      : undefined;
  const license = typeof parsedObj.license === 'string' ? parsedObj.license.trim() : undefined;
  const tags = normalizeTags(parsedObj.tags);
  const compatibility = Array.isArray(parsedObj.compatibility)
    ? parsedObj.compatibility.filter((c): c is string => typeof c === 'string')
    : undefined;
  const allowedTools = Array.isArray(parsedObj['allowed-tools'])
    ? parsedObj['allowed-tools'].filter((c): c is string => typeof c === 'string')
    : Array.isArray(parsedObj.allowed_tools)
      ? parsedObj.allowed_tools.filter((c): c is string => typeof c === 'string')
      : undefined;

  if (!name) parseErrors.push('Frontmatter missing required field: name');
  if (!description) parseErrors.push('Frontmatter missing required field: description');

  return {
    hasFrontmatter: true,
    frontmatter: {
      ...parsedObj,
      name,
      description,
      version,
      license,
      tags,
      compatibility,
      allowed_tools: allowedTools,
    },
    body,
    parseErrors,
  };
}

export function extractSkillExcerpt(body: string, maxLen = 280): string {
  const plain = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}
