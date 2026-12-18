import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createApiRouter } from '../server/routes/api.ts';
import { interpretAssistantCommand } from '../server/services/commandService.ts';
import { errorLogService } from '../server/services/errorLogService.ts';
import { collectHostHardwareTelemetry } from '../server/services/hardwareService.ts';
import { orchestratorService } from '../server/services/orchestratorService.ts';
import {
  InMemoryAgentRepository,
  InMemoryConversationRepository,
  InMemoryIrysLogRepository,
  InMemoryMemoryRepository,
  InMemoryTaskRepository,
  type RepositoryBundle,
} from '../server/storage/repositories.ts';
import {
  enrollBiometricConsent,
  getDefaultBiometricProfile,
  isBiometricLockedOut,
  recordBiometricCheckAttempt,
  revokeBiometricEnrollment,
} from '../src/services/biometricAuth.ts';
import type { NexusTask } from '../src/shared/types.ts';

test('InMemoryConversationRepository enforces CRUD, linkedTaskIds, and 40-message bounding', async () => {
  const repo = new InMemoryConversationRepository();
  const created = await repo.create({
    title: 'Phase 7 Thread',
    mode: 'cloud',
    linkedTaskIds: ['task_init_01'],
  });
  assert.equal(created.mode, 'cloud');
  assert.deepEqual(created.linkedTaskIds, ['task_init_01']);

  for (let i = 1; i <= 45; i += 1) {
    await repo.appendMessage(
      created.id,
      {
        role: i % 2 === 0 ? 'assistant' : 'user',
        content: `Turn ${i}`,
        linkedTaskId: i === 45 ? 'task_latest_45' : undefined,
      },
      { linkedTaskId: i === 45 ? 'task_latest_45' : undefined },
    );
  }

  const fetched = await repo.getById(created.id);
  assert.ok(fetched);
  assert.equal(fetched.messages.length, 40);
  assert.equal(fetched.messages[0].content, 'Turn 6');
  assert.equal(fetched.messages[39].content, 'Turn 45');
  assert.ok(fetched.linkedTaskIds.includes('task_latest_45'));

  const deleted = await repo.delete(created.id);
  assert.equal(deleted, true);
  assert.equal(await repo.getById(created.id), null);
});

test('interpretAssistantCommand validates safe navigation, confirmation gates, and rejects shell injection', () => {
  const nav = interpretAssistantCommand('open memory');
  assert.equal(nav.command, 'navigate');
  assert.equal(nav.targetPage, 'memory');
  assert.equal(nav.safeToExecute, true);
  assert.equal(nav.requiresConfirmation, false);

  const search = interpretAssistantCommand('search memory irys provenance');
  assert.equal(search.command, 'search_memory');
  assert.equal(search.searchQuery, 'irys provenance');
  assert.equal(search.safeToExecute, true);

  const runTask = interpretAssistantCommand(
    'run analyze decentralized storage verification patterns',
  );
  assert.equal(runTask.command, 'run_task');
  assert.equal(runTask.safeToExecute, true);
  assert.equal(runTask.requiresConfirmation, false);

  const del = interpretAssistantCommand('delete memory mem_abc123');
  assert.equal(del.command, 'delete_memory');
  assert.equal(del.targetMemoryId, 'mem_abc123');
  assert.equal(del.safeToExecute, true);
  assert.equal(del.requiresConfirmation, true);

  const irys = interpretAssistantCommand('upload task task_99 to irys');
  assert.equal(irys.command, 'upload_irys');
  assert.equal(irys.requiresConfirmation, true);

  for (const dangerous of [
    'rm -rf /tmp/data',
    'bash -c "whoami"',
    'open memory && $(cat /etc/passwd)',
    'eval(process.exit(1))',
    'run `ls -la`',
  ]) {
    const rejected = interpretAssistantCommand(dangerous);
    assert.equal(rejected.safeToExecute, false);
    assert.equal(rejected.command, 'unknown');
  }
});

test('hardwareService reports genuine OS telemetry and strictly null for unsupported sensors', () => {
  const hw = collectHostHardwareTelemetry();
  assert.ok(hw.cpuCount > 0);
  assert.ok(hw.totalMemoryBytes > 0);
  assert.ok(hw.uptimeSeconds >= 0);
  assert.equal(hw.batteryPercent, null);
  assert.equal(hw.batteryCharging, null);
  assert.equal(hw.thermalCelsius, null);
  assert.ok(hw.unavailableReason.length > 10);
});

test('biometricAuth enforces explicit consent, rawImagesStored=false, 3-failure lockout, and revocation', () => {
  const base = getDefaultBiometricProfile();
  assert.equal(base.enrolled, false);
  assert.equal(base.rawImagesStored, false);
  assert.equal(base.providerStatus, 'interface_ready_requires_hardware_provider');

  let profile = enrollBiometricConsent(base, 0.9);
  assert.equal(profile.enrolled, true);
  assert.equal(profile.consentGranted, true);
  assert.equal(profile.rawImagesStored, false);
  assert.equal(profile.confidenceThreshold, 0.9);

  const baseNow = 1_700_000_000_000;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const outcome = recordBiometricCheckAttempt(profile, false, baseNow + attempt * 1000);
    profile = outcome.profile;
    assert.equal(outcome.allowed, false);
  }
  assert.equal(isBiometricLockedOut(profile, baseNow + 10_000), true);

  const blocked = recordBiometricCheckAttempt(profile, true, baseNow + 12_000);
  assert.equal(blocked.allowed, false);

  const reset = revokeBiometricEnrollment();
  assert.equal(reset.enrolled, false);
  assert.equal(reset.consentGranted, false);
  assert.equal(reset.failedAttempts, 0);
});

