import { auth } from '../firebase';
import type {
  AgentDefinition,
  AssistantCommandProposal,
  ConversationMessage,
  ConversationThread,
  ExecutionTraceEvent,
  HostHardwareTelemetry,
  IrysIntegrationStatus,
  IrysReceipt,
  IrysRequestLog,
  MemoryCategory,
  MemoryRecord,
  MemorySourceType,
  NexusTask,
  OperatingMode,
  SystemErrorEntry,
  SystemReadinessReport,
  SystemStatusResponse,
} from '../shared/types';

export class ApiClientError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...(init?.headers ?? {}),
    },
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errorMessage =
      typeof parsed === 'object' &&
      parsed !== null &&
      'error' in parsed &&
      typeof (parsed as { error: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Request failed with status ${response.status}.`;
    throw new ApiClientError(errorMessage, response.status);
  }

  return parsed as T;
}

export interface TaskSseMessage {
  taskId: string;
  eventType: ExecutionTraceEvent['type'];
  timestamp: string;
  message: string;
  task?: NexusTask;
}

export const apiClient = {
  getSystemHealth(): Promise<SystemStatusResponse> {
    return requestJson<SystemStatusResponse>('/api/health');
  },

  getReadinessReport(): Promise<SystemReadinessReport> {
    return requestJson<SystemReadinessReport>('/api/health/ready');
  },

  async getHostHardware(): Promise<HostHardwareTelemetry> {
    const res = await requestJson<{ hardware: HostHardwareTelemetry }>(
      '/api/system/hardware',
    );
    return res.hardware;
  },

  async getSystemErrors(): Promise<SystemErrorEntry[]> {
    const res = await requestJson<{ errors: SystemErrorEntry[] }>(
      '/api/system/errors',
    );
    return res.errors;
  },

  async interpretCommand(input: string): Promise<AssistantCommandProposal> {
    const res = await requestJson<{ proposal: AssistantCommandProposal }>(
      '/api/commands/interpret',
      {
        method: 'POST',
        body: JSON.stringify({ input }),
      },
    );
    return res.proposal;
  },

  async listAgents(): Promise<AgentDefinition[]> {
    const res = await requestJson<{ agents: AgentDefinition[] }>('/api/agents');
    return res.agents;
  },

  async listTasks(): Promise<NexusTask[]> {
    const res = await requestJson<{ tasks: NexusTask[] }>('/api/nexus/tasks');
    return res.tasks;
  },

  async getTask(id: string): Promise<NexusTask> {
    const res = await requestJson<{ task: NexusTask }>(
      `/api/nexus/tasks/${encodeURIComponent(id)}`,
    );
    return res.task;
  },

  async createTask(payload: {
    prompt: string;
    title?: string;
    assignedAgentIds?: string[];
    attachedMemoryIds?: string[];
    memoryContextLimit?: number;
    maxRetries?: number;
    autoSaveInsight?: boolean;
    anchorToIrys?: boolean;
  }): Promise<NexusTask> {
    const res = await requestJson<{ task: NexusTask }>('/api/nexus/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.task;
  },

  async cancelTask(id: string): Promise<NexusTask> {
    const res = await requestJson<{ task: NexusTask }>(
      `/api/nexus/tasks/${encodeURIComponent(id)}/cancel`,
      { method: 'POST' },
    );
    return res.task;
  },

  async retryTask(id: string): Promise<NexusTask> {
    const res = await requestJson<{ task: NexusTask }>(
      `/api/nexus/tasks/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
    );
    return res.task;
  },

  subscribeToTaskEvents(handlers: {
    onTaskUpdate: (msg: TaskSseMessage) => void;
    onConnected?: () => void;
    onFallbackError?: () => void;
  }): () => void {
    const controller = new AbortController();
    let closed = false;

    void (async () => {
      try {
        const authHeaders = await getAuthHeaders();
        const res = await fetch('/api/nexus/events', {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            ...authHeaders,
          },
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          if (!closed) handlers.onFallbackError?.();
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(':')) continue;
            let eventName = 'message';
            let dataText = '';
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataText += line.slice(5).trim();
              }
            }
            if (!dataText) continue;
            if (eventName === 'connected') {
              handlers.onConnected?.();
            } else if (eventName === 'task_update') {
              try {
                const parsed = JSON.parse(dataText) as TaskSseMessage;
                handlers.onTaskUpdate(parsed);
              } catch {
                // Ignore malformed SSE frame
              }
            }
          }
        }
      } catch {
        if (!closed && !controller.signal.aborted) {
          handlers.onFallbackError?.();
        }
      }
    })();

    return () => {
      closed = true;
      controller.abort();
    };
  },

  async listMemories(params?: {
    q?: string;
    category?: MemoryCategory | 'all';
    tag?: string;
  }): Promise<MemoryRecord[]> {
    const search = new URLSearchParams();
    if (params?.q?.trim()) {
      search.set('q', params.q.trim());
    }
    if (params?.category && params.category !== 'all') {
      search.set('category', params.category);
    }
    if (params?.tag?.trim()) {
      search.set('tag', params.tag.trim());
    }
    const qs = search.toString();
    const res = await requestJson<{ memories: MemoryRecord[] }>(
      `/api/memories${qs ? `?${qs}` : ''}`,
    );
    return res.memories;
  },

  async createMemory(payload: {
    title: string;
    content: string;
    category: MemoryCategory;
    tags: string[];
    sourceType?: MemorySourceType;
    provenance?: string;
    taskId?: string;
  }): Promise<MemoryRecord> {
    const res = await requestJson<{ memory: MemoryRecord }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.memory;
  },

  async updateMemory(
    id: string,
    payload: {
      title?: string;
      content?: string;
      category?: MemoryCategory;
      tags?: string[];
    },
  ): Promise<MemoryRecord> {
    const res = await requestJson<{ memory: MemoryRecord }>(
      `/api/memories/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    return res.memory;
  },

  async deleteMemory(id: string): Promise<void> {
    await requestJson<{ deleted: boolean }>(
      `/api/memories/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    );
  },

  async getIrysStatus(): Promise<IrysIntegrationStatus> {
    const res = await requestJson<{ status: IrysIntegrationStatus }>(
      '/api/irys/status',
    );
    return res.status;
  },

  async listIrysLogs(): Promise<IrysRequestLog[]> {
    const res = await requestJson<{ logs: IrysRequestLog[] }>('/api/irys/logs');
    return res.logs;
  },

  async runIrysCheck(): Promise<{
    status: IrysIntegrationStatus;
    logs: IrysRequestLog[];
  }> {
    return requestJson('/api/irys/check', { method: 'POST' });
  },

  async prepareIrysPreview(taskId: string): Promise<{
    log: IrysRequestLog;
    envelope: Record<string, unknown>;
  }> {
    return requestJson('/api/irys/prepare-preview', {
      method: 'POST',
      body: JSON.stringify({ taskId }),
    });
  },

  async uploadToIrys(payload: {
    artifactType: 'task' | 'memory';
    id: string;
    consentConfirmed: boolean;
  }): Promise<{
    receipt: IrysReceipt;
    log: IrysRequestLog;
    status: IrysIntegrationStatus;
  }> {
    return requestJson('/api/irys/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async retrieveFromIrys(txId: string): Promise<{
    txId: string;
    gatewayUrl: string;
    contentType: string;
    data: unknown;
    log: IrysRequestLog;
  }> {
    return requestJson('/api/irys/retrieve', {
      method: 'POST',
      body: JSON.stringify({ txId }),
    });
  },

  async listConversations(): Promise<ConversationThread[]> {
    const res = await requestJson<{ conversations: ConversationThread[] }>(
      '/api/conversations',
    );
    return res.conversations;
  },

  async createConversation(payload: {
    title: string;
    mode: OperatingMode;
    linkedTaskIds?: string[];
  }): Promise<ConversationThread> {
    const res = await requestJson<{ conversation: ConversationThread }>(
      '/api/conversations',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return res.conversation;
  },

  async appendConversationMessage(
    conversationId: string,
    payload: Omit<ConversationMessage, 'id' | 'timestamp'> & {
      title?: string;
    },
  ): Promise<ConversationThread> {
    const res = await requestJson<{ conversation: ConversationThread }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return res.conversation;
  },

  async deleteConversation(conversationId: string): Promise<void> {
    await requestJson<{ deleted: boolean }>(
      `/api/conversations/${encodeURIComponent(conversationId)}`,
      { method: 'DELETE' },
    );
  },
};
