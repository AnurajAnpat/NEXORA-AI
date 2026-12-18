import assert from 'node:assert/strict';
import test from 'node:test';
import { selectRelevantMemories } from '../server/services/memoryRelevance.ts';
import {
  IrysPlaceholderAdapter,
  IrysServiceError,
} from '../server/services/irysService.ts';
import {
  DuplicateMemoryError,
  InMemoryIrysLogRepository,
  InMemoryMemoryRepository,
  InMemoryTaskRepository,
} from '../server/storage/repositories.ts';
import type { MemoryRecord, NexusTask } from '../src/shared/types.ts';

test('Memory repository supports CRUD, filtering, and duplicate prevention', async () => {
  const repo = new InMemoryMemoryRepository();

  const first = await repo.create({
    title: 'Irys Devnet RPC Requirement',
    content: 'Devnet uploads via @irys/upload require an explicit IRYS_RPC_URL endpoint.',
    category: 'research_finding',
    tags: ['irys', 'devnet'],
    sourceType: 'user_entry',
  });

  assert.ok(first.id.startsWith('mem_'));
  assert.equal(first.persistenceMode, 'in_memory_session');

  await assert.rejects(
    () =>
      repo.create({
        title: '  irys devnet rpc requirement ',
        content: 'Devnet uploads via @irys/upload require an explicit IRYS_RPC_URL endpoint.',
        category: 'research_finding',
        tags: ['irys'],
        sourceType: 'user_entry',
      }),
    DuplicateMemoryError,
  );

  const second = await repo.create({
    title: 'Gemini Interactions API Config',
    content: 'Gemini 4 Hydrogen executes structured JSON generation server-side.',
    category: 'analysis_insight',
    tags: ['gemini', 'backend'],
    sourceType: 'gemini_output',
  });

  const filteredByQuery = await repo.list('RPC', 'all');
  assert.equal(filteredByQuery.length, 1);
  assert.equal(filteredByQuery[0].id, first.id);

  const filteredByTag = await repo.list(undefined, 'all', 'gemini');
  assert.equal(filteredByTag.length, 1);
  assert.equal(filteredByTag[0].id, second.id);

  const updated = await repo.update(first.id, {
    title: 'Irys Devnet RPC Configuration',
    tags: ['irys', 'rpc', 'devnet'],
  });
  assert.ok(updated);
  assert.equal(updated.title, 'Irys Devnet RPC Configuration');

  const deleted = await repo.delete(second.id);
  assert.equal(deleted, true);
  assert.equal(await repo.getById(second.id), null);
});

test('Task repository saves tasks and attaches Irys receipts cleanly', async () => {
  const taskRepo = new InMemoryTaskRepository();
  const now = new Date().toISOString();

  const task: NexusTask = {
    id: 'task_test0001',
    title: 'Analyze distributed data anchoring',
    prompt: 'Analyze distributed data anchoring options for MYRA NEXUS.',
    status: 'completed',
    createdAt: now,
    updatedAt: now,
    assignedAgentIds: ['agent_orchestrator', 'agent_research'],
    attachedMemoryIds: [],
    stages: [],
    providerAttribution: 'Google Gemini (Server-Side @google/genai)',
    modelUsed: 'gemini-4-hydrogen',
  };

  await taskRepo.save(task);
  const fetched = await taskRepo.getById(task.id);
  assert.ok(fetched);
  assert.equal(fetched.title, task.title);

  const withReceipt = await taskRepo.attachIrysReceipt(task.id, {
    txId: 'sample_tx_1234567890abcdef',
    network: 'devnet',
    gatewayUrl: 'https://gateway.irys.xyz/sample_tx_1234567890abcdef',
    uploadedAt: now,
    status: 'uploaded',
    byteSize: 512,
  });

  assert.equal(withReceipt.irysReceipt?.txId, 'sample_tx_1234567890abcdef');
});