test('errorLogService redacts API keys, bearer tokens, and private hex keys', () => {
  errorLogService.clear();
  const entry = errorLogService.record(
    'api',
    'Auth failure Bearer eyJhbGciOi.payload.sig with key AIzaSyTestKey1234567890123456789012 and hex 0xabcdef1234567890abcdef1234567890',
    500,
  );
  assert.ok(!entry.message.includes('AIzaSyTestKey'));
  assert.ok(!entry.message.includes('eyJhbGciOi'));
  assert.ok(!entry.message.includes('0xabcdef1234567890'));
  assert.ok(entry.message.includes('[REDACTED_KEY]'));
  assert.ok(entry.message.includes('[REDACTED]'));
  assert.ok(entry.message.includes('[REDACTED_HEX]'));
});

test('orchestratorService.recoverInterruptedTasks marks orphaned running tasks failed with Blackboard trace', async () => {
  const repos: RepositoryBundle = {
    persistent: false,
    engine: 'TestInMemory',
    tasks: new InMemoryTaskRepository(),
    memories: new InMemoryMemoryRepository(),
    agents: new InMemoryAgentRepository(),
    irysLogs: new InMemoryIrysLogRepository(),
    conversations: new InMemoryConversationRepository(),
  };
  const now = new Date().toISOString();
  const orphan: NexusTask = {
    id: 'task_orphan_01',
    title: 'Orphaned task',
    prompt: 'Analyze cloud container scale-to-zero behavior.',
    status: 'running',
    createdAt: now,
    updatedAt: now,
    assignedAgentIds: ['agent_orchestrator', 'agent_research'],
    attachedMemoryIds: [],
    stages: [
      {
        id: 'stage_research',
        name: 'Research',
        agentId: 'agent_research',
        agentName: 'Research Agent',
        status: 'running',
      },
    ],
    blackboard: {
      taskId: 'task_orphan_01',
      version: 1,
      updatedAt: now,
      activeStage: 'stage_research',
      entries: [],
    },
    providerAttribution: 'Google Gemini (Server-Side @google/genai)',
    modelUsed: 'gemini-4-hydrogen',
  };
  await repos.tasks.save(orphan);

  const recoveredCount = await orchestratorService.recoverInterruptedTasks(repos);
  assert.equal(recoveredCount, 1);

  const updated = await repos.tasks.getById('task_orphan_01');
  assert.ok(updated);
  assert.equal(updated.status, 'failed');
  assert.equal(updated.stages[0].status, 'failed');
  assert.ok(
    updated.blackboard?.entries.some((e) => e.title === 'Interrupted Run Recovered'),
  );
});

test('Phase 7-8 API routes work in Dev Preview and fail closed with 401 in production without token', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}/api`;

  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';

    const readyRes = await fetch(`${baseUrl}/health/ready`);
    assert.equal(readyRes.status, 200);
    const readyBody = (await readyRes.json()) as {
      status: string;
      hardware: { cpuCount: number; batteryPercent: null };
    };
    assert.equal(readyBody.status, 'ready');
    assert.ok(readyBody.hardware.cpuCount > 0);
    assert.equal(readyBody.hardware.batteryPercent, null);

    const hwRes = await fetch(`${baseUrl}/system/hardware`);
    assert.equal(hwRes.status, 200);

    const cmdRes = await fetch(`${baseUrl}/commands/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'open settings' }),
    });
    assert.equal(cmdRes.status, 200);
    const cmdBody = (await cmdRes.json()) as {
      proposal: { command: string; targetPage: string };
    };
    assert.equal(cmdBody.proposal.command, 'navigate');
    assert.equal(cmdBody.proposal.targetPage, 'settings');

    const createConvRes = await fetch(`${baseUrl}/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'API Thread', mode: 'cloud' }),
    });
    assert.equal(createConvRes.status, 201);
    const createdConv = (await createConvRes.json()) as {
      conversation: { id: string };
    };

    const msgRes = await fetch(
      `${baseUrl}/conversations/${createdConv.conversation.id}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'user',
          content: 'Verify thread message persistence',
        }),
      },
    );
    assert.equal(msgRes.status, 200);

    // Fail closed in production when unauthenticated
    process.env.NODE_ENV = 'production';
    const prodReady = await fetch(`${baseUrl}/health/ready`);
    assert.equal(prodReady.status, 200);

    const prodConv = await fetch(`${baseUrl}/conversations`);
    assert.equal(prodConv.status, 401);

    const prodCmd = await fetch(`${baseUrl}/commands/interpret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'open overview' }),
    });
    assert.equal(prodCmd.status, 401);

    const prodHw = await fetch(`${baseUrl}/system/hardware`);
    assert.equal(prodHw.status, 401);
  } finally {
    process.env.NODE_ENV = prevEnv;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
