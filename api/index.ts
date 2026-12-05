import { ExpressAdapter } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import express, { Express, Request, Response } from 'express';
import { AppModule } from '../dist/app.module.js';
import { configureArthaApp } from '../dist/app.setup.js';

let cachedExpressApp: Express | null = null;
let bootstrapPromise: Promise<Express> | null = null;

async function getExpressApp(): Promise<Express> {
  if (cachedExpressApp) {
    return cachedExpressApp;
  }

  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      const expressApp = express();
      const nestApp = await NestFactory.create(
        AppModule,
        new ExpressAdapter(expressApp),
      );
      configureArthaApp(nestApp);
      await nestApp.init();
      cachedExpressApp = expressApp;
      return expressApp;
    })().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }

  return bootstrapPromise;
}

export default async function handler(
  req: Request,
  res: Response,
): Promise<void> {
  const app = await getExpressApp();
  app(req, res);
}