test('Memory relevance selection bounds context and prioritizes pinned + relevant records', () => {
  const now = Date.now();
  const records: MemoryRecord[] = [
    {
      id: 'mem_irrelevant',
      title: 'Culinary spice taxonomy',
      content: 'Saffron and cardamom pairing guidelines for desserts.',
      category: 'task_context',
      tags: ['cooking'],
      sourceType: 'user_entry',
      persistenceMode: 'firestore_persistent',
      createdAt: new Date(now - 1000).toISOString(),
      updatedAt: new Date(now - 1000).toISOString(),
    },
    {
      id: 'mem_pinned',
      title: 'Enterprise compliance constraint',
      content: 'All exported artifacts must omit raw API secrets.',
      category: 'evaluation_note',
      tags: ['security'],
      sourceType: 'user_entry',
      persistenceMode: 'firestore_persistent',
      createdAt: new Date(now - 2000).toISOString(),
      updatedAt: new Date(now - 2000).toISOString(),
    },
    {
      id: 'mem_relevant',
      title: 'Irys datachain verification workflow',
      content: 'Irys receipts return deterministic transaction IDs retrievable via gateway.',
      category: 'research_finding',
      tags: ['irys', 'gateway'],
      sourceType: 'gemini_output',
      persistenceMode: 'firestore_persistent',
      createdAt: new Date(now - 3000).toISOString(),
      updatedAt: new Date(now - 3000).toISOString(),
    },
  ];

  const selection = selectRelevantMemories({
    prompt: 'Evaluate Irys gateway verification guarantees',
    allMemories: records,
    pinnedMemoryIds: ['mem_pinned'],
    contextLimit: 2,
  });

  assert.equal(selection.selectedMemories.length, 2);
  assert.equal(selection.usedMemories[0].id, 'mem_pinned');
  assert.equal(selection.usedMemories[0].selectionReason, 'pinned');
  assert.equal(selection.usedMemories[1].id, 'mem_relevant');
  assert.equal(selection.usedMemories[1].selectionReason, 'relevance_match');
  assert.ok(selection.usedMemories[1].matchedTerms.includes('irys'));
  assert.equal(
    selection.selectedMemories.some((m) => m.id === 'mem_irrelevant'),
    false,
  );
});

test('IrysPlaceholderAdapter reports honest demonstration state, rejects upload without key, and validates txId format', async () => {
  const prevKey = process.env.IRYS_PRIVATE_KEY;
  delete process.env.IRYS_PRIVATE_KEY;

  try {
    const adapter = new IrysPlaceholderAdapter();
    const logRepo = new InMemoryIrysLogRepository();

    const status = adapter.getStatus();
    assert.equal(status.connected, false);
    assert.equal(status.mode, 'demonstration_placeholder');
    assert.equal(status.connectionState, 'demonstration_mode');
    assert.equal(status.supportsUpload, false);

    const now = new Date().toISOString();
    const task: NexusTask = {
      id: 'task_irys_01',
      title: 'Preview bundle',
      prompt: 'Test payload preview formatting.',
      status: 'completed',
      createdAt: now,
      updatedAt: now,
      assignedAgentIds: ['agent_orchestrator'],
      attachedMemoryIds: [],
      stages: [],
      providerAttribution: 'Google Gemini (Server-Side @google/genai)',
      modelUsed: 'gemini-4-hydrogen',
    };

    const preview = await adapter.preparePayloadPreview(task, logRepo);
    assert.equal(preview.envelope.taskId, task.id);

    await assert.rejects(
      () => adapter.uploadTaskArtifact(task, logRepo),
      (err: unknown) =>
        err instanceof IrysServiceError && err.statusCode === 503,
    );

    await assert.rejects(
      () => adapter.retrieveByTxId('bad!id', logRepo),
      (err: unknown) =>
        err instanceof IrysServiceError && err.statusCode === 400,
    );

    const logs = await adapter.listLogs(logRepo);
    assert.equal(logs.length, 2);
    assert.equal(logs[0].status, 'rejected_not_connected');
  } finally {
    if (prevKey !== undefined) {
      process.env.IRYS_PRIVATE_KEY = prevKey;
    }
  }
});
