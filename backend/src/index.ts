import { env } from './config/env';
import { getDb, initializeSchema } from './db/database';
import { createApp } from './app';
import { startNotificationWorker } from './services/whatsappWorker';

const app = createApp();

async function bootstrap(): Promise<void> {
  const db = getDb();
  await initializeSchema(db);
  app.listen(env.port, '0.0.0.0', () => {
    console.log(`SmartAttend backend (${db.dialect}) listening on http://0.0.0.0:${env.port}`);
    startNotificationWorker();
  });
}

if (require.main === module) {
  bootstrap().catch((err) => {
    console.error('Failed to start SmartAttend backend:', err);
    process.exit(1);
  });
}

export default app;
