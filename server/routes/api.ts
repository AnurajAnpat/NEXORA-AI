import express from 'express';
import { getRuntimeConfig } from '../config/env.ts';
import {
  loadFirebaseConfig,
  verifyBearerToken,
  type VerifiedUserContext,
} from '../config/firebaseConfig.ts';
import { geminiService } from '../services/geminiService.ts';
import { getIrysService, IrysServiceError } from '../services/irysService.ts';
import {
  DuplicateTaskError,
  orchestratorService,
} from '../services/orchestratorService.ts';
import { taskEventBus } from '../services/taskEventBus.ts';
import { FirestoreRestError } from '../storage/firestoreRestClient.ts';
import {
  BlackboardConflictError,
  createUserRepositories,
  DuplicateMemoryError,
} from '../storage/repositories.ts';
import { collectHostHardwareTelemetry } from '../services/hardwareService.ts';
import { errorLogService } from '../services/errorLogService.ts';
import { interpretAssistantCommand } from '../services/commandService.ts';
import type {
  MemoryCategory,
  MemorySourceType,
  OperatingMode,
  SystemReadinessReport,
  SystemStatusResponse,
} from '../../src/shared/types.ts';

const VALID_MEMORY_CATEGORIES: readonly MemoryCategory[] = [
  'task_context',
  'research_finding',
  'analysis_insight',
  'evaluation_note',
];

const VALID_SOURCE_TYPES: readonly MemorySourceType[] = [
  'user_entry',
  'gemini_output',
  'demonstration_seed',
];

const VALID_AGENT_IDS = new Set([
  'agent_orchestrator',
  'agent_research',
  'agent_analysis',
  'agent_evaluation',
]);

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

/* Simple per-caller sliding-window rate limiter */
const rateWindows = new Map<string, number[]>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const timestamps = (rateWindows.get(key) ?? []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    rateWindows.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  rateWindows.set(key, timestamps);
  return true;
}

export interface AuthenticatedRequest extends express.Request {
  userContext?: VerifiedUserContext | null;
  allowDevEphemeral?: boolean;
}

/**
 * Auth middleware:
 * - Production (`NODE_ENV === 'production'`): STRICTLY fail-closed (401 without valid Firebase Bearer token).
 * - Non-production dev preview:
 *   - If an Authorization header IS sent -> strictly validate via verifyBearerToken (401 if invalid).
 *   - If NO Authorization header is sent -> route ONLY to isolated in-memory dev preview session (never Firestore).
 */
export async function requireAuthIfFirebaseEnabled(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction,
): Promise<void> {
  const firebaseCfg = loadFirebaseConfig();
  if (!firebaseCfg) {
    req.userContext = null;
    req.allowDevEphemeral = true;
    next();
    return;
  }

  const isProd = getRuntimeConfig().nodeEnv === 'production';
  const hasAuthHeader = Boolean(req.headers.authorization?.trim());

  if (!hasAuthHeader && !isProd) {
    req.userContext = null;
    req.allowDevEphemeral = true;
    next();
    return;
  }

  const user = await verifyBearerToken(req.headers.authorization);
  if (!user) {
    res.status(401).json({
      error:
        'Authentication required. Sign in with your verified Google account to access persistent workspace data.',
    });
    return;
  }

  req.userContext = user;
  req.allowDevEphemeral = false;
  next();
}

