import crypto from 'node:crypto';
import {
  loadFirebaseConfig,
  type VerifiedUserContext,
} from '../config/firebaseConfig.ts';
import {
  FirestoreRestClient,
  FirestoreRestError,
} from './firestoreRestClient.ts';
import type {
  AgentDefinition,
  ConversationMessage,
  ConversationThread,
  IrysReceipt,
  IrysRequestLog,
  MemoryCategory,
  MemoryRecord,
  NexusTask,
  OperatingMode,
} from '../../src/shared/types.ts';

/**
 * Preserved Phase 1–3 Repository Interfaces extended cleanly for Phase 4 Blackboard & task concurrency safety.
 */
export interface ITaskRepository {
  list(): Promise<NexusTask[]>;
  getById(id: string): Promise<NexusTask | null>;
  save(task: NexusTask, expectedBlackboardVersion?: number): Promise<NexusTask>;
  attachIrysReceipt(taskId: string, receipt: IrysReceipt): Promise<NexusTask>;
}

export interface IMemoryRepository {
  list(query?: string, category?: MemoryCategory | 'all', tag?: string): Promise<MemoryRecord[]>;
  getById(id: string): Promise<MemoryRecord | null>;
  getManyByIds(ids: string[]): Promise<MemoryRecord[]>;
  create(
    input: Omit<MemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'persistenceMode'>,
  ): Promise<MemoryRecord>;
  update(
    id: string,
    patch: {
      title?: string;
      content?: string;
      category?: MemoryCategory;
      tags?: string[];
      irysTxId?: string;
    },
  ): Promise<MemoryRecord | null>;
  delete(id: string): Promise<boolean>;
}

export interface IAgentRepository {
  list(): Promise<AgentDefinition[]>;
  getById(id: string): Promise<AgentDefinition | null>;
  create(agent: AgentDefinition): Promise<AgentDefinition>;
  update(agent: AgentDefinition): Promise<AgentDefinition>;
}

export interface IIrysLogRepository {
  list(): Promise<IrysRequestLog[]>;
  append(log: Omit<IrysRequestLog, 'id' | 'timestamp'>): Promise<IrysRequestLog>;
}

export interface IConversationRepository {
  list(): Promise<ConversationThread[]>;
  getById(id: string): Promise<ConversationThread | null>;
  create(input: {
    title: string;
    mode: OperatingMode;
    initialMessages?: ConversationMessage[];
    linkedTaskIds?: string[];
  }): Promise<ConversationThread>;
  appendMessage(
    id: string,
    message: Omit<ConversationMessage, 'id' | 'timestamp'> & { timestamp?: string },
    options?: { linkedTaskId?: string; title?: string },
  ): Promise<ConversationThread | null>;
  delete(id: string): Promise<boolean>;
}

export interface RepositoryBundle {
  persistent: boolean;
  engine: string;
  tasks: ITaskRepository;
  memories: IMemoryRepository;
  agents: IAgentRepository;
  irysLogs: IIrysLogRepository;
  conversations: IConversationRepository;
}

export class DuplicateMemoryError extends Error {
  statusCode = 409;

  constructor(message: string) {
    super(message);
    this.name = 'DuplicateMemoryError';
  }
}

export class BlackboardConflictError extends Error {
  statusCode = 409;

  constructor(message: string) {
    super(message);
    this.name = 'BlackboardConflictError';
  }
}

