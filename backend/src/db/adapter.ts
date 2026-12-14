export type SqlParam = string | number | null | Uint8Array;

export interface DbStatement {
  sql: string;
  params?: SqlParam[];
}

export interface DbRunResult {
  changes: number;
}

export interface DbAdapter {
  readonly driverName: 'cloudflare-d1' | 'node-sqlite';
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | null>;
  execute(sql: string, params?: SqlParam[]): Promise<DbRunResult>;
  batch(statements: DbStatement[]): Promise<void>;
  healthCheck(): Promise<boolean>;
  close?(): void;
}