function getReposForReq(req: AuthenticatedRequest) {
  return createUserRepositories(req.userContext ?? null, {
    allowDevEphemeral: Boolean(req.allowDevEphemeral),
  });
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // 1. System & Capabilities Health (Public safe summary — zero secrets)
  router.get('/health', (_req, res) => {
    const firebaseCfg = loadFirebaseConfig();
    const runtime = getRuntimeConfig();
    const devPreviewAvailable = runtime.nodeEnv !== 'production';
    const irysStatus = getIrysService().getStatus();

    const payload: SystemStatusResponse = {
      appName: 'NEXORA AI',
      phase: 'Phase 7–8 — NEXORA AI Identity, Personal AI System & Cross-Platform Readiness',
      environment: runtime.nodeEnv,
      storage: firebaseCfg
        ? {
            engine: 'Firebase Firestore (Server-Side REST Adapter)',
            persistent: true,
            connected: true,
            devPreviewAvailable,
            projectId: firebaseCfg.projectId,
            databaseId: firebaseCfg.firestoreDatabaseId,
            notice:
              'Signed-in sessions persist to Firestore per UID under deployed firestore.rules. Unauthenticated dev preview uses isolated in-memory session storage.',
          }
        : {
            engine: 'InMemoryRepository (Fallback)',
            persistent: false,
            connected: false,
            devPreviewAvailable,
            notice:
              'Firebase Firestore is not configured. Running in non-persistent in-memory mode.',
          },
      gemini: geminiService.getStatus(),
      irys: irysStatus,
    };
    res.json(payload);
  });

  // 1b. Cloud Container Readiness & Runtime Diagnostics (No PII / No secrets)
  router.get('/health/ready', (_req, res) => {
    const firebaseCfg = loadFirebaseConfig();
    const geminiConfigured = geminiService.getStatus().configured;
    const report: SystemReadinessReport = {
      status: geminiConfigured ? 'ready' : 'degraded',
      uptimeSeconds: Math.floor(process.uptime()),
      startedAt: errorLogService.startedAt,
      activeSseClients: taskEventBus.getActiveSubscriberCount(),
      activeOrchestrations: orchestratorService.getActiveOrchestrationCount(),
      recoveredInterruptedTasks: errorLogService.recoveredInterruptedTasks,
      operatingModeSupport: {
        local: true,
        cloud: Boolean(firebaseCfg || geminiConfigured),
      },
      hardware: collectHostHardwareTelemetry(),
      recentErrors: errorLogService.list(),
    };
    res.json(report);
  });

  // Protect all workspace data & execution routes (fail-closed in production)
  router.use(requireAuthIfFirebaseEnabled);

  // 1c. Authenticated Hardware Telemetry & Error History
  router.get('/system/hardware', (_req, res) => {
    res.json({ hardware: collectHostHardwareTelemetry() });
  });

  router.get('/system/errors', (_req, res) => {
    res.json({ errors: errorLogService.list() });
  });

  // 1d. Controlled Personal Assistant Command Interpreter (No shell execution)
  router.post('/commands/interpret', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const input = typeof body?.input === 'string' ? body.input.slice(0, 4000) : '';
    const proposal = interpretAssistantCommand(input);
    res.json({ proposal });
  });

  // 2. Real-Time SSE Task Execution Stream (isolated per verified UID or dev session)
  router.get('/nexus/events', (req: AuthenticatedRequest, res) => {
    const ownerKey = req.userContext?.uid ?? '__dev_preview__';
    const taskIdFilter =
      typeof req.query.taskId === 'string' && VALID_ID_REGEX.test(req.query.taskId)
        ? req.query.taskId
        : undefined;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent('connected', {
      ownerScoped: Boolean(req.userContext?.uid),
      timestamp: new Date().toISOString(),
    });

    const unsubscribe = taskEventBus.subscribe(
      ownerKey,
      (payload) => {
        writeEvent('task_update', {
          taskId: payload.taskId,
          eventType: payload.eventType,
          timestamp: payload.timestamp,
          message: payload.message,
          task: payload.taskSnapshot,
        });
      },
      taskIdFilter,
    );

    const heartbeat = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 20_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  });

  // 3. Agents
  router.get('/agents', async (req: AuthenticatedRequest, res, next) => {
    try {
      const repos = getReposForReq(req);
      const agents = await orchestratorService.listAgents(repos);
      res.json({ agents });
    } catch (err) {
      next(err);
    }
  });

  // 4. NEXUS Core Tasks
  router.get('/nexus/tasks', async (req: AuthenticatedRequest, res, next) => {
    try {
      const repos = getReposForReq(req);
      await orchestratorService.recoverInterruptedTasks(repos);
      const tasks = await orchestratorService.listTasks(repos);
      res.json({
        tasks,
        persistence: {
          persistent: repos.persistent,
          engine: repos.engine,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/nexus/tasks/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(id)) {
        res.status(400).json({ error: 'Valid Task ID is required.' });
        return;
      }
      const repos = getReposForReq(req);
      const task = await orchestratorService.getTask(repos, id);
      if (!task) {
        res.status(404).json({ error: `Task "${id}" was not found.` });
        return;
      }
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.post('/nexus/tasks', async (req: AuthenticatedRequest, res, next) => {
    try {
      const callerKey = req.userContext?.uid || req.ip || 'anon';
      if (!checkRateLimit(`tasks:${callerKey}`, 10, 60_000)) {
        res.status(429).json({
          error: 'Task rate limit reached (max 10 orchestrations per minute).',
        });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
      const title = typeof body?.title === 'string' ? body.title.trim() : undefined;

      if (prompt.length < 10) {
        res.status(400).json({
          error: 'Please provide a clear task prompt of at least 10 characters.',
        });
        return;
      }
      if (prompt.length > 4000) {
        res.status(400).json({
          error: 'Task prompt cannot exceed 4,000 characters.',
        });
        return;
      }
      if (title && title.length > 140) {
        res.status(400).json({
          error: 'Task title cannot exceed 140 characters.',
        });
        return;
      }

      let assignedAgentIds: string[] | undefined;
      if (Array.isArray(body?.assignedAgentIds)) {
        assignedAgentIds = body.assignedAgentIds
          .filter((id): id is string => typeof id === 'string')
          .filter((id) => VALID_AGENT_IDS.has(id));
      }

      let attachedMemoryIds: string[] = [];
      if (Array.isArray(body?.attachedMemoryIds)) {
        attachedMemoryIds = body.attachedMemoryIds
          .filter((id): id is string => typeof id === 'string')
          .filter((id) => VALID_ID_REGEX.test(id))
          .slice(0, 10);
      }

      const rawLimit =
        typeof body?.memoryContextLimit === 'number'
          ? body.memoryContextLimit
          : 4;
      const memoryContextLimit = Math.max(0, Math.min(8, Math.floor(rawLimit)));

      const rawRetries =
        typeof body?.maxRetries === 'number' ? body.maxRetries : 1;
      const maxRetries = Math.max(0, Math.min(2, Math.floor(rawRetries)));

      const geminiStatus = geminiService.getStatus();
      if (!geminiStatus.configured) {
        res.status(503).json({
          error:
            'Google Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to execute AI orchestrations.',
        });
        return;
      }

      const task = await orchestratorService.startTask(
        {
          prompt,
          title,
          assignedAgentIds,
          attachedMemoryIds,
          memoryContextLimit,
          maxRetries,
          autoSaveInsight: Boolean(body?.autoSaveInsight),
          anchorToIrys: Boolean(body?.anchorToIrys),
        },
        req.userContext ?? null,
        { allowDevEphemeral: Boolean(req.allowDevEphemeral) },
      );

      res.status(202).json({ task });
    } catch (err) {
      if (err instanceof DuplicateTaskError) {
        res.status(409).json({
          error: err.message,
          existingTaskId: err.existingTaskId,
        });
        return;
      }
      next(err);
    }
  });

  router.post('/nexus/tasks/:id/cancel', async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(id)) {
        res.status(400).json({ error: 'Valid Task ID is required.' });
        return;
      }
      const repos = getReposForReq(req);
      const task = await orchestratorService.cancelTask(
        repos,
        req.userContext ?? null,
        id,
      );
      if (!task) {
        res.status(404).json({ error: `Task "${id}" was not found.` });
        return;
      }
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.post('/nexus/tasks/:id/retry', async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(id)) {
        res.status(400).json({ error: 'Valid Task ID is required.' });
        return;
      }
      const callerKey = req.userContext?.uid || req.ip || 'anon';
      if (!checkRateLimit(`tasks:${callerKey}`, 10, 60_000)) {
        res.status(429).json({
          error: 'Task rate limit reached (max 10 orchestrations per minute).',
        });
        return;
      }

      const geminiStatus = geminiService.getStatus();
      if (!geminiStatus.configured) {
        res.status(503).json({
          error: 'Google Gemini API key is not configured on the server.',
        });
        return;
      }

      const repos = getReposForReq(req);
      const retried = await orchestratorService.retryTask(
        repos,
        req.userContext ?? null,
        id,
        { allowDevEphemeral: Boolean(req.allowDevEphemeral) },
      );
      if (!retried) {
        res.status(404).json({ error: `Task "${id}" was not found.` });
        return;
      }
      res.status(202).json({ task: retried });
    } catch (err) {
      if (err instanceof DuplicateTaskError) {
        res.status(409).json({
          error: err.message,
          existingTaskId: err.existingTaskId,
        });
        return;
      }
      next(err);
    }
  });

  // 5. Persistent Memory Engine
  router.get('/memories', async (req: AuthenticatedRequest, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const tag = typeof req.query.tag === 'string' ? req.query.tag : undefined;
      const rawCategory =
        typeof req.query.category === 'string' ? req.query.category : 'all';

      const category: MemoryCategory | 'all' =
        rawCategory === 'all' ||
        VALID_MEMORY_CATEGORIES.includes(rawCategory as MemoryCategory)
          ? (rawCategory as MemoryCategory | 'all')
          : 'all';

      const repos = getReposForReq(req);
      const memories = await repos.memories.list(q, category, tag);
      res.json({
        memories,
        persistence: {
          persistent: repos.persistent,
          engine: repos.engine,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/memories', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const title = typeof body?.title === 'string' ? body.title.trim() : '';
      const content =
        typeof body?.content === 'string' ? body.content.trim() : '';
      const rawCategory =
        typeof body?.category === 'string' ? body.category : 'task_context';
      const rawSource =
        typeof body?.sourceType === 'string' ? body.sourceType : 'user_entry';
      const taskId =
        typeof body?.taskId === 'string' && VALID_ID_REGEX.test(body.taskId.trim())
          ? body.taskId.trim()
          : undefined;
      const provenance =
        typeof body?.provenance === 'string' && body.provenance.trim()
          ? body.provenance.trim().slice(0, 200)
          : undefined;

      if (title.length < 3 || title.length > 140) {
        res.status(400).json({
          error: 'Memory title must be between 3 and 140 characters.',
        });
        return;
      }
      if (content.length < 8 || content.length > 4000) {
        res.status(400).json({
          error: 'Memory content must be between 8 and 4,000 characters.',
        });
        return;
      }
      if (!VALID_MEMORY_CATEGORIES.includes(rawCategory as MemoryCategory)) {
        res.status(400).json({ error: 'Invalid memory category provided.' });
        return;
      }

      const sourceType: MemorySourceType = VALID_SOURCE_TYPES.includes(
        rawSource as MemorySourceType,
      )
        ? (rawSource as MemorySourceType)
        : 'user_entry';

      const tags = Array.isArray(body?.tags)
        ? Array.from(
            new Set(
              body.tags
                .filter((t): t is string => typeof t === 'string')
                .map((t) => t.trim().toLowerCase().slice(0, 40))
                .filter(Boolean),
            ),
          ).slice(0, 8)
        : [];

      const repos = getReposForReq(req);
      const memory = await repos.memories.create({
        taskId,
        title,
        content,
        category: rawCategory as MemoryCategory,
        tags,
        sourceType,
        provenance:
          provenance ||
          (taskId ? `${sourceType} linked to ${taskId}` : `${sourceType} manual entry`),
      });

      res.status(201).json({ memory });
    } catch (err) {
      if (err instanceof DuplicateMemoryError) {
        res.status(409).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.patch('/memories/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(id)) {
        res.status(400).json({ error: 'Valid memory ID is required.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const patch: {
        title?: string;
        content?: string;
        category?: MemoryCategory;
        tags?: string[];
      } = {};

      if (body?.title !== undefined) {
        if (typeof body.title !== 'string' || body.title.trim().length < 3 || body.title.trim().length > 140) {
          res.status(400).json({ error: 'Memory title must be 3 to 140 characters.' });
          return;
        }
        patch.title = body.title.trim();
      }
      if (body?.content !== undefined) {
        if (typeof body.content !== 'string' || body.content.trim().length < 8 || body.content.trim().length > 4000) {
          res.status(400).json({ error: 'Memory content must be 8 to 4,000 characters.' });
          return;
        }
        patch.content = body.content.trim();
      }
      if (body?.category !== undefined) {
        if (typeof body.category !== 'string' || !VALID_MEMORY_CATEGORIES.includes(body.category as MemoryCategory)) {
          res.status(400).json({ error: 'Invalid memory category provided.' });
          return;
        }
        patch.category = body.category as MemoryCategory;
      }
      if (body?.tags !== undefined) {
        if (!Array.isArray(body.tags)) {
          res.status(400).json({ error: 'Tags must be an array of strings.' });
          return;
        }
        patch.tags = Array.from(
          new Set(
            body.tags
              .filter((t): t is string => typeof t === 'string')
              .map((t) => t.trim().toLowerCase().slice(0, 40))
              .filter(Boolean),
          ),
        ).slice(0, 8);
      }

      const repos = getReposForReq(req);
      const updated = await repos.memories.update(id, patch);
      if (!updated) {
        res.status(404).json({ error: `Memory record "${id}" was not found.` });
        return;
      }
      res.json({ memory: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/memories/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!VALID_ID_REGEX.test(id)) {
        res.status(400).json({ error: 'Valid memory ID is required.' });
        return;
      }
      const repos = getReposForReq(req);
      const removed = await repos.memories.delete(id);
      if (!removed) {
        res.status(404).json({ error: `Memory record "${id}" was not found.` });
        return;
      }
      res.json({ deleted: true, id });
    } catch (err) {
      next(err);
    }
  });

  // 6. Irys Integration (Live SDK + Fallback Adapter)
  router.get('/irys/status', async (req: AuthenticatedRequest, res, next) => {
    try {
      const repos = getReposForReq(req);
      const status = await getIrysService().getDetailedStatus(repos.irysLogs);
      res.json({ status });
    } catch (err) {
      next(err);
    }
  });

  router.get('/irys/logs', async (req: AuthenticatedRequest, res, next) => {
    try {
      const repos = getReposForReq(req);
      const logs = await getIrysService().listLogs(repos.irysLogs);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  router.post('/irys/check', async (req: AuthenticatedRequest, res, next) => {
    try {
      const callerKey = req.userContext?.uid || req.ip || 'anon';
      if (!checkRateLimit(`irys:${callerKey}`, 15, 60_000)) {
        res.status(429).json({ error: 'Irys check rate limit reached.' });
        return;
      }
      const repos = getReposForReq(req);
      const irys = getIrysService();
      const status = await irys.runConnectionCheck(repos.irysLogs);
      const logs = await irys.listLogs(repos.irysLogs);
      res.json({ status, logs });
    } catch (err) {
      next(err);
    }
  });

  router.post('/irys/prepare-preview', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const taskId = typeof body?.taskId === 'string' ? body.taskId.trim() : '';
      if (!VALID_ID_REGEX.test(taskId)) {
        res.status(400).json({ error: 'A valid taskId is required.' });
        return;
      }
      const repos = getReposForReq(req);
      const task = await orchestratorService.getTask(repos, taskId);
      if (!task) {
        res.status(404).json({ error: `Task "${taskId}" was not found.` });
        return;
      }
      const preview = await getIrysService().preparePayloadPreview(
        task,
        repos.irysLogs,
      );
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  router.post('/irys/upload', async (req: AuthenticatedRequest, res, next) => {
    try {
      const callerKey = req.userContext?.uid || req.ip || 'anon';
      if (!checkRateLimit(`irys:${callerKey}`, 15, 60_000)) {
        res.status(429).json({ error: 'Irys upload rate limit reached.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const artifactType = body?.artifactType;
      const targetId = typeof body?.id === 'string' ? body.id.trim() : '';
      if (!VALID_ID_REGEX.test(targetId)) {
        res.status(400).json({ error: 'A valid artifact id is required.' });
        return;
      }
      if (body?.consentConfirmed !== true) {
        res.status(400).json({
          error:
            'Explicit user consent (consentConfirmed: true) is required before uploading artifacts to Irys.',
        });
        return;
      }

      const repos = getReposForReq(req);
      const irys = getIrysService();

      if (artifactType === 'task') {
        const task = await repos.tasks.getById(targetId);
        if (!task) {
          res.status(404).json({ error: `Task "${targetId}" was not found.` });
          return;
        }
        const result = await irys.uploadTaskArtifact(
          task,
          repos.irysLogs,
          repos.tasks,
        );
        res.json({
          ...result,
          status: await irys.getDetailedStatus(repos.irysLogs),
        });
        return;
      }

      if (artifactType === 'memory') {
        const memory = await repos.memories.getById(targetId);
        if (!memory) {
          res.status(404).json({ error: `Memory "${targetId}" was not found.` });
          return;
        }
        const result = await irys.uploadMemoryArtifact(
          memory,
          repos.irysLogs,
          repos.memories,
        );
        res.json({
          ...result,
          status: await irys.getDetailedStatus(repos.irysLogs),
        });
        return;
      }

      res.status(400).json({
        error: 'artifactType must be either "task" or "memory".',
      });
    } catch (err) {
      if (err instanceof IrysServiceError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.post('/irys/retrieve', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const txId = typeof body?.txId === 'string' ? body.txId.trim() : '';
      const repos = getReposForReq(req);
      const result = await getIrysService().retrieveByTxId(txId, repos.irysLogs);
      res.json(result);
    } catch (err) {
      if (err instanceof IrysServiceError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.post('/irys/upload-stub', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const label =
        typeof body?.label === 'string' && body.label.trim()
          ? body.label.trim().slice(0, 120)
          : 'Unnamed Payload';
      const repos = getReposForReq(req);
      const log = await getIrysService().attemptUploadStub(label, repos.irysLogs);
      res.status(501).json({
        error:
          'Direct stub upload rejected. Configure IRYS_PRIVATE_KEY and use explicit task/memory upload.',
        log,
      });
    } catch (err) {
      next(err);
    }
  });

  // 7. Persistent Conversation Threads (Workspace History & Task Association)
  router.get('/conversations', async (req: AuthenticatedRequest, res, next) => {
    try {
      const repos = getReposForReq(req);
      const conversations = await repos.conversations.list();
      res.json({ conversations });
    } catch (err) {
      next(err);
    }
  });

  router.post('/conversations', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const title =
        typeof body?.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 140)
          : 'NEXORA AI Assistant Session';
      const mode: OperatingMode =
        body?.mode === 'local' ? 'local' : 'cloud';
      const linkedTaskIds = Array.isArray(body?.linkedTaskIds)
        ? body.linkedTaskIds
            .filter((id): id is string => typeof id === 'string')
            .filter((id) => VALID_ID_REGEX.test(id))
            .slice(0, 20)
        : [];
      const repos = getReposForReq(req);
      const conversation = await repos.conversations.create({
        title,
        mode,
        linkedTaskIds,
      });
      res.status(201).json({ conversation });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/conversations/:id/messages',
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const id = String(req.params.id || '').trim();
        if (!VALID_ID_REGEX.test(id)) {
          res.status(400).json({ error: 'Valid conversation ID is required.' });
          return;
        }
        const body = req.body as Record<string, unknown>;
        const role =
          body?.role === 'assistant' || body?.role === 'system'
            ? body.role
            : 'user';
        const content =
          typeof body?.content === 'string' ? body.content.trim() : '';
        if (!content || content.length > 4000) {
          res.status(400).json({
            error: 'Message content must be between 1 and 4,000 characters.',
          });
          return;
        }
        const linkedTaskId =
          typeof body?.linkedTaskId === 'string' &&
          VALID_ID_REGEX.test(body.linkedTaskId.trim())
            ? body.linkedTaskId.trim()
            : undefined;
        const usedMemoryIds = Array.isArray(body?.usedMemoryIds)
          ? body.usedMemoryIds
              .filter((m): m is string => typeof m === 'string')
              .filter((m) => VALID_ID_REGEX.test(m))
              .slice(0, 8)
          : undefined;
        const verificationLabel =
          body?.verificationLabel === 'verified_synthesis' ||
          body?.verificationLabel === 'generated_response' ||
          body?.verificationLabel === 'system_notice'
            ? body.verificationLabel
            : undefined;
        const title =
          typeof body?.title === 'string' && body.title.trim()
            ? body.title.trim().slice(0, 140)
            : undefined;

        const repos = getReposForReq(req);
        const updated = await repos.conversations.appendMessage(
          id,
          {
            role,
            content,
            ...(linkedTaskId ? { linkedTaskId } : {}),
            ...(usedMemoryIds ? { usedMemoryIds } : {}),
            ...(verificationLabel ? { verificationLabel } : {}),
          },
          { linkedTaskId, title },
        );
        if (!updated) {
          res
            .status(404)
            .json({ error: `Conversation "${id}" was not found.` });
          return;
        }
        res.json({ conversation: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/conversations/:id',
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const id = String(req.params.id || '').trim();
        if (!VALID_ID_REGEX.test(id)) {
          res.status(400).json({ error: 'Valid conversation ID is required.' });
          return;
        }
        const repos = getReposForReq(req);
        const deleted = await repos.conversations.delete(id);
        if (!deleted) {
          res
            .status(404)
            .json({ error: `Conversation "${id}" was not found.` });
          return;
        }
        res.json({ deleted: true, id });
      } catch (err) {
        next(err);
      }
    },
  );

  // Map FirestoreRestError / BlackboardConflictError status cleanly
  router.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (err instanceof FirestoreRestError || err instanceof BlackboardConflictError) {
        errorLogService.record('storage', err.message, err.statusCode);
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      next(err);
    },
  );

  return router;
}
