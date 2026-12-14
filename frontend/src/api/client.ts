import type {
  ApiKeyItem,
  ApiKeyScope,
  AuditLogItem,
  AuthResponse,
  CatalogSkillItem,
  CategoryItem,
  MySubmissionItem,
  PublicUser,
  ReviewDetailResponse,
  ReviewQueueItem,
  RiskLevel,
  SkillContentResponse,
  SkillDetailResponse,
  SkillVersionStatus,
  SubmissionResult,
  TagItem,
  UserRole,
  UserStatus,
  VersionDetailResponse,
} from '../types/api';

const STORAGE_KEY = 'skillhub_auth_tokens';

export const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${API_ORIGIN}${clean}`;
}

export interface StoredTokens {
  access_token: string;
  refresh_token: string;
}

export function loadStoredTokens(): StoredTokens | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTokens;
    if (parsed.access_token && parsed.refresh_token) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveStoredTokens(tokens: StoredTokens | null): void {
  if (!tokens) {
    localStorage.removeItem(STORAGE_KEY);
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  }
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let refreshInFlight: Promise<StoredTokens | null> | null = null;

async function tryRefreshTokens(): Promise<StoredTokens | null> {
  if (refreshInFlight) return refreshInFlight;
  const current = loadStoredTokens();
  if (!current?.refresh_token) return null;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(apiUrl('/api/v1/auth/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      });
      if (!res.ok) {
        saveStoredTokens(null);
        return null;
      }
      const data = (await res.json()) as AuthResponse;
      const next = { access_token: data.access_token, refresh_token: data.refresh_token };
      saveStoredTokens(next);
      return next;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  retryOnAuth = true,
): Promise<T> {
  const tokens = loadStoredTokens();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (tokens?.access_token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${tokens.access_token}`);
  }

  const res = await fetch(apiUrl(path), { ...init, headers });

  if (res.status === 401 && retryOnAuth && tokens?.refresh_token && !path.includes('/auth/')) {
    const refreshed = await tryRefreshTokens();
    if (refreshed) {
      return requestJson<T>(path, init, false);
    }
  }

  if (!res.ok) {
    interface ErrorEnvelope {
      error?: { code?: string; message?: string; details?: unknown };
    }
    let errBody: ErrorEnvelope = {};
    try {
      errBody = (await res.json()) as ErrorEnvelope;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(
      res.status,
      errBody.error?.code || 'HTTP_ERROR',
      errBody.error?.message || `Request failed (${res.status})`,
      errBody.error?.details,
    );
  }

  return (await res.json()) as T;
}

export async function fetchResourceText(
  slug: string,
  version: string,
  relPath: string,
): Promise<{ text: string; sha256: string | null; contentType: string | null }> {
  const encodedPath = relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const tokens = loadStoredTokens();
  const headers: Record<string, string> = {};
  if (tokens?.access_token) {
    headers.Authorization = `Bearer ${tokens.access_token}`;
  }
  const res = await fetch(
    apiUrl(`/api/v1/skills/${encodeURIComponent(slug)}/versions/${encodeURIComponent(version)}/resources/${encodedPath}`),
    { headers },
  );
  if (!res.ok) {
    throw new ApiError(res.status, 'RESOURCE_ERROR', `Failed to load resource ${relPath}`);
  }
  return {
    text: await res.text(),
    sha256: res.headers.get('x-skillhub-sha256'),
    contentType: res.headers.get('content-type'),
  };
}

export const authApi = {
  login: (identifier: string, password: string) =>
    requestJson<AuthResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),
  register: (payload: { username: string; email: string; password: string; display_name?: string }) =>
    requestJson<AuthResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  me: () => requestJson<{ user: PublicUser }>('/api/v1/auth/me'),
  logout: (refresh_token: string) =>
    requestJson<{ ok: boolean }>('/api/v1/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refresh_token }),
    }),
};

export const catalogApi = {
  health: () =>
    requestJson<{
      status: string;
      db_driver: string;
      storage_driver: string;
      central_mirror_configured: boolean;
    }>('/api/v1/health'),
  categories: () => requestJson<{ items: CategoryItem[] }>('/api/v1/categories'),
  tags: () => requestJson<{ items: TagItem[] }>('/api/v1/tags'),
  search: (params: {
    q?: string;
    category?: string;
    tag?: string;
    license?: string;
    max_risk?: RiskLevel | '';
    curated_only?: boolean;
    sort?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.category) qs.set('category', params.category);
    if (params.tag) qs.set('tag', params.tag);
    if (params.license) qs.set('license', params.license);
    if (params.max_risk) qs.set('max_risk', params.max_risk);
    if (params.curated_only) qs.set('curated_only', 'true');
    if (params.sort) qs.set('sort', params.sort);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return requestJson<{ items: CatalogSkillItem[]; total: number; page: number; limit: number }>(
      `/api/v1/catalog/skills?${qs.toString()}`,
    );
  },
};