export const DEFAULT_AGENTS: AgentDefinition[] = [
  {
    id: 'agent_orchestrator',
    name: 'NEXUS Orchestrator',
    role: 'orchestrator',
    description:
      'Coordinates dynamic task planning, relevance-bounded memory retrieval, parallel subtask execution, versioned Blackboard synchronization, evaluation feedback loops, and final synthesis.',
    modelProvider: 'orchestrator-core',
    modelId: 'blackboard-dag-v4',
    status: 'ready',
    capabilities: [
      'Dynamic subtask planning',
      'Versioned shared Blackboard coordination',
      'Parallel & dependency-ordered handoffs',
      'Evaluation loop & failure recovery',
    ],
    tasksCompleted: 0,
    failureCount: 0,
    retryCount: 0,
  },
  {
    id: 'agent_research',
    name: 'Research Agent',
    role: 'research',
    description:
      'Decomposes complex prompts into parallel research subtasks, records retrieval timestamps, separates verified facts from assumptions, and detects conflicting evidence.',
    modelProvider: 'gemini',
    modelId: 'gemini-4-hydrogen',
    status: 'ready',
    capabilities: [
      'Subtask decomposition & parallel execution',
      'Verified vs. unverified claim tagging',
      'Conflicting evidence & gap detection',
    ],
    tasksCompleted: 0,
    failureCount: 0,
    retryCount: 0,
  },
  {
    id: 'agent_analysis',
    name: 'Analysis Agent',
    role: 'analysis',
    description:
      'Performs multi-source Blackboard synthesis, pattern & trend discovery, risk & opportunity modeling, logical consistency checks, and preserves calculation methodology.',
    modelProvider: 'gemini',
    modelId: 'gemini-4-hydrogen',
    status: 'ready',
    capabilities: [
      'Multi-source Blackboard synthesis',
      'Pattern, trend & risk analysis',
      'Preserved calculation & logic checks',
    ],
    tasksCompleted: 0,
    failureCount: 0,
    retryCount: 0,
  },
  {
    id: 'agent_evaluation',
    name: 'Evaluation Agent',
    role: 'evaluation',
    description:
      'Audits completeness, evidence quality, unsupported claims, and contradictions, routing failing outputs back to Research or Analysis within bounded retry limits.',
    modelProvider: 'gemini',
    modelId: 'gemini-4-hydrogen',
    status: 'ready',
    capabilities: [
      'Completeness & contradiction audit',
      'Unsupported claim detection',
      'Targeted agent feedback routing',
    ],
    tasksCompleted: 0,
    failureCount: 0,
    retryCount: 0,
  },
];

/* -------------------------------------------------------------------------- */
/* Firestore REST Persistent Adapters (Phase 2 + Phase 4)                     */
/* -------------------------------------------------------------------------- */

class FirestoreTaskRepository implements ITaskRepository {
  private readonly client: FirestoreRestClient;
  private readonly user: VerifiedUserContext;

  constructor(client: FirestoreRestClient, user: VerifiedUserContext) {
    this.client = client;
    this.user = user;
  }

