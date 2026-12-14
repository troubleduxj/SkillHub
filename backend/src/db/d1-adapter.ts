import type { DbAdapter, DbRunResult, DbStatement, SqlParam } from './adapter.js';
import type { D1Database } from './cf-types.js';

export class D1DatabaseAdapter implements DbAdapter {
  readonly driverName = 'cloudflare-d1' as const;

  constructor(private readonly db: D1Database) {}

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const stmt = params.length > 0 ? this.db.prepare(sql).bind(...params) : this.db.prepare(sql);
    const res = await stmt.all<T>();
    return res.results ?? [];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
    const stmt = params.length > 0 ? this.db.prepare(sql).bind(...params) : this.db.prepare(sql);
    const row = await stmt.first<T>();
    return row ?? null;
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<DbRunResult> {
    const stmt = params.length > 0 ? this.db.prepare(sql).bind(...params) : this.db.prepare(sql);
    const res = await stmt.run();
    return { changes: Number(res.meta?.changes ?? 0) };
  }

  async batch(statements: DbStatement[]): Promise<void> {
    if (statements.length === 0) return;
    const prepared = statements.map((s) =>
      s.params && s.params.length > 0 ? this.db.prepare(s.sql).bind(...s.params) : this.db.prepare(s.sql),
    );
    await this.db.batch(prepared);
  }

  async healthCheck(): Promise<boolean> {
    try {
      const row = await this.queryOne<{ ok: number }>('SELECT 1 as ok');
      return row?.ok === 1;
    } catch {
      return false;
    }
  }
}
