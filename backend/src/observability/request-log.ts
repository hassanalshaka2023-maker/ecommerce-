import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type { RequestHandler } from 'express';

const storage = new AsyncLocalStorage<string>();
const instance = hostname();
const correlationPattern =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

export function validCorrelationId(value: unknown): string | undefined {
  return typeof value === 'string' && correlationPattern.test(value)
    ? value
    : undefined;
}

export function currentCorrelationId(): string | undefined {
  return storage.getStore();
}

type LogFields = {
  correlation_id?: string;
  method?: string;
  status?: number;
  attempt?: number;
};

type LogEvent =
  | 'api.ready'
  | 'api.startup_failed'
  | 'http.request.started'
  | 'http.request.completed'
  | 'outbox.published'
  | 'outbox.publish_failed'
  | 'worker.ready'
  | 'worker.startup_failed'
  | 'worker.shutdown_failed'
  | 'email.received'
  | 'email.sent'
  | 'email.duplicate_skipped'
  | 'email.retry_scheduled'
  | 'email.dead_lettered'
  | 'email.requeue';

export function writeLog(
  service: 'api' | 'worker',
  event: LogEvent,
  fields: LogFields = {},
) {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      service,
      instance,
      event,
      ...fields,
    }),
  );
}

export const correlateRequest: RequestHandler = (req, res, next) => {
  if (
    req.path === '/api/v1/health/live' ||
    req.path === '/api/v1/health/ready'
  ) {
    next();
    return;
  }

  // Generate the ID here. An incoming header could contain credentials or arbitrary text.
  const id = randomUUID();
  const fields = { correlation_id: id, method: req.method };
  res.setHeader('X-Correlation-Id', id);
  writeLog('api', 'http.request.started', fields);
  res.once('finish', () => {
    writeLog('api', 'http.request.completed', {
      ...fields,
      status: res.statusCode,
    });
  });
  storage.run(id, next);
};
