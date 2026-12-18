import assert from 'node:assert/strict';
import http from 'node:http';
import test, { mock } from 'node:test';
import express from 'express';
import { createApiRouter } from '../server/routes/api.ts';
import { geminiService } from '../server/services/geminiService.ts';
import {
  IrysLiveAdapter,
  IrysPlaceholderAdapter,
  IrysServiceError,
} from '../server/services/irysService.ts';
import { selectRelevantMemories } from '../server/services/memoryRelevance.ts';
import {
  DuplicateTaskError,
  orchestratorService,
} from '../server/services/orchestratorService.ts';
import { taskEventBus } from '../server/services/taskEventBus.ts';
import { FirestoreRestError } from '../server/storage/firestoreRestClient.ts';
import {
  BlackboardConflictError,
  createUserRepositories,
  InMemoryIrysLogRepository,
  InMemoryTaskRepository,
} from '../server/storage/repositories.ts';
import type { MemoryRecord, NexusTask } from '../src/shared/types.ts';

test('Blackboard optimistic concurrency rejects stale version saves with 409 conflict', async () => {
  const repo = new InMemoryTaskRepository();
  const now = new Date().toISOString();

  const task: NexusTask = {
    id: 'task_bb_01',
    title: 'Blackboard concurrency check',
    prompt: 'Verify Blackboard version precondition prevents lost updates.',
    status: 'running',
    createdAt: now,
    updatedAt: now,
    assignedAgentIds: ['agent_orchestrator'],
    attachedMemoryIds: [],
    stages: [],
    blackboard: {
      taskId: 'task_bb_01',
      version: 2,
      updatedAt: now,
      activeStage: 'stage_research',
      entries: [],
    },
    providerAttribution: 'Google Gemini (Server-Side @google/genai)',
    modelUsed: 'gemini-4-hydrogen',
  };

  await repo.save(task);
  task.blackboard!.version = 3;
  await repo.save(task, 2);

  await assert.rejects(
    () => repo.save(task, 1),
    (err: unknown) => err instanceof BlackboardConflictError && err.statusCode === 409,
  );
});

