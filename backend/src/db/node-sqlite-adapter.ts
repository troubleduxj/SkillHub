import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { DbAdapter, DbRunResult, DbStatement, SqlParam } from './adapter.js';

function normalizeRow<T>(row: unknown): T {
  if (row && typeof row === 'object') {
    return { ...(row as Record<string, unknown>) } as T;
  }
  return row as T;
}

export class NodeSqliteAdapter implements DbAdapter {
  readonly driverName = 'node-sqlite' as const;
  private readonly db: DatabaseSync;

  constructor(dbPath: string, migrationsDir?: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');

    if (migrationsDir) {
      this.applyMigrations(migrationsDir);
    }
  }

  private applyMigrations(migrationsDir: string): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);

    if (!fs.existsSync(migrationsDir)) {
      return;
    }

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const existing = this.db
        .prepare('SELECT name FROM schema_migrations WHERE name = ?')
        .get(file);
      if (existing) continue;

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      this.db.exec('BEGIN');
      try {
        this.db.exec(sql);
        this.db
          .prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)')
          .run(file, new Date().toISOString());
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
  }

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...(params as SQLInputValue[]));
    return rows.map((r) => normalizeRow<T>(r));
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...(params as SQLInputValue[]));
    return row ? normalizeRow<T>(row) : null;
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<DbRunResult> {
    const stmt = this.db.prepare(sql);
    const res = stmt.run(...(params as SQLInputValue[]));
    return { changes: Number(res.changes ?? 0) };
  }

  async batch(statements: DbStatement[]): Promise<void> {
    if (statements.length === 0) return;
    this.db.exec('BEGIN');
    try {
      for (const s of statements) {
        const stmt = this.db.prepare(s.sql);
        stmt.run(...((s.params ?? []) as SQLInputValue[]));
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      const row = await this.queryOne<{ ok: number }>('SELECT 1 as ok');
      return row?.ok === 1;
    } catch {
      return false;
    }
  }

  close(): void {
    this.db.close();
  }
}
