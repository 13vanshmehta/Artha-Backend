import { ExpressAdapter } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import express, { Express, Request, Response } from 'express';
import { AppModule } from './app.module';
import { configureArthaApp } from './app.setup';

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
        { bodyParser: false },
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

export async function handler(req: Request, res: Response): Promise<void> {
  const app = await getExpressApp();
  await new Promise<void>((resolve) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    app(req, res);
  });
}