test('Memory relevance supports stem/bigram semantic similarity and provenance attribution', () => {
  const now = new Date().toISOString();
  const memories: MemoryRecord[] = [
    {
      id: 'mem_sem_1',
      title: 'Distributed provenance ledger patterns',
      content: 'Evaluating verifiable reasoning logs and cryptographic anchoring.',
      category: 'analysis_insight',
      tags: ['ledger'],
      sourceType: 'gemini_output',
      provenance: 'Synthesized in task_prev_10',
      persistenceMode: 'in_memory_session',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const selection = selectRelevantMemories({
    prompt: 'Analyzing distributedly anchored logs',
    allMemories: memories,
    pinnedMemoryIds: [],
    contextLimit: 3,
  });

  assert.equal(selection.selectedMemories.length, 1);
  assert.equal(selection.usedMemories[0].id, 'mem_sem_1');
  assert.equal(selection.usedMemories[0].provenance, 'Synthesized in task_prev_10');
  assert.ok(selection.usedMemories[0].relevanceScore > 0);
});

test('TaskEventBus isolates stream events strictly per ownerKey and taskId filter', () => {
  const receivedA: string[] = [];
  const receivedB: string[] = [];

  const unsubA = taskEventBus.subscribe(
    'uid_alpha',
    (ev) => receivedA.push(ev.taskId),
    'task_1',
  );
  const unsubB = taskEventBus.subscribe('uid_beta', (ev) =>
    receivedB.push(ev.taskId),
  );

  try {
    taskEventBus.emit({
      ownerKey: 'uid_alpha',
      taskId: 'task_1',
      eventType: 'task_created',
      timestamp: new Date().toISOString(),
      message: 'alpha task 1',
    });
    taskEventBus.emit({
      ownerKey: 'uid_alpha',
      taskId: 'task_2',
      eventType: 'task_created',
      timestamp: new Date().toISOString(),
      message: 'alpha task 2',
    });
    taskEventBus.emit({
      ownerKey: '__dev_preview__',
      taskId: 'task_1',
      eventType: 'task_created',
      timestamp: new Date().toISOString(),
      message: 'dev task',
    });

    assert.deepEqual(receivedA, ['task_1']);
    assert.deepEqual(receivedB, []);
  } finally {
    unsubA();
    unsubB();
  }
});

test('API auth middleware enforces fail-closed 401 in production and isolated dev preview in development', async () => {
  const prevEnv = process.env.NODE_ENV;
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Development headerless -> 200 Dev Preview (in-memory only)
    process.env.NODE_ENV = 'development';
    const devRes = await fetch(`${baseUrl}/api/nexus/tasks`);
    assert.equal(devRes.status, 200);
    const devBody = (await devRes.json()) as {
      persistence: { persistent: boolean };
    };
    assert.equal(devBody.persistence.persistent, false);

    // 2. Development with invalid Bearer token -> 401
    const badBearerRes = await fetch(`${baseUrl}/api/nexus/tasks`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(badBearerRes.status, 401);

    // 3. Production headerless -> 401 Fail-Closed
    process.env.NODE_ENV = 'production';
    const prodRes = await fetch(`${baseUrl}/api/nexus/tasks`);
    assert.equal(prodRes.status, 401);

    const prodSseRes = await fetch(`${baseUrl}/api/nexus/events`);
    assert.equal(prodSseRes.status, 401);

    // 4. Repository factory blocks dev ephemeral fallback in production
    assert.throws(
      () => createUserRepositories(null, { allowDevEphemeral: true }),
      (err: unknown) => err instanceof FirestoreRestError && err.statusCode === 401,
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Orchestrator coordinates parallel subtasks, Blackboard handoffs, bounded evaluation loop, and duplicate/cancel controls', async (t) => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  t.after(() => {
    process.env.NODE_ENV = prevEnv;
    mock.restoreAll();
  });

  let evalCalls = 0;
  mock.method(geminiService, 'planResearchSubtasks', () => [
    { id: 'sub_1', question: 'Analyze verifiable logs architecture' },
    { id: 'sub_2', question: 'Analyze permanent storage cost trade-offs' },
  ]);

  mock.method(geminiService, 'runResearchAgent', async (question: string) => ({
    overview: `Research overview for ${question}`,
    findings: [
      {
        id: 'f1',
        claim: `Verified architectural fact for ${question.slice(0, 20)}`,
        verificationStatus: 'verified' as const,
        sourceContext: 'Internal specification',
        retrievedAt: new Date().toISOString(),
        notes: 'Confirmed',
      },
    ],
    conflictingEvidence: [],
    knowledgeGaps: ['Requires live benchmark telemetry'],
    liveWebUnavailableNotice: 'Live web search unavailable in test.',
  }));

  mock.method(geminiService, 'runAnalysisAgent', async () => ({
    executiveSummary: 'Structured comparative synthesis across both subtasks.',
    comparisons: [
      {
        dimension: 'Integrity',
        observation: 'Hash-anchored bundles minimize payload bytes.',
        implication: 'Fits under 95 KiB free-tier safety bound.',
      },
    ],
    patterns: ['Modular Blackboard handoffs'],
    trends: ['Deterministic auditability'],
    opportunities: ['Verifiable agent receipts'],
    risks: [
      {
        risk: 'Unbounded payload growth',
        severity: 'medium' as const,
        mitigation: 'Enforce 95 KiB cap before upload',
      },
    ],
    calculations: [
      {
        label: 'Free-tier margin',
        inputs: '100 KiB limit - 95 KiB cap',
        method: 'subtraction',
        output: '5 KiB safety buffer',
      },
    ],
    consistencyNotes: ['Aligned with research output'],
    limitations: ['No live RPC execution in unit test'],
  }));

  mock.method(geminiService, 'runEvaluationAgent', async () => {
    evalCalls += 1;
    if (evalCalls === 1) {
      return {
        passed: false,
        revisionTargetAgent: 'agent_analysis' as const,
        completeness: 'moderate' as const,
        consistency: 'high' as const,
        sourceQuality: 'mixed_unverified' as const,
        assessmentSummary: 'Requesting one analysis revision pass.',
        unsupportedClaims: [],
        contradictions: [],
        missingInformation: ['Add explicit cost threshold note'],
        strengths: ['Clear claim tagging'],
        limitations: ['Needs extra synthesis pass'],
        recommendation: 'Revise analysis summary',
      };
    }
    return {
      passed: true,
      revisionTargetAgent: 'none' as const,
      completeness: 'high' as const,
      consistency: 'high' as const,
      sourceQuality: 'verified_sources' as const,
      assessmentSummary: 'Revision satisfied audit criteria.',
      unsupportedClaims: [],
      contradictions: [],
      missingInformation: [],
      strengths: ['Blackboard complete', 'Verified separation maintained'],
      limitations: ['Static test inputs'],
      recommendation: 'Ready for export',
    };
  });

  const task = await orchestratorService.startTask(
    {
      title: 'Phase 4 Blackboard Coordination Test',
      prompt: 'Evaluate verifiable multi-agent Blackboard architectures with bounded retries.',
      maxRetries: 1,
      memoryContextLimit: 2,
      autoSaveInsight: false,
      anchorToIrys: false,
    },
    null,
    { allowDevEphemeral: true },
  );

  // Duplicate active submission should be rejected with 409
  await assert.rejects(
    () =>
      orchestratorService.startTask(
        {
          prompt:
            'Evaluate verifiable multi-agent Blackboard architectures with bounded retries.',
        },
        null,
        { allowDevEphemeral: true },
      ),
    DuplicateTaskError,
  );

  // Wait for async pipeline completion
  const repos = createUserRepositories(null, { allowDevEphemeral: true });
  let completed: NexusTask | null = null;
  for (let i = 0; i < 40; i += 1) {
    completed = await orchestratorService.getTask(repos, task.id);
    if (completed && completed.status !== 'running' && completed.status !== 'queued') {
      break;
    }
    await new Promise((r) => setTimeout(r, 25));
  }

  assert.ok(completed);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.retryCount, 1);
  assert.equal(completed.researchOutput?.subtasks?.length, 2);
  assert.ok((completed.blackboard?.version ?? 0) >= 4);
  assert.ok((completed.handoffs?.length ?? 0) >= 4);
  assert.ok(completed.finalSynthesis);
  assert.ok(completed.finalSynthesis.verifiedInformation.length >= 1);
});

test('Orchestrator cancelTask cooperatively aborts an active run and marks stages cancelled', async (t) => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  t.after(() => {
    process.env.NODE_ENV = prevEnv;
    mock.restoreAll();
  });

  mock.method(geminiService, 'planResearchSubtasks', () => [
    { id: 'sub_wait', question: 'Slow subtask waiting for abort signal' },
  ]);

  mock.method(
    geminiService,
    'runResearchAgent',
    (_q: string, _m: MemoryRecord[], opts?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        if (opts?.signal?.aborted) {
          reject(new Error('aborted'));
          return;
        }
        opts?.signal?.addEventListener('abort', () => {
          reject(new Error('Task cancelled'));
        });
      }),
  );

  const started = await orchestratorService.startTask(
    {
      title: 'Cancellable Run',
      prompt: 'Execute a slow task that will be cancelled mid-flight.',
      maxRetries: 0,
    },
    null,
    { allowDevEphemeral: true },
  );

  const repos = createUserRepositories(null, { allowDevEphemeral: true });
  const cancelled = await orchestratorService.cancelTask(repos, null, started.id);
  assert.ok(cancelled);
  assert.equal(cancelled.status, 'cancelled');
  assert.ok(cancelled.cancelledAt);
  assert.ok(cancelled.stages.some((s) => s.status === 'cancelled'));
});

