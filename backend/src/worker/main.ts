import nodemailer from 'nodemailer';
import { hostname } from 'node:os';
import { DataSource } from 'typeorm';
import { EmailDelivery } from './email-delivery.entity.js';
import { EmailDeliveryStore } from './email-delivery.store.js';
import { startEmailWorker } from './email-worker.js';
import { writeLog } from '../observability/request-log.js';

async function main() {
  // Any SMTP service works: a real provider (see .env.example) or Mailpit, the local mail catcher.
  const {
    SMTP_HOST = 'localhost',
    SMTP_PORT = '1025',
    SMTP_USER,
    SMTP_PASS,
    MAIL_FROM,
  } = process.env;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: Number(SMTP_PORT) === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    connectionTimeout: 10_000, // a dead mail server must not block the worker forever
    socketTimeout: 15_000,
  });

  const db = await new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL,
    entities: [EmailDelivery],
    synchronize: false,
    extra: { max: 2, connectionTimeoutMillis: 3000 },
  }).initialize();
  const worker = await startEmailWorker(
    async (email) => {
      await transport.sendMail({
        from: MAIL_FROM ?? 'shop@example.com',
        ...email,
      });
    },
    new EmailDeliveryStore(db, hostname()),
  );
  writeLog('worker', 'worker.ready');

  process.on('SIGTERM', async () => {
    try {
      await worker.close();
      await db.destroy();
      process.exit(0);
    } catch {
      writeLog('worker', 'worker.shutdown_failed');
      process.exit(1);
    }
  });
}

try {
  await main();
} catch {
  writeLog('worker', 'worker.startup_failed');
  process.exit(1);
}