export const skillApi = {
  detail: (slug: string) => requestJson<SkillDetailResponse>(`/api/v1/skills/${encodeURIComponent(slug)}`),
  versionDetail: (slug: string, version: string) =>
    requestJson<VersionDetailResponse>(
      `/api/v1/skills/${encodeURIComponent(slug)}/versions/${encodeURIComponent(version)}`,
    ),
  versionContent: (slug: string, version: string) =>
    requestJson<SkillContentResponse>(
      `/api/v1/skills/${encodeURIComponent(slug)}/versions/${encodeURIComponent(version)}/content`,
    ),
  syncUpstream: (slug: string, payload: { ref?: string; version?: string } = {}) =>
    requestJson<{ up_to_date: boolean; message: string; submission?: SubmissionResult }>(
      `/api/v1/skills/${encodeURIComponent(slug)}/sync`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  triggerMirror: (slug: string, version: string) =>
    requestJson<{ status: string; message: string; mirror_tag: string | null }>(
      `/api/v1/skills/${encodeURIComponent(slug)}/versions/${encodeURIComponent(version)}/mirror`,
      { method: 'POST' },
    ),
  deprecate: (slug: string, version: string, reason: string) =>
    requestJson<{ status: string }>(
      `/api/v1/skills/${encodeURIComponent(slug)}/versions/${encodeURIComponent(version)}/deprecate`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
  yank: (slug: string, version: string, reason: string) =>
    requestJson<{ status: string }>(
      `/api/v1/skills/${encodeURIComponent(slug)}/versions/${encodeURIComponent(version)}/yank`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
};

export const submissionApi = {
  submitGitHub: (payload: {
    github_url: string;
    subpath?: string;
    ref?: string;
    version?: string;
    category_slug?: string;
    tags?: string[];
  }) =>
    requestJson<SubmissionResult>('/api/v1/submissions/github', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  mine: () => requestJson<{ items: MySubmissionItem[] }>('/api/v1/submissions/mine'),
};

export const reviewApi = {
  queue: (params: { status?: SkillVersionStatus | ''; risk_level?: RiskLevel | ''; page?: number }) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.risk_level) qs.set('risk_level', params.risk_level);
    if (params.page) qs.set('page', String(params.page));
    return requestJson<{ items: ReviewQueueItem[]; total: number; page: number; limit: number }>(
      `/api/v1/reviews/queue?${qs.toString()}`,
    );
  },
  detail: (versionId: string) =>
    requestJson<ReviewDetailResponse>(`/api/v1/reviews/${encodeURIComponent(versionId)}`),
  decide: (
    versionId: string,
    payload: {
      decision: 'approve' | 'request_changes' | 'reject';
      comment: string;
      curated?: boolean;
      trigger_mirror?: boolean;
      acknowledge_critical_risk?: boolean;
    },
  ) =>
    requestJson<{
      version_id: string;
      skill_slug: string;
      version: string;
      status: SkillVersionStatus;
      mirror?: { status: string; message: string } | null;
    }>(`/api/v1/reviews/${encodeURIComponent(versionId)}/decision`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export const apiKeyApi = {
  list: () => requestJson<{ items: ApiKeyItem[] }>('/api/v1/api-keys'),
  create: (payload: { name: string; scopes: ApiKeyScope[]; expires_in_days?: number }) =>
    requestJson<{
      id: string;
      name: string;
      key_prefix: string;
      api_key: string;
      scopes: ApiKeyScope[];
      expires_at: string | null;
      created_at: string;
    }>('/api/v1/api-keys', { method: 'POST', body: JSON.stringify(payload) }),
  revoke: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/v1/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const adminApi = {
  users: () => requestJson<{ items: PublicUser[] }>('/api/v1/admin/users'),
  updateUser: (id: string, payload: { role?: UserRole; status?: UserStatus }) =>
    requestJson<{ user: PublicUser }>(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createCategory: (payload: { slug?: string; name: string; description: string; sort_order: number }) =>
    requestJson<CategoryItem>('/api/v1/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  mirrors: () =>
    requestJson<{
      central_repo_configured: boolean;
      central_github_repo: string | null;
      items: Array<{
        id: string;
        skill_slug: string;
        skill_name: string;
        version: string;
        status: string;
        mirror_status: string;
        mirror_repo: string | null;
        mirror_tag: string | null;
        mirror_url: string | null;
        mirror_error: string | null;
        published_at: string | null;
      }>;
    }>('/api/v1/admin/mirrors'),
  auditLogs: (params: { action?: string; page?: number; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.action) qs.set('action', params.action);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return requestJson<{ items: AuditLogItem[]; total: number; page: number; limit: number }>(
      `/api/v1/admin/audit-logs?${qs.toString()}`,
    );
  },
};
