import { HttpStatus, ValidationPipe, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import type { NextFunction, Request, Response } from 'express';
import { instanceId } from './health/health.controller.js';
import { correlateRequest } from './observability/request-log.js';
import { observeHttp } from './observability/http-metrics.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';

// Shared by main.ts and the e2e tests, so the tests run the exact production setup.
export function setupApp(app: NestExpressApplication) {
  // Trust only the rightmost configured proxy hops, never an arbitrary client header.
  const proxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (proxyHops > 0) app.set('trust proxy', proxyHops);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Instance-Id', instanceId);
    next();
  });
  app.use(observeHttp);
  app.use(correlateRequest);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({
    origin: (
      process.env.FRONTEND_ORIGINS ??
      'http://localhost:5173,http://localhost:4173'
    )
      .split(',')
      .map((origin) => origin.trim()),
    exposedHeaders: ['ETag', 'X-Instance-Id', 'X-Correlation-Id'],
  });
  // Express adds an ETag (a fingerprint of the body) to every response. When the
  // client sends it back in If-None-Match and nothing changed, the answer is 304
  // with no body. This line only states that default openly.
  app.set('etag', 'weak');
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useStaticAssets('uploads', { prefix: '/uploads' });

  const config = new DocumentBuilder()
    .setTitle('E-Commerce API')
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    'api/docs',
    app,
    SwaggerModule.createDocument(app, config),
  );
  return app;
}
