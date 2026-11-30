import { randomUUID } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { NestFactory } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import amqp, { type ChannelModel, type ConfirmChannel } from 'amqplib';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/app.setup.js';
import { Role } from '../src/common/auth.js';
import { EventsService } from '../src/events/events.service.js';
import { OutboxEvent } from '../src/events/outbox-event.entity.js';
import {
  assertTopology,
  EMAIL_QUEUE,
  EXCHANGE,
  RABBITMQ_URL,
  type OrderCreated,
} from '../src/messaging/broker.js';
import { seedAdmin } from '../src/users/seed-admin.js';
import { User } from '../src/users/user.entity.js';
import { startEmailWorker } from '../src/worker/email-worker.js';
import { EmailDeliveryStore } from '../src/worker/email-delivery.store.js';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(
  condition: () => boolean | Promise<boolean>,
  timeout = 10000,
) {
  const end = Date.now() + timeout;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error('Condition did not become true');
    await delay(30);
  }
}

describe('Requirement 5 — three replicas and competing workers', () => {
  const apps: NestExpressApplication[] = [];
  const sockets: Socket[] = [];
  const workers: { close(): Promise<void> }[] = [];
  const evidence: Record<string, unknown> = {};
  let db: DataSource;
  let broker: ChannelModel;
  let channel: ConfirmChannel;
  let admin: string;
  const api = (i: number) => request(apps[i].getHttpServer());
  const base = (i: number) =>
    `http://127.0.0.1:${(apps[i].getHttpServer().address() as AddressInfo).port}`;
  const event = (id = randomUUID()): OrderCreated => ({
    order: {
      id,
      userId: randomUUID(),
      status: 'pending',
      totalPrice: '10.00',
      createdAt: new Date().toISOString(),
      items: [],
    },
    customer: { name: 'Scalability test', email: `${id}@test.local` },
  });
  const publish = (payload: OrderCreated, id: string) => {
    channel.publish(
      EXCHANGE,
      'order.created',
      Buffer.from(JSON.stringify(payload)),
      { persistent: true, messageId: id },
    );
  };
  async function connect(i: number) {
    const socket = io(base(i), {
      auth: { token: admin },
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    expect(
      await socket.timeout(3000).emitWithAck('subscribe', { channel: 'admin' }),
    ).toEqual({ ok: true });
    return socket;
  }

  beforeAll(async () => {
    const original = process.env.DB_SYNCHRONIZE;
    try {
      // Create the schema once. Concurrent replicas never synchronize it.
      const first = setupApp(
        await NestFactory.create<NestExpressApplication>(AppModule, {
          logger: false,
        }),
      );
      apps.push(first);
      await first.listen(0);
      process.env.DB_SYNCHRONIZE = 'false';
      for (const app of await Promise.all(
        [0, 1].map(async () => {
          const app = setupApp(
            await NestFactory.create<NestExpressApplication>(AppModule, {
              logger: false,
            }),
          );
          await app.listen(0);
          return app;
        }),
      ))
        apps.push(app);
    } finally {
      if (original === undefined) delete process.env.DB_SYNCHRONIZE;
      else process.env.DB_SYNCHRONIZE = original;
    }
    db = apps[0].get(DataSource);
    admin = apps[0].get(JwtService).sign({
      sub: (
        await db
          .getRepository(User)
          .findOneByOrFail({ email: process.env.ADMIN_EMAIL })
      ).id,
      role: Role.ADMIN,
    });
    broker = await amqp.connect(RABBITMQ_URL);
    channel = await broker.createConfirmChannel();
    await assertTopology(channel);
    await db.query('DELETE FROM outbox_events WHERE exchange = $1', [EXCHANGE]);
    await delay(1200);
    await channel.purgeQueue(EMAIL_QUEUE);
  }, 30000);

  afterEach(async () => {
    for (const worker of workers.splice(0))
      await worker.close().catch(() => {});
  });
  afterAll(async () => {
    sockets.forEach((socket) => socket.close());
    await Promise.all(apps.map((app) => app.close()));
    await broker?.close();
    await mkdir('../perf/results', { recursive: true });
    await writeFile(
      '../perf/results/requirement5-integration.json',
      JSON.stringify(
        { timestamp: new Date().toISOString(), ...evidence },
        null,
        2,
      ),
    );
  });

  it('reproduces the old admin seed race, then creates one admin safely from three replicas', async () => {
    const users = db.getRepository(User);
    const oldEmail = `old-seed-${randomUUID()}@test.local`;
    // Deterministic reproduction: all replicas have observed that the row is absent.
    const old = await Promise.allSettled(
      [0, 1, 2].map(() =>
        users.save({
          email: oldEmail,
          name: 'Admin',
          passwordHash: 'test-only-hash',
          role: Role.ADMIN,
        }),
      ),
    );
    expect(old.filter((result) => result.status === 'rejected')).toHaveLength(
      2,
    );
    const oldEnv = process.env.ADMIN_EMAIL;
    const newEmail = `new-seed-${randomUUID()}@test.local`;
    process.env.ADMIN_EMAIL = newEmail;
    try {
      await Promise.all(
        apps.map((app) => seedAdmin(app.get(DataSource).getRepository(User))),
      );
      expect(await users.countBy({ email: newEmail })).toBe(1);
      evidence.adminSeed = {
        legacyRejected: 2,
        fixedSuccessfulReplicas: 3,
        adminRows: 1,
      };
    } finally {
      process.env.ADMIN_EMAIL = oldEnv;
    }
  });

  it('shares JWTs, and simultaneous registration returns one 201 and two 409s', async () => {
    const data = {
      name: 'Concurrent customer',
      email: `${randomUUID()}@test.local`,
      password: 'Customer123!',
    };
    const replies = await Promise.all(
      apps.map((_, i) => api(i).post('/api/v1/auth/register').send(data)),
    );
    expect(replies.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409, 409,
    ]);
    const token = replies.find((r) => r.status === 201)!.body.accessToken;
    for (let i = 0; i < 3; i++) {
      const me = await api(i)
        .get('/api/v1/users/me')
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(me.body.email).toBe(data.email);
    }
    evidence.registration = {
      statuses: replies.map((r) => r.status),
      jwtAcceptedOnReplicas: 3,
    };
  });

  it('blocks the sixth login globally, even when attempts alternate across replicas', async () => {
    const statuses = [];
    for (let n = 0; n < 6; n++) {
      const reply = await api(n % 3)
        .post('/api/v1/auth/login')
        .send({ email: 'absent@test.local', password: 'Wrong123!' });
      statuses.push(reply.status);
      if (n === 5)
        expect(Number(reply.headers['retry-after'])).toBeGreaterThan(0);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    evidence.loginProtection = { statuses, replicas: 3 };
  });

  it('shares uploaded image bytes and invalidates cached products on every replica', async () => {
    const image = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
      'base64',
    );
    const created = await api(0)
      .post('/api/v1/products')
      .auth(admin, { type: 'bearer' })
      .field('name', 'Shared image')
      .field('price', '12.00')
      .field('category', `req5-${randomUUID()}`)
      .attach('image', image, {
        filename: 'shared.png',
        contentType: 'image/png',
      })
      .expect(201);
    const { id, imageUrl } = created.body;
    for (let i = 0; i < 3; i++) {
      expect((await api(i).get(imageUrl).expect(200)).body).toEqual(image);
      expect(
        (await api(i).get(`/api/v1/products/${id}`).expect(200)).body.price,
      ).toBe('12.00');
    }
    await api(1)
      .patch(`/api/v1/products/${id}`)
      .auth(admin, { type: 'bearer' })
      .send({ price: '19.00' })
      .expect(200);
    for (let i = 0; i < 3; i++)
      expect(
        (await api(i).get(`/api/v1/products/${id}`).expect(200)).body.price,
      ).toBe('19.00');
    evidence.sharedState = {
      imageVerifiedOnReplicas: 3,
      newPriceVerifiedOnReplicas: 3,
    };
  });

  it('delivers each outbox event once to clients on all three different replicas', async () => {
    const clients = await Promise.all([0, 1, 2].map(connect));
    const message = event();
    const counts = [0, 0, 0];
    clients.forEach((socket, i) =>
      socket.on('order.created', (payload) => {
        if (payload.order.id === message.order.id) counts[i]++;
      }),
    );
    const row = await db.manager.transaction((tx) =>
      apps[0].get(EventsService).record(tx, 'order.created', message),
    );
    await Promise.all(apps.map((app) => app.get(EventsService).flush()));
    await until(() => counts.every((count) => count >= 1));
    await delay(300);
    expect(counts).toEqual([1, 1, 1]);
    expect(
      (await db.getRepository(OutboxEvent).findOneByOrFail({ id: row.id }))
        .publishedAt,
    ).not.toBeNull();
    evidence.realtime = {
      clientsOnDifferentReplicas: 3,
      deliveriesPerClient: counts,
    };
  });

  it('reproduces duplicate email delivery, then shares and deduplicates work across three workers', async () => {
    await channel.purgeQueue(EMAIL_QUEUE);
    const payload = event();
    const legacyId = randomUUID();
    let legacySends = 0;
    const legacy = await startEmailWorker(async () => {
      legacySends++;
    });
    workers.push(legacy);
    publish(payload, legacyId);
    publish(payload, legacyId);
    await channel.waitForConfirms();
    await until(() => legacySends === 2);
    await legacy.close();
    workers.splice(workers.indexOf(legacy), 1);

    const perWorker = [0, 0, 0];
    const sent: string[] = [];
    for (let i = 0; i < 3; i++)
      workers.push(
        await startEmailWorker(
          async (email) => {
            await delay(15);
            perWorker[i]++;
            sent.push(email.to);
          },
          new EmailDeliveryStore(db, `test-worker-${i}`),
        ),
      );
    const batch = Array.from({ length: 30 }, () => ({
      id: randomUUID(),
      payload: event(),
    }));
    for (const item of batch) {
      publish(item.payload, item.id);
      publish(item.payload, item.id);
    }
    await channel.waitForConfirms();
    await until(() => sent.length === 30);
    await until(
      async () => (await channel.checkQueue(EMAIL_QUEUE)).messageCount === 0,
    );
    await delay(300);
    expect(sent).toHaveLength(30);
    expect(new Set(sent).size).toBe(30);
    expect(perWorker.every((count) => count > 0)).toBe(true);
    // A fresh process still sees the durable receipt.
    const restartedStore = new EmailDeliveryStore(db, 'restarted-worker');
    expect(
      await restartedStore.deliverOnce(
        `${EMAIL_QUEUE}:${batch[0].id}`,
        async () => {
          throw new Error('must not resend');
        },
      ),
    ).toBe(false);
    evidence.workers = {
      legacySendsForOneMessageId: legacySends,
      published: 60,
      uniqueMessages: 30,
      emailsSent: sent.length,
      perWorker,
      dedupSurvivedRestart: true,
    };
  }, 20000);

  it('redelivers unfinished work when its consumer connection dies', async () => {
    await channel.purgeQueue(EMAIL_QUEUE);
    let received = false;
    const dying = await startEmailWorker(async () => {
      received = true;
      await new Promise<void>(() => {});
    });
    workers.push(dying);
    const id = randomUUID();
    publish(event(), id);
    await channel.waitForConfirms();
    await until(() => received);
    await dying.close();
    workers.splice(workers.indexOf(dying), 1);
    let recovered = 0;
    workers.push(
      await startEmailWorker(
        async () => {
          recovered++;
        },
        new EmailDeliveryStore(db, 'survivor'),
      ),
    );
    await until(() => recovered === 1);
    evidence.workerFailover = {
      unfinishedDeliveryRecovered: true,
      completed: recovered,
    };
  });
});