  async list(): Promise<NexusTask[]> {
    const docs = await this.client.listOwnedSubcollection<
      NexusTask & Record<string, unknown>
    >(this.user, 'tasks', 100);
    return docs.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  async getById(id: string): Promise<NexusTask | null> {
    return this.client.getDoc<NexusTask & Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/tasks/${id}`,
    );
  }

  async save(task: NexusTask, expectedBlackboardVersion?: number): Promise<NexusTask> {
    const subpath = `users/${this.user.uid}/tasks/${task.id}`;
    const existing = await this.getById(task.id);
    const payload = {
      ...task,
      ownerId: this.user.uid,
    };

    if (!existing) {
      return this.client.createDoc<NexusTask & Record<string, unknown>>(
        this.user,
        subpath,
        payload,
      );
    }

    if (
      expectedBlackboardVersion !== undefined &&
      existing.blackboard &&
      existing.blackboard.version !== expectedBlackboardVersion
    ) {
      throw new BlackboardConflictError(
        `Blackboard version conflict on task "${task.id}": expected v${expectedBlackboardVersion}, found v${existing.blackboard.version}.`,
      );
    }

    const patch: Record<string, unknown> = {
      status: task.status,
      stages: task.stages,
    };
    if (task.researchOutput !== undefined) patch.researchOutput = task.researchOutput;
    if (task.analysisOutput !== undefined) patch.analysisOutput = task.analysisOutput;
    if (task.evaluationOutput !== undefined) patch.evaluationOutput = task.evaluationOutput;
    if (task.blackboard !== undefined) patch.blackboard = task.blackboard;
    if (task.handoffs !== undefined) patch.handoffs = task.handoffs;
    if (task.executionTrace !== undefined) patch.executionTrace = task.executionTrace;
    if (task.retryCount !== undefined) patch.retryCount = task.retryCount;
    if (task.executionDurationMs !== undefined) {
      patch.executionDurationMs = task.executionDurationMs;
    }
    if (task.cancelledAt !== undefined) patch.cancelledAt = task.cancelledAt;
    if (task.finalSynthesis !== undefined) patch.finalSynthesis = task.finalSynthesis;
    if (task.errorMessage !== undefined) patch.errorMessage = task.errorMessage;

    return this.client.updateDocFields<NexusTask & Record<string, unknown>>(
      this.user,
      subpath,
      patch,
    );
  }

  async attachIrysReceipt(
    taskId: string,
    receipt: IrysReceipt,
  ): Promise<NexusTask> {
    const subpath = `users/${this.user.uid}/tasks/${taskId}`;
    return this.client.updateDocFields<NexusTask & Record<string, unknown>>(
      this.user,
      subpath,
      { irysReceipt: receipt },
    );
  }
}

class FirestoreMemoryRepository implements IMemoryRepository {
  private readonly client: FirestoreRestClient;
  private readonly user: VerifiedUserContext;

  constructor(client: FirestoreRestClient, user: VerifiedUserContext) {
    this.client = client;
    this.user = user;
  }

  async list(
    query?: string,
    category: MemoryCategory | 'all' = 'all',
    tag?: string,
  ): Promise<MemoryRecord[]> {
    const docs = await this.client.listOwnedSubcollection<
      MemoryRecord & Record<string, unknown>
    >(this.user, 'memories', 200);

    const normalizedQuery = query?.trim().toLowerCase() ?? '';
    const normalizedTag = tag?.trim().toLowerCase() ?? '';

    return docs
      .filter((record) => {
        if (category !== 'all' && record.category !== category) {
          return false;
        }
        if (
          normalizedTag &&
          !record.tags.some((t) => t.toLowerCase() === normalizedTag)
        ) {
          return false;
        }
        if (!normalizedQuery) {
          return true;
        }
        return (
          record.title.toLowerCase().includes(normalizedQuery) ||
          record.content.toLowerCase().includes(normalizedQuery) ||
          record.tags.some((t) => t.toLowerCase().includes(normalizedQuery))
        );
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }

  async getById(id: string): Promise<MemoryRecord | null> {
    return this.client.getDoc<MemoryRecord & Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/memories/${id}`,
    );
  }

  async getManyByIds(ids: string[]): Promise<MemoryRecord[]> {
    const items: MemoryRecord[] = [];
    for (const id of ids) {
      const rec = await this.getById(id);
      if (rec) items.push(rec);
    }
    return items;
  }