test('IrysLiveAdapter enforces devnet RPC, token, 95 KiB cap, and enriches detailed metrics', async () => {
  const prevKey = process.env.IRYS_PRIVATE_KEY;
  const prevRpc = process.env.IRYS_RPC_URL;
  const prevNet = process.env.IRYS_NETWORK;
  const prevToken = process.env.IRYS_TOKEN;

  try {
    process.env.IRYS_PRIVATE_KEY = '0x' + '1'.repeat(64);
    process.env.IRYS_NETWORK = 'devnet';
    delete process.env.IRYS_RPC_URL;
    process.env.IRYS_TOKEN = 'ethereum';

    const live = new IrysLiveAdapter();
    const logRepo = new InMemoryIrysLogRepository();
    const taskRepo = new InMemoryTaskRepository();

    const now = new Date().toISOString();
    const smallTask: NexusTask = {
      id: 'task_irys_live_check',
      title: 'Missing RPC check',
      prompt: 'Check missing RPC validation.',
      status: 'completed',
      createdAt: now,
      updatedAt: now,
      assignedAgentIds: ['agent_orchestrator'],
      attachedMemoryIds: [],
      stages: [],
      providerAttribution: 'Google Gemini (Server-Side @google/genai)',
      modelUsed: 'gemini-4-hydrogen',
    };

    // Missing IRYS_RPC_URL on devnet -> 400
    await assert.rejects(
      () => live.uploadTaskArtifact(smallTask, logRepo, taskRepo),
      (err: unknown) => err instanceof IrysServiceError && err.statusCode === 400,
    );

    // Unsupported token -> 400
    process.env.IRYS_RPC_URL = 'https://rpc.example.invalid';
    process.env.IRYS_TOKEN = 'solana';
    await assert.rejects(
      () => live.uploadTaskArtifact(smallTask, logRepo, taskRepo),
      (err: unknown) => err instanceof IrysServiceError && err.statusCode === 400,
    );

    // Oversized payload > 95 KiB -> 413
    process.env.IRYS_TOKEN = 'ethereum';
    const hugeTask: NexusTask = {
      ...smallTask,
      id: 'task_irys_huge',
      researchOutput: {
        overview: 'x'.repeat(100 * 1024),
        findings: [],
        knowledgeGaps: [],
      },
    };
    await assert.rejects(
      () => live.uploadTaskArtifact(hugeTask, logRepo, taskRepo),
      (err: unknown) => err instanceof IrysServiceError && err.statusCode === 413,
    );

    // Detailed status enriches upload/retrieval counts & bounds
    const placeholder = new IrysPlaceholderAdapter();
    const detailed = await placeholder.getDetailedStatus(logRepo);
    assert.equal(detailed.freeTierLimitBytes, 102_400);
    assert.ok(detailed.sdkVersion?.includes('0.0.15'));
    assert.equal(detailed.uploadCount, 0);
    assert.equal(detailed.retrievalCount, 0);
  } finally {
    if (prevKey !== undefined) process.env.IRYS_PRIVATE_KEY = prevKey;
    else delete process.env.IRYS_PRIVATE_KEY;
    if (prevRpc !== undefined) process.env.IRYS_RPC_URL = prevRpc;
    else delete process.env.IRYS_RPC_URL;
    if (prevNet !== undefined) process.env.IRYS_NETWORK = prevNet;
    else delete process.env.IRYS_NETWORK;
    if (prevToken !== undefined) process.env.IRYS_TOKEN = prevToken;
    else delete process.env.IRYS_TOKEN;
  }
});
