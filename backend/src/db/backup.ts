import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { getDb, resolveDbPath } from './database';

dotenv.config();

export async function createDatabaseBackup(customBackupDir?: string): Promise<string> {
  const db = getDb();
  if (db.dialect === 'postgres') {
    throw new Error('SQLite file backup is not applicable when DB_CLIENT=postgres; use Supabase/pg_dump backups.');
  }

  const dbPath = resolveDbPath();
  if (dbPath === ':memory:') {
    throw new Error('Cannot backup an in-memory database');
  }
  const backupDir = customBackupDir || path.resolve(path.dirname(dbPath), 'backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `smartattend-${timestamp}.db`);

  await db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
  return backupPath;
}

if (require.main === module) {
  createDatabaseBackup()
    .then((out) => {
      console.log(`Database backup created: ${out}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