  async create(
    input: Omit<MemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'persistenceMode'>,
  ): Promise<MemoryRecord> {
    const existing = await this.list();
    const normTitle = input.title.trim().toLowerCase();
    const normContent = input.content.trim().toLowerCase();
    const dup = existing.find(
      (m) =>
        m.title.trim().toLowerCase() === normTitle &&
        m.content.trim().toLowerCase() === normContent,
    );
    if (dup) {
      throw new DuplicateMemoryError(
        `A memory record with identical title and content already exists (${dup.id}).`,
      );
    }

    const id = `mem_${crypto.randomUUID().slice(0, 8)}`;
    const payload: Record<string, unknown> = {
      id,
      ownerId: this.user.uid,
      title: input.title,
      content: input.content,
      category: input.category,
      tags: input.tags,
      sourceType: input.sourceType,
      persistenceMode: 'firestore_persistent',
    };
    if (input.provenance) payload.provenance = input.provenance.slice(0, 200);
    if (input.taskId) payload.taskId = input.taskId;
    if (input.irysTxId) payload.irysTxId = input.irysTxId;

    return this.client.createDoc<MemoryRecord & Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/memories/${id}`,
      payload as Omit<MemoryRecord & Record<string, unknown>, 'createdAt' | 'updatedAt'>,
    );
  }

  async update(
    id: string,
    patch: {
      title?: string;
      content?: string;
      category?: MemoryCategory;
      tags?: string[];
      irysTxId?: string;
    },
  ): Promise<MemoryRecord | null> {
    const existing = await this.getById(id);
    if (!existing) return null;

    const cleanPatch: Record<string, unknown> = {};
    if (patch.title !== undefined) cleanPatch.title = patch.title;
    if (patch.content !== undefined) cleanPatch.content = patch.content;
    if (patch.category !== undefined) cleanPatch.category = patch.category;
    if (patch.tags !== undefined) cleanPatch.tags = patch.tags;
    if (patch.irysTxId !== undefined) cleanPatch.irysTxId = patch.irysTxId;

    if (Object.keys(cleanPatch).length === 0) {
      return existing;
    }

    return this.client.updateDocFields<MemoryRecord & Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/memories/${id}`,
      cleanPatch,
    );
  }

  async delete(id: string): Promise<boolean> {
    return this.client.deleteDoc(
      this.user,
      `users/${this.user.uid}/memories/${id}`,
    );
  }
}

class FirestoreAgentRepository implements IAgentRepository {
  private readonly client: FirestoreRestClient;
  private readonly user: VerifiedUserContext;

  constructor(client: FirestoreRestClient, user: VerifiedUserContext) {
    this.client = client;
    this.user = user;
  }

  async list(): Promise<AgentDefinition[]> {
    const docs = await this.client.listOwnedSubcollection<
      AgentDefinition & Record<string, unknown>
    >(this.user, 'agents', 20);

    if (docs.length === 0) {
      const seeded: AgentDefinition[] = [];
      for (const def of DEFAULT_AGENTS) {
        try {
          const created = await this.create(def);
          seeded.push(created);
        } catch (err) {
          if (err instanceof FirestoreRestError && err.statusCode === 409) {
            const existing = await this.getById(def.id);
            if (existing) seeded.push(existing);
          } else {
            throw err;
          }
        }
      }
      return seeded;
    }

    const order = new Map(DEFAULT_AGENTS.map((a, idx) => [a.id, idx]));
    return docs.sort(
      (a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99),
    );
  }

  async getById(id: string): Promise<AgentDefinition | null> {
    return this.client.getDoc<AgentDefinition & Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/agents/${id}`,
    );
  }

  async create(agent: AgentDefinition): Promise<AgentDefinition> {
    const payload: Record<string, unknown> = {
      ...agent,
      ownerId: this.user.uid,
    };
    return this.client.createDoc<AgentDefinition & Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/agents/${agent.id}`,
      payload as Omit<AgentDefinition & Record<string, unknown>, 'createdAt' | 'updatedAt'>,
    );
  }

  async update(agent: AgentDefinition): Promise<AgentDefinition> {
    const patch: Record<string, unknown> = {
      status: agent.status,
      tasksCompleted: agent.tasksCompleted,
    };
    if (agent.lastExecutedAt !== undefined) {
      patch.lastExecutedAt = agent.lastExecutedAt;
    }
    if (agent.currentTaskId !== undefined) {
      patch.currentTaskId = agent.currentTaskId.slice(0, 128);
    }
    if (agent.currentStep !== undefined) {
      patch.currentStep = agent.currentStep.slice(0, 140);
    }
    if (agent.lastDurationMs !== undefined) {
      patch.lastDurationMs = Math.max(0, Math.floor(agent.lastDurationMs));
    }
    if (agent.failureCount !== undefined) {
      patch.failureCount = Math.max(0, Math.floor(agent.failureCount));
    }
    if (agent.retryCount !== undefined) {
      patch.retryCount = Math.max(0, Math.floor(agent.retryCount));
    }
    return this.client.updateDocFields<
      AgentDefinition & Record<string, unknown>
    >(this.user, `users/${this.user.uid}/agents/${agent.id}`, patch);
  }
}

