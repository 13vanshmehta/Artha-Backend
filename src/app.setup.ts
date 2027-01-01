import {
  BadRequestException,
  INestApplication,
  RequestMethod,
  ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, NextFunction, Request, Response, urlencoded } from 'express';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { resolveTrustedProxyHops } from './common/guards/ip-throttler.guard';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { CorrelationIdMiddleware } from './common/middleware/correlation-id.middleware';
import { ValidatedEnvConfig } from './config/env.validation';

const MAX_REQUEST_BODY_SIZE = '2mb';

export function configureArthaApp(app: INestApplication): void {
  const configService = app.get(ConfigService<ValidatedEnvConfig, true>);
  const nodeEnv = configService.get('NODE_ENV', { infer: true });

  const httpAdapter = app.getHttpAdapter().getInstance();
  if (httpAdapter && typeof httpAdapter.disable === 'function') {
    httpAdapter.disable('x-powered-by');
  }
  // Keep Express's own req.ip consistent with extractClientIp (BE-03): trust
  // exactly the configured number of proxy hops, never the whole header.
  if (httpAdapter && typeof httpAdapter.set === 'function') {
    httpAdapter.set('trust proxy', resolveTrustedProxyHops());
  }

  // Correlation ID tracing & express body parsing
  const correlationMiddleware = new CorrelationIdMiddleware();
  app.use((req: Request, res: Response, next: NextFunction) =>
    correlationMiddleware.use(req, res, next),
  );
  app.use(json({ limit: MAX_REQUEST_BODY_SIZE }));
  app.use(urlencoded({ extended: true, limit: MAX_REQUEST_BODY_SIZE }));

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (nodeEnv === 'production') {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }
    next();
  });

  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: '/auth/telegram/callback', method: RequestMethod.GET },
      ...['/invite/:token','/group/invite/:token','/pay/:token'].map(path=>({path,method:RequestMethod.GET})),
      { path: '/', method: RequestMethod.GET },
      { path: '/health', method: RequestMethod.GET },
      { path: '/health/live', method: RequestMethod.GET },
      { path: '/health/ready', method: RequestMethod.GET },
    ],
  });

  const corsOrigins = configService.get('CORS_ORIGINS', { infer: true });
  app.enableCors({
    origin: (
      requestOrigin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Native mobile clients, curl and server-to-server calls send no Origin;
      // CORS only governs browsers, so those are always allowed.
      if (!requestOrigin) return callback(null, true);
      // Outside production any origin may call (local web tooling). In
      // production a browser origin must be listed explicitly: an empty list
      // means "no browser origins", never "every origin".
      if (nodeEnv !== 'production' || corsOrigins?.includes(requestOrigin)) {
        return callback(null, true);
      }
      // Omit CORS headers (the browser blocks the call) rather than erroring.
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    // Every header the app sends must be listed, or the browser (the PWA)
    // blocks the request before it is made. Native apps are not affected.
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'X-Correlation-Id',
      'X-Artha-Client',
      'X-Artha-App-Key',
      'X-Chat-Device',
      'Idempotency-Key',
    ],
    exposedHeaders: ['X-Correlation-Id'],
    // Auth is a Bearer token, never a cookie, so credentialed CORS is not needed.
    credentials: false,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: (errors: ValidationError[]) => {
        const collectMessages = (errs: ValidationError[]): string[] =>
          errs.flatMap((err) => {
            const own = err.constraints ? Object.values(err.constraints) : [];
            const nested = err.children?.length ? collectMessages(err.children) : [];
            const combined = [...own, ...nested];
            return combined.length > 0 ? combined : [`Invalid ${err.property}`];
          });
        const messages = Array.from(new Set(collectMessages(errors)));
        return new BadRequestException({
          errorCode: 'VALIDATION_ERROR',
          message: messages.length === 1 ? messages[0] : messages,
        });
      },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Artha Authentication & Financial API')
      .setDescription(
        'Production authentication, email OTP verification, OAuth 2.0 / OIDC, rotating refresh tokens, session management, and resource-level authorization for Artha — Know. Spend. Grow.',
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/v1/docs', app, document);
  }
}
