import type { RequestHandler } from 'express';
import { Counter, Histogram, Registry } from '@prometheus-io/client';
import { instanceId } from '../health/health.controller.js';

const registry = new Registry();
registry.setDefaultLabels({ replica: instanceId });

const requests = new Counter({
  name: 'ecommerce_http_requests_total',
  help: 'Completed HTTP responses, by status code.',
  labelNames: ['status'],
  registers: [registry],
});

const duration = new Histogram({
  name: 'ecommerce_http_request_duration_seconds',
  help: 'Time to finish an HTTP response, in seconds.',
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

export const observeHttp: RequestHandler = async (req, res, next) => {
  if (req.method === 'GET' && req.path === '/internal/metrics') {
    res.setHeader('Content-Type', registry.contentType);
    res.send(await registry.metrics());
    return;
  }
  if (req.path !== '/api/v1/health/live' && req.path !== '/api/v1/health/ready') {
    const stopTimer = duration.startTimer();
    res.once('finish', () => {
      requests.inc({ status: String(res.statusCode) });
      stopTimer();
    });
  }
  next();
};