class FirestoreIrysLogRepository implements IIrysLogRepository {
  private readonly client: FirestoreRestClient;
  private readonly user: VerifiedUserContext;

  constructor(client: FirestoreRestClient, user: VerifiedUserContext) {
    this.client = client;
    this.user = user;
  }

  async list(): Promise<IrysRequestLog[]> {
    const docs = await this.client.listOwnedSubcollection<
      Record<string, unknown>
    >(this.user, 'irysLogs', 100);

    return docs
      .map((doc) => ({
        id: String(doc.id),
        ownerId: doc.ownerId ? String(doc.ownerId) : undefined,
        timestamp: String(doc.createdAt ?? new Date().toISOString()),
        operation: doc.operation as IrysRequestLog['operation'],
        status: doc.status as IrysRequestLog['status'],
        detail: String(doc.detail ?? ''),
        txId: doc.txId ? String(doc.txId) : undefined,
        gatewayUrl: doc.gatewayUrl ? String(doc.gatewayUrl) : undefined,
        network: doc.network ? String(doc.network) : undefined,
        taskId: doc.taskId ? String(doc.taskId) : undefined,
        memoryId: doc.memoryId ? String(doc.memoryId) : undefined,
        payloadPreview: doc.payloadPreview
          ? String(doc.payloadPreview)
          : undefined,
      }))
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
  }

  async append(
    log: Omit<IrysRequestLog, 'id' | 'timestamp'>,
  ): Promise<IrysRequestLog> {
    const id = `irys_log_${crypto.randomUUID().slice(0, 8)}`;
    const payload: Record<string, unknown> = {
      id,
      ownerId: this.user.uid,
      operation: log.operation,
      status: log.status,
      detail: log.detail.slice(0, 1000),
    };
    if (log.txId) payload.txId = log.txId.slice(0, 128);
    if (log.gatewayUrl) payload.gatewayUrl = log.gatewayUrl.slice(0, 256);
    if (log.network) payload.network = log.network.slice(0, 64);
    if (log.taskId) payload.taskId = log.taskId.slice(0, 128);
    if (log.memoryId) payload.memoryId = log.memoryId.slice(0, 128);
    if (log.payloadPreview) {
      payload.payloadPreview = log.payloadPreview.slice(0, 8000);
    }

    const created = await this.client.createDoc<Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/irysLogs/${id}`,
      payload,
      false,
    );

    return {
      ...log,
      id,
      ownerId: this.user.uid,
      timestamp: String(created.createdAt ?? new Date().toISOString()),
    };
  }
}

class FirestoreConversationRepository implements IConversationRepository {
  private readonly client: FirestoreRestClient;
  private readonly user: VerifiedUserContext;

  constructor(client: FirestoreRestClient, user: VerifiedUserContext) {
    this.client = client;
    this.user = user;
  }

  async list(): Promise<ConversationThread[]> {
    const docs = await this.client.listOwnedSubcollection<
      ConversationThread & Record<string, unknown>
    >(this.user, 'conversations', 50);
    return docs.sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }

  async getById(id: string): Promise<ConversationThread | null> {
    return this.client.getDoc<ConversationThread & Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/conversations/${id}`,
    );
  }

  async create(input: {
    title: string;
    mode: OperatingMode;
    initialMessages?: ConversationMessage[];
    linkedTaskIds?: string[];
  }): Promise<ConversationThread> {
    const id = `conv_${crypto.randomUUID().slice(0, 8)}`;
    const messages = (input.initialMessages ?? []).slice(-40);
    const linkedTaskIds = Array.from(new Set(input.linkedTaskIds ?? [])).slice(
      0,
      20,
    );
    const payload = {
      id,
      ownerId: this.user.uid,
      title: input.title.trim().slice(0, 140) || 'NEXORA AI Workspace Thread',
      mode: input.mode,
      linkedTaskIds,
      messages,
    };
    return this.client.createDoc<ConversationThread & Record<string, unknown>>(
      this.user,
      `users/${this.user.uid}/conversations/${id}`,
      payload as Omit<
        ConversationThread & Record<string, unknown>,
        'createdAt' | 'updatedAt'
      >,
    );
  }

  async appendMessage(
    id: string,
    message: Omit<ConversationMessage, 'id' | 'timestamp'> & {
      timestamp?: string;
    },
    options?: { linkedTaskId?: string; title?: string },
  ): Promise<ConversationThread | null> {
    const existing = await this.getById(id);
    if (!existing) return null;

    const entry: ConversationMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      role: message.role,
      content: message.content.slice(0, 4000),
      timestamp: message.timestamp ?? new Date().toISOString(),
      ...(message.linkedTaskId ? { linkedTaskId: message.linkedTaskId } : {}),
      ...(message.usedMemoryIds?.length
        ? { usedMemoryIds: message.usedMemoryIds.slice(0, 8) }
        : {}),
      ...(message.verificationLabel
        ? { verificationLabel: message.verificationLabel }
        : {}),
    };

    const nextMessages = [...(existing.messages ?? []), entry].slice(-40);
    const linkedSet = new Set(existing.linkedTaskIds ?? []);
    if (options?.linkedTaskId) linkedSet.add(options.linkedTaskId);
    if (message.linkedTaskId) linkedSet.add(message.linkedTaskId);
    const nextLinkedTaskIds = Array.from(linkedSet).slice(-20);

    const patch: Record<string, unknown> = {
      messages: nextMessages,
      linkedTaskIds: nextLinkedTaskIds,
    };
    if (options?.title?.trim()) {
      patch.title = options.title.trim().slice(0, 140);
    }

    return this.client.updateDocFields<
      ConversationThread & Record<string, unknown>
    >(this.user, `users/${this.user.uid}/conversations/${id}`, patch);
  }

  async delete(id: string): Promise<boolean> {
    return this.client.deleteDoc(
      this.user,
      `users/${this.user.uid}/conversations/${id}`,
    );
  }
}

