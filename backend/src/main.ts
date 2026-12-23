import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { DatabaseErrorFilter } from './common/errors';

// Decides what "today" means for documents that arrive without a date.
process.env.TZ = process.env.APP_TIMEZONE || 'Asia/Karachi';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new DatabaseErrorFilter(app.get(HttpAdapterHost).httpAdapter));

  // Serve the built React app, sending page addresses such as /products to index.html.
  const web = resolve(process.env.WEB_DIR || join(__dirname, '../../frontend/dist'));
  if (existsSync(join(web, 'index.html'))) {
    app.useStaticAssets(web);
    app.use((req: { method: string; path: string }, res: { sendFile(path: string, options: object): void }, next: () => void) => {
      const isPage = req.method === 'GET' && !/^\/api(\/|$)/.test(req.path) && !req.path.includes('.');
      if (isPage) res.sendFile('index.html', { root: web });
      else next();
    });
  }
  // Passed through as text: a host may give a socket path here rather than a port number.
  await app.listen(process.env.PORT || 8080);
}
bootstrap();
