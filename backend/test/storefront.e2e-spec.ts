import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/app.setup.js';

describe('Storefront integration endpoints', () => {
  let app: NestExpressApplication;
  let adminToken: string;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = setupApp(
      await NestFactory.create<NestExpressApplication>(AppModule, {
        logger: false,
      }),
    );
    await app.init();
    const login = await api()
      .post('/api/v1/auth/login')
      .send({
        email: process.env.ADMIN_EMAIL,
        password: process.env.ADMIN_PASSWORD,
      });
    adminToken = login.body.accessToken;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('restores the authenticated profile without exposing password hashes', async () => {
    await api().get('/api/v1/users/me').expect(401);
    const profile = await api()
      .get('/api/v1/users/me')
      .auth(adminToken, { type: 'bearer' })
      .expect(200);
    expect(profile.body).toMatchObject({
      email: process.env.ADMIN_EMAIL,
      role: 'admin',
    });
    expect(Object.keys(profile.body).sort()).toEqual([
      'email',
      'id',
      'name',
      'role',
    ]);
  });

  it('searches names/descriptions on the server while preserving category filters', async () => {
    const suffix = randomUUID();
    const category = `search-${suffix}`;
    for (const [name, description, cat] of [
      [`Lamp ${suffix}`, 'Reading light', category],
      [`Chair ${suffix}`, `Lamp collection ${suffix}`, category],
      [`Lamp ${suffix}`, 'Another category', 'other'],
    ]) {
      await api()
        .post('/api/v1/products')
        .auth(adminToken, { type: 'bearer' })
        .field('name', name)
        .field('description', description)
        .field('category', cat)
        .field('price', '12.50')
        .expect(201);
    }
    const first = await api()
      .get('/api/v1/products')
      .query({ category, q: 'lamp', limit: 1, page: 1 })
      .expect(200);
    const second = await api()
      .get('/api/v1/products')
      .query({ category, q: 'lamp', limit: 1, page: 2 })
      .expect(200);
    expect(first.body.total).toBe(2);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.items[0].id).not.toBe(first.body.items[0].id);
    const categories = await api()
      .get('/api/v1/products/categories')
      .expect(200);
    expect(categories.body).toContain(category);
    await api()
      .get('/api/v1/products')
      .query({ q: 'x'.repeat(101) })
      .expect(422);
  });
});