/* -------------------------------------------------------------------------- */
/* In-Memory Repositories (Dev Preview Session + Automated Tests)             */
/* -------------------------------------------------------------------------- */

export class InMemoryTaskRepository implements ITaskRepository {
  private tasks = new Map<string, NexusTask>();

  async list(): Promise<NexusTask[]> {
    return Array.from(this.tasks.values()).sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  async getById(id: string): Promise<NexusTask | null> {
    const found = this.tasks.get(id);
    return found ? structuredClone(found) : null;
  }

  async save(task: NexusTask, expectedBlackboardVersion?: number): Promise<NexusTask> {
    const existing = this.tasks.get(task.id);
    if (
      existing &&
      expectedBlackboardVersion !== undefined &&
      existing.blackboard &&
      existing.blackboard.version !== expectedBlackboardVersion
    ) {
      throw new BlackboardConflictError(
        `Blackboard version conflict on task "${task.id}": expected v${expectedBlackboardVersion}, found v${existing.blackboard.version}.`,
      );
    }

    const clone = structuredClone(task);
    clone.updatedAt = new Date().toISOString();
    this.tasks.set(clone.id, clone);
    return structuredClone(clone);
  }

  async attachIrysReceipt(
    taskId: string,
    receipt: IrysReceipt,
  ): Promise<NexusTask> {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error(`Task ${taskId} not found.`);
    }
    task.irysReceipt = receipt;
    task.updatedAt = new Date().toISOString();
    return structuredClone(task);
  }
}

export class InMemoryMemoryRepository implements IMemoryRepository {
  private records = new Map<string, MemoryRecord>();

  constructor(initialRecords: MemoryRecord[] = []) {
    for (const rec of initialRecords) {
      this.records.set(rec.id, rec);
    }
  }

