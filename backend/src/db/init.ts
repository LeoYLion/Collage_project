import dotenv from 'dotenv';
import { getDb, initializeSchema, resolveDbPath } from './database';
import { seedDatabase } from './seed';

dotenv.config();

async function main(): Promise<void> {
  const db = getDb();
  const target = db.dialect === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : resolveDbPath();
  await initializeSchema(db);
  if (process.argv.includes('--seed')) {
    await seedDatabase(db);
    console.log(`Database initialized and seeded (${target})`);
  } else {
    console.log(`Database schema initialized (${target})`);
  }
  await db.close();
}

main().catch((err) => {
  console.error('Database init failed:', err);
  process.exit(1);
});
