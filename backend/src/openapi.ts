export function buildOpenApiSpec(serverUrl = '/') {
  return {
    openapi: '3.1.0',
    info: {
      title: 'SkillHub OpenAPI v1',
      version: '1.0.0',
      description:
        'Independent, GitHub-driven curated Agent Skills management and distribution API. Provides standard on-demand skill discovery, SKILL.md retrieval, resource access, version bundles, security/license provenance, and review governance.',
      license: {
        name: 'Apache-2.0',
        url: 'https://www.apache.org/licenses/LICENSE-2.0',
      },
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'User JWT access token or API Key (skh_live_...)',
        },
        ApiKeyHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'Scoped SkillHub API key (skh_live_...)',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: {},
              },
              required: ['code', 'message'],
            },
          },
          required: ['error'],
        },
      },
    },
    tags: [
      { name: 'Catalog & Consumption', description: 'Standard on-demand APIs for third-party Agents' },
      { name: 'Submissions & Sync', description: 'GitHub skill submission and upstream version sync' },
      { name: 'Review & Governance', description: 'Security review, approval, mirroring, and lifecycle' },
      { name: 'Auth & API Keys', description: 'Independent user authentication and API key management' },
      { name: 'Administration', description: 'Users, categories, mirror telemetry, and audit logs' },
    ],
    paths: {
      '/api/v1/health': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'Health check',
          responses: { '200': { description: 'Service healthy' } },
        },
      },
      '/api/v1/categories': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'List skill categories with published counts',
          responses: { '200': { description: 'Categories list' } },
        },
      },
      '/api/v1/tags': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'List popular tags',
          responses: { '200': { description: 'Tags list' } },
        },
      },
      '/api/v1/catalog/skills': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'Search and filter published Agent Skills (FTS5 BM25)',
          security: [{}, { BearerAuth: [] }, { ApiKeyHeader: [] }],
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Full-text search query' },
            { name: 'category', in: 'query', schema: { type: 'string' } },
            { name: 'tag', in: 'query', schema: { type: 'string' } },
            { name: 'license', in: 'query', schema: { type: 'string' } },
            { name: 'max_risk', in: 'query', schema: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] } },
            { name: 'curated_only', in: 'query', schema: { type: 'boolean' } },
            { name: 'sort', in: 'query', schema: { type: 'string', enum: ['relevance', 'popular', 'updated', 'newest'] } },
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
          ],
          responses: { '200': { description: 'Paginated catalog skills' } },
        },
      },
      '/api/v1/skills/{slug}': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'Get skill metadata, provenance, license, and versions',
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Skill detail' }, '404': { description: 'Not found' } },
        },
      },
      '/api/v1/skills/{slug}/versions': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'List versions of a skill',
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Version list' } },
        },
      },
      '/api/v1/skills/{slug}/versions/{version}': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'Get version manifest, security report, provenance, and file list (supports "latest")',
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Version manifest and security report' } },
        },
      },
      '/api/v1/skills/{slug}/versions/{version}/content': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'Fetch SKILL.md on demand (JSON or text/markdown, with ETag/304 caching)',
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'raw', 'markdown'] } },
          ],
          responses: {
            '200': { description: 'SKILL.md content in JSON or text/markdown' },
            '304': { description: 'Not modified (ETag match)' },
          },
        },
      },
      '/api/v1/skills/{slug}/versions/{version}/resources/{path}': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'Fetch an auxiliary resource file (references/, scripts/, assets/) on demand',
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'path', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Raw resource file stream with X-SkillHub-SHA256' } },
        },
      },
      '/api/v1/skills/{slug}/versions/{version}/bundle': {
        get: {
          tags: ['Catalog & Consumption'],
          summary: 'Download immutable .tar.gz version bundle with manifest.json',
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'application/gzip archive' } },
        },
      },
      '/api/v1/submissions/github': {
        post: {
          tags: ['Submissions & Sync'],
          summary: 'Submit a public GitHub repo or monorepo subpath for automated scan & review',
          security: [{ BearerAuth: [] }, { ApiKeyHeader: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['github_url'],
                  properties: {
                    github_url: { type: 'string', format: 'uri' },
                    subpath: { type: 'string' },
                    ref: { type: 'string' },
                    version: { type: 'string' },
                    category_slug: { type: 'string' },
                    tags: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Candidate version created in pending_review' } },
        },
      },
      '/api/v1/skills/{slug}/sync': {
        post: {
          tags: ['Submissions & Sync'],
          summary: 'Check upstream GitHub repo for new commits and create a pending_review version',
          security: [{ BearerAuth: [] }, { ApiKeyHeader: [] }],
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Already up to date' }, '201': { description: 'New version queued for review' } },
        },
      },
      '/api/v1/reviews/queue': {
        get: {
          tags: ['Review & Governance'],
          summary: 'List skill versions awaiting review',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Paginated review queue' } },
        },
      },
      '/api/v1/reviews/{versionId}': {
        get: {
          tags: ['Review & Governance'],
          summary: 'Inspect version files, security scan findings, and diff against previous published version',
          security: [{ BearerAuth: [] }],
          parameters: [{ name: 'versionId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Review inspection payload' } },
        },
      },
      '/api/v1/reviews/{versionId}/decision': {
        post: {
          tags: ['Review & Governance'],
          summary: 'Approve/publish, request changes, or reject a candidate version',
          security: [{ BearerAuth: [] }],
          parameters: [{ name: 'versionId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Review decision recorded' } },
        },
      },
      '/api/v1/skills/{slug}/versions/{version}/mirror': {
        post: {
          tags: ['Review & Governance'],
          summary: 'Trigger or retry immutable mirroring to the central curated GitHub repository',
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Mirror status result' } },
        },
      },
      '/api/v1/skills/{slug}/versions/{version}/deprecate': {
        post: {
          tags: ['Review & Governance'],
          summary: 'Mark a published version as deprecated',
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Version deprecated' } },
        },
      },
      '/api/v1/skills/{slug}/versions/{version}/yank': {
        post: {
          tags: ['Review & Governance'],
          summary: 'Emergency yank of a published version (rolls back latest version pointer)',
          security: [{ BearerAuth: [] }],
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Version yanked' } },
        },
      },
      '/api/v1/auth/register': {
        post: { tags: ['Auth & API Keys'], summary: 'Register a new user account', responses: { '201': { description: 'Created' } } },
      },
      '/api/v1/auth/login': {
        post: { tags: ['Auth & API Keys'], summary: 'Login with username/email and password', responses: { '200': { description: 'Tokens' } } },
      },
      '/api/v1/auth/refresh': {
        post: { tags: ['Auth & API Keys'], summary: 'Rotate refresh token', responses: { '200': { description: 'New tokens' } } },
      },
      '/api/v1/auth/logout': {
        post: { tags: ['Auth & API Keys'], summary: 'Revoke refresh session', responses: { '200': { description: 'Logged out' } } },
      },
      '/api/v1/auth/me': {
        get: { tags: ['Auth & API Keys'], summary: 'Get authenticated user profile', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Profile' } } },
      },
      '/api/v1/api-keys': {
        get: { tags: ['Auth & API Keys'], summary: 'List personal API keys', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Keys' } } },
        post: { tags: ['Auth & API Keys'], summary: 'Issue a new scoped API key', security: [{ BearerAuth: [] }], responses: { '201': { description: 'Key created (plaintext shown once)' } } },
      },
      '/api/v1/api-keys/{id}': {
        delete: {
          tags: ['Auth & API Keys'],
          summary: 'Revoke an API key',
          security: [{ BearerAuth: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Revoked' } },
        },
      },
      '/api/v1/admin/users': {
        get: { tags: ['Administration'], summary: 'List all platform users', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Users' } } },
      },
      '/api/v1/admin/users/{id}': {
        patch: {
          tags: ['Administration'],
          summary: 'Update user role or account status',
          security: [{ BearerAuth: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated' } },
        },
      },
      '/api/v1/admin/categories': {
        post: { tags: ['Administration'], summary: 'Create a skill category', security: [{ BearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      },
      '/api/v1/admin/mirrors': {
        get: { tags: ['Administration'], summary: 'List central GitHub mirror status for published versions', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Mirrors' } } },
      },
      '/api/v1/admin/audit-logs': {
        get: { tags: ['Administration'], summary: 'Query governance audit logs', security: [{ BearerAuth: [] }], responses: { '200': { description: 'Audit logs' } } },
      },
    },
  };
}

export const SWAGGER_UI_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SkillHub OpenAPI v1 Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.20.1/swagger-ui.css" />
  <style>body { margin: 0; background: #fafafa; }</style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.20.1/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function () {
      window.ui = SwaggerUIBundle({
        url: '/openapi.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        persistAuthorization: true
      });
    };
  </script>
</body>
</html>`;