  async list(
    query?: string,
    category: MemoryCategory | 'all' = 'all',
    tag?: string,
  ): Promise<MemoryRecord[]> {
    const normalizedQuery = query?.trim().toLowerCase() ?? '';
    const normalizedTag = tag?.trim().toLowerCase() ?? '';
    return Array.from(this.records.values())
      .filter((record) => {
        if (category !== 'all' && record.category !== category) {
          return false;
        }
        if (
          normalizedTag &&
          !record.tags.some((t) => t.toLowerCase() === normalizedTag)
        ) {
          return false;
        }
        if (!normalizedQuery) {
          return true;
        }
        return (
          record.title.toLowerCase().includes(normalizedQuery) ||
          record.content.toLowerCase().includes(normalizedQuery) ||
          record.tags.some((t) => t.toLowerCase().includes(normalizedQuery))
        );
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }

  async getById(id: string): Promise<MemoryRecord | null> {
    return this.records.get(id) ?? null;
  }

  async getManyByIds(ids: string[]): Promise<MemoryRecord[]> {
    const items: MemoryRecord[] = [];
    for (const id of ids) {
      const record = this.records.get(id);
      if (record) items.push(record);
    }
    return items;
  }

  async create(
    input: Omit<MemoryRecord, 'id' | 'createdAt' | 'updatedAt' | 'persistenceMode'>,
  ): Promise<MemoryRecord> {
    const normTitle = input.title.trim().toLowerCase();
    const normContent = input.content.trim().toLowerCase();
    for (const existing of this.records.values()) {
      if (
        existing.title.trim().toLowerCase() === normTitle &&
        existing.content.trim().toLowerCase() === normContent
      ) {
        throw new DuplicateMemoryError(
          `A memory record with identical title and content already exists (${existing.id}).`,
        );
      }
    }

    const now = new Date().toISOString();
    const record: MemoryRecord = {
      ...input,
      id: `mem_${crypto.randomUUID().slice(0, 8)}`,
      persistenceMode: 'in_memory_session',
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(record.id, record);
    return record;
  }

  async update(
    id: string,
    patch: {
      title?: string;
      content?: string;
      category?: MemoryCategory;
      tags?: string[];
      irysTxId?: string;
    },
  ): Promise<MemoryRecord | null> {
    const existing = this.records.get(id);
    if (!existing) return null;
    const updated: MemoryRecord = {
      ...existing,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.content !== undefined ? { content: patch.content } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
      ...(patch.irysTxId !== undefined ? { irysTxId: patch.irysTxId } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.records.set(id, updated);
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    return this.records.delete(id);
  }
}

export class InMemoryAgentRepository implements IAgentRepository {
  private agents = new Map<string, AgentDefinition>();

  constructor(initialAgents: AgentDefinition[] = DEFAULT_AGENTS) {
    for (const agent of initialAgents) {
      this.agents.set(agent.id, structuredClone(agent));
    }
  }

  async list(): Promise<AgentDefinition[]> {
    return Array.from(this.agents.values());
  }

  async getById(id: string): Promise<AgentDefinition | null> {
    return this.agents.get(id) ?? null;
  }

  async create(agent: AgentDefinition): Promise<AgentDefinition> {
    const clone = structuredClone(agent);
    this.agents.set(clone.id, clone);
    return clone;
  }

  async update(agent: AgentDefinition): Promise<AgentDefinition> {
    const clone = structuredClone(agent);
    this.agents.set(clone.id, clone);
    return clone;
  }
}

export class InMemoryIrysLogRepository implements IIrysLogRepository {
  private logs: IrysRequestLog[] = [];

  async list(): Promise<IrysRequestLog[]> {
    return [...this.logs].sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
  }

  async append(
    log: Omit<IrysRequestLog, 'id' | 'timestamp'>,
  ): Promise<IrysRequestLog> {
    const entry: IrysRequestLog = {
      ...log,
      id: `irys_log_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
    };
    this.logs.unshift(entry);
    if (this.logs.length > 100) this.logs.length = 100;
    return entry;
  }
}

export class InMemoryConversationRepository
  implements IConversationRepository
{
  private threads = new Map<string, ConversationThread>();

  async list(): Promise<ConversationThread[]> {
    return Array.from(this.threads.values())
      .map((t) => structuredClone(t))
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
  }

  async getById(id: string): Promise<ConversationThread | null> {
    const found = this.threads.get(id);
    return found ? structuredClone(found) : null;
  }

  async create(input: {
    title: string;
    mode: OperatingMode;
    initialMessages?: ConversationMessage[];
    linkedTaskIds?: string[];
  }): Promise<ConversationThread> {
    const now = new Date().toISOString();
    const thread: ConversationThread = {
      id: `conv_${crypto.randomUUID().slice(0, 8)}`,
      title: input.title.trim().slice(0, 140) || 'NEXORA AI Workspace Thread',
      mode: input.mode,
      linkedTaskIds: Array.from(new Set(input.linkedTaskIds ?? [])).slice(0, 20),
      messages: (input.initialMessages ?? []).slice(-40),
      createdAt: now,
      updatedAt: now,
    };
    this.threads.set(thread.id, structuredClone(thread));
    return thread;
  }

  async appendMessage(
    id: string,
    message: Omit<ConversationMessage, 'id' | 'timestamp'> & {
      timestamp?: string;
    },
    options?: { linkedTaskId?: string; title?: string },
  ): Promise<ConversationThread | null> {
    const existing = this.threads.get(id);
    if (!existing) return null;

    const entry: ConversationMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      role: message.role,
      content: message.content.slice(0, 4000),
      timestamp: message.timestamp ?? new Date().toISOString(),
      ...(message.linkedTaskId ? { linkedTaskId: message.linkedTaskId } : {}),
      ...(message.usedMemoryIds?.length
        ? { usedMemoryIds: message.usedMemoryIds.slice(0, 8) }
        : {}),
      ...(message.verificationLabel
        ? { verificationLabel: message.verificationLabel }
        : {}),
    };

    const linkedSet = new Set(existing.linkedTaskIds);
    if (options?.linkedTaskId) linkedSet.add(options.linkedTaskId);
    if (message.linkedTaskId) linkedSet.add(message.linkedTaskId);

    const updated: ConversationThread = {
      ...existing,
      title: options?.title?.trim()
        ? options.title.trim().slice(0, 140)
        : existing.title,
      linkedTaskIds: Array.from(linkedSet).slice(-20),
      messages: [...existing.messages, entry].slice(-40),
      updatedAt: new Date().toISOString(),
    };
    this.threads.set(id, structuredClone(updated));
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    return this.threads.delete(id);
  }
}

const fallbackInMemoryBundle: RepositoryBundle = {
  persistent: false,
  engine: 'InMemoryRepository (Development Preview Session)',
  tasks: new InMemoryTaskRepository(),
  memories: new InMemoryMemoryRepository(),
  agents: new InMemoryAgentRepository(),
  irysLogs: new InMemoryIrysLogRepository(),
  conversations: new InMemoryConversationRepository(),
};

export function createUserRepositories(
  user?: VerifiedUserContext | null,
  options?: { allowDevEphemeral?: boolean },
): RepositoryBundle {
  const firebaseCfg = loadFirebaseConfig();
  if (!firebaseCfg) {
    return fallbackInMemoryBundle;
  }

  if (!user) {
    // Only permitted when explicitly invoked from non-production dev preview middleware
    if (options?.allowDevEphemeral && process.env.NODE_ENV !== 'production') {
      return fallbackInMemoryBundle;
    }
    throw new FirestoreRestError(
      'Authentication required to access persistent Firestore workspace.',
      401,
    );
  }

  const client = new FirestoreRestClient(firebaseCfg);
  return {
    persistent: true,
    engine: 'FirestoreRestRepository (Server-Side)',
    tasks: new FirestoreTaskRepository(client, user),
    memories: new FirestoreMemoryRepository(client, user),
    agents: new FirestoreAgentRepository(client, user),
    irysLogs: new FirestoreIrysLogRepository(client, user),
    conversations: new FirestoreConversationRepository(client, user),
  };
}
