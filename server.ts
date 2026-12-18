import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { getRuntimeConfig } from './server/config/env.ts';
import { createApiRouter } from './server/routes/api.ts';
import { errorLogService } from './server/services/errorLogService.ts';
import { orchestratorService } from './server/services/orchestratorService.ts';

async function bootstrapServer() {
  const config = getRuntimeConfig();
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Lightweight structured API access log (never logs headers, tokens, or payloads)
  app.use('/api', (req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      const durationMs = Date.now() - start;
      if (req.path !== '/nexus/events' && (config.nodeEnv === 'production' || res.statusCode >= 400)) {
        console.log(
          JSON.stringify({
            ts: new Date().toISOString(),
            method: req.method,
            path: req.path,
            status: res.statusCode,
            durationMs,
          }),
        );
      }
    });
    next();
  });

  // Mount backend API routes
  app.use('/api', createApiRouter());

  // Centralized API error handler
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (!req.path.startsWith('/api')) {
        next(err);
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Internal server error.';
      const statusCode =
        typeof (err as { statusCode?: unknown })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 500;
      errorLogService.record('api', message, statusCode);
      res.status(statusCode).json({ error: message });
    },
  );

  if (config.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `MYRA NEXUS × IRYS server listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`,
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const cancelledCount = orchestratorService.cancelAllActive();
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        event: 'graceful_shutdown',
        signal,
        cancelledActiveTasks: cancelledCount,
      }),
    );
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrapServer().catch((err) => {
  console.error('Failed to start MYRA NEXUS × IRYS server:', err);
  process.exit(1);
});
