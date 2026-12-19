
import express from 'express';
import { createApiRouter } from '../server/routes/api.ts';
import { errorLogService } from '../server/services/errorLogService.ts';
import { getRuntimeConfig } from '../server/config/env.ts';

const app = express();

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

const config = getRuntimeConfig();

app.use('/api', createApiRouter());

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

    res.status(statusCode).json({
      error: config.nodeEnv === 'production'
        ? 'Internal server error.'
        : message,
    });
  },
);

export default app;
