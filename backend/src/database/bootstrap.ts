import 'reflect-metadata';
import { ConfigModule } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { entities } from './entities.js';
import { seedAdmin } from '../users/seed-admin.js';
import { User } from '../users/user.entity.js';

await ConfigModule.forRoot();
const db = await new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities,
  synchronize: false,
}).initialize();
const lock = db.createQueryRunner();
try {
  await lock.connect();
  // Even two simultaneous `compose up` commands serialize initialization.
  await lock.query('SELECT pg_advisory_lock(510005)');
  await db.synchronize();
  await seedAdmin(db.getRepository(User));
  console.log('Database schema and initial admin are ready');
} finally {
  await lock.query('SELECT pg_advisory_unlock(510005)').catch(() => {});
  await lock.release();
  await db.destroy();
}
