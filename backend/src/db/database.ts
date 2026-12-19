import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, types, type PoolClient } from 'pg';

// Ensure PostgreSQL COUNT(*) / BIGINT (OID 20) parses as JS number when safe
types.setTypeParser(20, (val: string) => Number(val));

export type DbDialect = 'sqlite' | 'postgres';
export type DbParam = SQLInputValue | boolean | Date;

export interface RunResult {
  lastInsertRowid: number | bigint;
  changes: number | bigint;
}

export interface DbClient {
  readonly dialect: DbDialect;
  exec(sql: string): Promise<void>;
  get<T = Record<string, unknown>>(sql: string, ...params: DbParam[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: DbParam[]): Promise<T[]>;
  run(sql: string, ...params: DbParam[]): Promise<RunResult>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * Translates SQLite-style `?` placeholders (outside single-quoted strings) to PostgreSQL `$1, $2, ...`.
 */
export function translatePlaceholders(sql: string): string {
  let index = 0;
  let inSingleQuote = false;
  let out = '';

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      index++;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeSqliteParams(params: DbParam[]): SQLInputValue[] {
  return params.map((p) => {
    if (p instanceof Date) return p.toISOString();
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

class SqliteDbClient implements DbClient {
  public readonly dialect: DbDialect = 'sqlite';
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA synchronous = NORMAL;');
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async get<T = Record<string, unknown>>(sql: string, ...params: DbParam[]): Promise<T | undefined> {
    const stmt = this.db.prepare(sql);
    return stmt.get(...normalizeSqliteParams(params)) as T | undefined;
  }

  async all<T = Record<string, unknown>>(sql: string, ...params: DbParam[]): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    return stmt.all(...normalizeSqliteParams(params)) as T[];
  }

  async run(sql: string, ...params: DbParam[]): Promise<RunResult> {
    const cleanParams = normalizeSqliteParams(params);
    if (/\bRETURNING\s+id\b/i.test(sql)) {
      const row = this.db.prepare(sql).get(...cleanParams) as { id?: number | bigint } | undefined;
      return {
        lastInsertRowid: row?.id ?? 0,
        changes: row ? 1 : 0,
      };
    }
    const stmt = this.db.prepare(sql);
    return stmt.run(...cleanParams);
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(this);
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }

  getRaw(): DatabaseSync {
    return this.db;
  }
}

class PostgresQueryRunner implements DbClient {
  public readonly dialect: DbDialect = 'postgres';
  private executor: Pool | PoolClient;

  constructor(executor: Pool | PoolClient) {
    this.executor = executor;
  }

  async exec(sql: string): Promise<void> {
    await this.executor.query(sql);
  }

  async get<T = Record<string, unknown>>(sql: string, ...params: DbParam[]): Promise<T | undefined> {
    const res = await this.executor.query(translatePlaceholders(sql), params);
    return res.rows[0] as T | undefined;
  }

  async all<T = Record<string, unknown>>(sql: string, ...params: DbParam[]): Promise<T[]> {
    const res = await this.executor.query(translatePlaceholders(sql), params);
    return res.rows as T[];
  }

  async run(sql: string, ...params: DbParam[]): Promise<RunResult> {
    const res = await this.executor.query(translatePlaceholders(sql), params);
    const returnedId = (res.rows[0] as { id?: number } | undefined)?.id ?? 0;
    return {
      lastInsertRowid: returnedId,
      changes: res.rowCount ?? 0,
    };
  }

  async transaction<T>(_fn: (tx: DbClient) => Promise<T>): Promise<T> {
    throw new Error('Nested transactions are not supported on a transaction client');
  }

  async close(): Promise<void> {
    // No-op on single client
  }
}

export class PostgresDbClient extends PostgresQueryRunner {
  private pool: Pool;

  constructor(connectionString: string, maxConnections = 5) {
    const isLocal =
      connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
    const pool = new Pool({
      connectionString,
      max: maxConnections,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      ssl: isLocal
        ? false
        : {
            rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true',
          },
    });
    super(pool);
    this.pool = pool;
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const txRunner = new PostgresQueryRunner(client);
    try {
      await client.query('BEGIN');
      const result = await fn(txRunner);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

let singletonDb: DbClient | null = null;

export function resolveDbPath(): string {
  const configured = process.env.SQLITE_DB_PATH || '../database/smartattend.db';
  if (configured === ':memory:') return ':memory:';
  return path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
}

export function getDb(customSqlitePath?: string): DbClient {
  if (customSqlitePath) {
    return new SqliteDbClient(customSqlitePath);
  }
  if (!singletonDb) {
    const clientType = process.env.DB_CLIENT || (process.env.DATABASE_URL ? 'postgres' : 'sqlite');
    if (clientType === 'postgres') {
      const dbUrl = process.env.DATABASE_URL;
      if (!dbUrl) {
        throw new Error('DATABASE_URL is required when DB_CLIENT=postgres');
      }
      singletonDb = new PostgresDbClient(dbUrl, Number(process.env.PG_POOL_MAX || 5));
    } else {
      singletonDb = new SqliteDbClient(resolveDbPath());
    }
  }
  return singletonDb;
}

export function setDbInstance(client: DbClient | null): void {
  if (singletonDb && singletonDb !== client) {
    void singletonDb.close().catch(() => {});
  }
  singletonDb = client;
}

export async function initializeSchema(db: DbClient): Promise<void> {
  if (db.dialect === 'postgres') {
    const schemaPath = path.resolve(__dirname, '../../../database/schema.postgres.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await db.exec(schemaSql);
  } else {
    const schemaPath = path.resolve(__dirname, '../../../database/schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await db.exec(schemaSql);

    // Idempotent Phase 4/5 migrations for existing SQLite databases
    const auditCols = await db.all<{ name: string }>('PRAGMA table_info(attendance_audit_logs)');
    const colNames = new Set(auditCols.map((c) => c.name));
    if (!colNames.has('teacher_id')) {
      await db.exec('ALTER TABLE attendance_audit_logs ADD COLUMN teacher_id INTEGER REFERENCES teachers(id)');
    }
    if (!colNames.has('action')) {
      await db.exec("ALTER TABLE attendance_audit_logs ADD COLUMN action TEXT NOT NULL DEFAULT 'correction_approved'");
    }

    const waCols = await db.all<{ name: string }>('PRAGMA table_info(whatsapp_notifications)');
    const waColNames = new Set(waCols.map((c) => c.name));
    if (!waColNames.has('next_retry_at')) {
      await db.exec('ALTER TABLE whatsapp_notifications ADD COLUMN next_retry_at TEXT');
    }
    if (!waColNames.has('message_text')) {
      await db.exec('ALTER TABLE whatsapp_notifications ADD COLUMN message_text TEXT');
    }
    if (!waColNames.has('is_mock')) {
      await db.exec('ALTER TABLE whatsapp_notifications ADD COLUMN is_mock INTEGER NOT NULL DEFAULT 0');
    }
    if (!waColNames.has('delivered_at')) {
      await db.exec('ALTER TABLE whatsapp_notifications ADD COLUMN delivered_at TEXT');
    }
    await db.exec('CREATE INDEX IF NOT EXISTS idx_whatsapp_retry ON whatsapp_notifications(status, next_retry_at)');
  }

  // Default configurable attendance thresholds (idempotent across SQLite & PostgreSQL)
  await db.run(
    "INSERT INTO system_settings (key, value) VALUES ('attendance_threshold_percent', '75') ON CONFLICT (key) DO NOTHING"
  );
  await db.run(
    "INSERT INTO system_settings (key, value) VALUES ('orange_threshold_percent', '65') ON CONFLICT (key) DO NOTHING"
  );
}
