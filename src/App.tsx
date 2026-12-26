import { onAuthStateChanged, type User } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LogIn, ShieldCheck } from 'lucide-react';
import { AgentsView } from './components/AgentsView';
import { EvaluationHistoryView } from './components/EvaluationHistoryView';
import { LayoutShell } from './components/LayoutShell';
import { MemoryView } from './components/MemoryView';
import { OverviewDashboard } from './components/OverviewDashboard';
import { ResearchAnalysisView } from './components/ResearchAnalysisView';
import { SettingsIntegrationsView } from './components/SettingsIntegrationsView';
import { WorkspaceView } from './components/WorkspaceView';
import { auth, logOut, signInWithGoogle } from './firebase';
import { apiClient } from './services/apiClient';
import {
  loadBiometricProfile,
} from './services/biometricAuth';
import {
  isTauriDesktopRuntime,
  loadDesktopPreferences,
  saveDesktopPreferences,
  sendDesktopOrWebNotification,
} from './services/desktopBridge';
import {
  collectBrowserDeviceTelemetry,
  type BrowserDeviceTelemetry,
} from './services/deviceTelemetry';
import {
  getOperatingMode,
  loadLocalWorkspaceVault,
  saveLocalWorkspaceVault,
  setOperatingMode as persistOperatingMode,
} from './services/modeManager';
import type {
  AgentDefinition,
  BiometricReadinessProfile,
  ConversationMessage,
  ConversationThread,
  DashboardPage,
  DesktopPreferences,
  IrysIntegrationStatus,
  IrysRequestLog,
  MemoryCategory,
  MemoryRecord,
  MemorySourceType,
  NexusTask,
  OperatingMode,
  SystemReadinessReport,
  SystemStatusResponse,
} from './shared/types';

function createLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function summarizeTaskForThread(task: NexusTask): string {
  if (task.status === 'completed') {
    const synthesis =
      task.analysisOutput?.executiveSummary ||
      task.researchOutput?.overview ||
      task.finalSynthesis?.recommendations?.[0] ||
      'Multi-agent orchestration completed.';
    return `Task ${task.id} completed: ${synthesis.slice(0, 500)}`;
  }
  if (task.status === 'failed') {
    return `Task ${task.id} failed: ${task.errorMessage || 'Execution encountered an error.'}`;
  }
  return `Task ${task.id} was cancelled.`;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activePage, setActivePage] = useState<DashboardPage>('overview');
  const [operatingMode, setOperatingModeState] = useState<OperatingMode>(() =>
    getOperatingMode('cloud'),
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const isDesktopRuntime = isTauriDesktopRuntime();

  const [systemStatus, setSystemStatus] = useState<SystemStatusResponse | null>(
    null,
  );
  const [readinessReport, setReadinessReport] =
    useState<SystemReadinessReport | null>(null);
  const [browserTelemetry, setBrowserTelemetry] =
    useState<BrowserDeviceTelemetry | null>(null);
  const [desktopPrefs, setDesktopPrefs] = useState<DesktopPreferences>(() =>
    loadDesktopPreferences(),
  );
  const [biometricProfile, setBiometricProfile] =
    useState<BiometricReadinessProfile>(() => loadBiometricProfile());

  const [agents, setAgents] = useState<AgentDefinition[]>([]);
  const [tasks, setTasks] = useState<NexusTask[]>([]);
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationThread[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null,
  );
  const [irysStatus, setIrysStatus] = useState<IrysIntegrationStatus | null>(
    null,
  );
  const [irysLogs, setIrysLogs] = useState<IrysRequestLog[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [memoriesLoading, setMemoriesLoading] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const taskConversationMapRef = useRef<Map<string, string>>(new Map());
  const terminalTasksProcessedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (desktopPrefs.windowTitle.trim()) {
      document.title = `${desktopPrefs.windowTitle.trim()} — Multi-Agent Intelligence Platform`;
    }
  }, [desktopPrefs.windowTitle]);

  const loadWorkspace = useCallback(async () => {
    setInitialLoading(true);
    try {
      const telemetryPromise = collectBrowserDeviceTelemetry().catch(() => null);

      if (operatingMode === 'local') {
        const vault = loadLocalWorkspaceVault();
        const localTasks = vault?.tasks ?? [];
        const localMemories = vault?.memories ?? [];
        const localConversations = vault?.conversations ?? [];

        setTasks(localTasks);
        setMemories(localMemories);
        setConversations(localConversations);
        setActiveConversationId((prev) =>
          prev && localConversations.some((c) => c.id === prev)
            ? prev
            : (localConversations[0]?.id ?? null),
        );
        setActiveTaskId((prev) =>
          prev && localTasks.some((t) => t.id === prev)
            ? prev
            : (localTasks[0]?.id ?? null),
        );

        const [telemetry, health, ready, agentList] = await Promise.all([
          telemetryPromise,
          apiClient.getSystemHealth().catch(() => null),
          apiClient.getReadinessReport().catch(() => null),
          apiClient.listAgents().catch(() => [] as AgentDefinition[]),
        ]);
        setBrowserTelemetry(telemetry);
        if (health) {
          setSystemStatus(health);
          setIrysStatus(health.irys);
        }
        if (ready) {
          setReadinessReport(ready);
        }
        if (agentList.length > 0) {
          setAgents(agentList);
        }
        setGlobalError(null);
        return;
      }

      const [health, ready, telemetry] = await Promise.all([
        apiClient.getSystemHealth(),
        apiClient.getReadinessReport().catch(() => null),
        telemetryPromise,
      ]);
      setSystemStatus(health);
      setIrysStatus(health.irys);
      setReadinessReport(ready);
      setBrowserTelemetry(telemetry);

      const devPreviewAllowed = health.storage.devPreviewAvailable !== false;
      if (!user && !devPreviewAllowed) {
        setTasks([]);
        setMemories([]);
        setAgents([]);
        setConversations([]);
        setActiveConversationId(null);
        setIrysLogs([]);
        setGlobalError(null);
        return;
      }

      const [
        agentList,
        taskList,
        memoryList,
        conversationList,
        status,
        logs,
      ] = await Promise.all([
        apiClient.listAgents(),
        apiClient.listTasks(),
        apiClient.listMemories(),
        apiClient.listConversations().catch(() => [] as ConversationThread[]),
        apiClient.getIrysStatus(),
        apiClient.listIrysLogs(),
      ]);

      setAgents(agentList);
      setTasks(taskList);
      setMemories(memoryList);
      setConversations(conversationList);
      setActiveConversationId((prev) =>
        prev && conversationList.some((c) => c.id === prev)
          ? prev
          : (conversationList[0]?.id ?? null),
      );
      setIrysStatus(status);
      setIrysLogs(logs);
      setGlobalError(null);
    } catch (err) {
      if (operatingMode === 'cloud') {
        setGlobalError(
          err instanceof Error
            ? err.message
            : 'Unable to reach NEXORA AI backend services.',
        );
      }
    } finally {
      setInitialLoading(false);
    }
  }, [user, operatingMode]);

  useEffect(() => {
    if (!authReady) return;
    void loadWorkspace();
  }, [authReady, loadWorkspace]);

  // Persist private local vault strictly while operating in LOCAL mode
  useEffect(() => {
    if (initialLoading || operatingMode !== 'local') return;
    saveLocalWorkspaceVault({
      savedAt: new Date().toISOString(),
      tasks,
      memories,
      conversations,
    });
  }, [initialLoading, operatingMode, tasks, memories, conversations]);

  const handleTaskTerminalState = useCallback(
    async (updatedTask: NexusTask) => {
      if (terminalTasksProcessedRef.current.has(updatedTask.id)) return;
      terminalTasksProcessedRef.current.add(updatedTask.id);

      const summary = summarizeTaskForThread(updatedTask);
      const linkedConversationId = taskConversationMapRef.current.get(
        updatedTask.id,
      );

      if (linkedConversationId) {
        const verificationLabel: ConversationMessage['verificationLabel'] =
          updatedTask.status === 'completed'
            ? updatedTask.finalSynthesis
              ? 'verified_synthesis'
              : 'generated_response'
            : 'system_notice';

        if (operatingMode === 'local') {
          const msg: ConversationMessage = {
            id: createLocalId('msg'),
            role: 'assistant',
            content: summary,
            timestamp: new Date().toISOString(),
            linkedTaskId: updatedTask.id,
            usedMemoryIds: updatedTask.usedMemories?.map((m) => m.id),
            verificationLabel,
          };
          setConversations((prev) =>
            prev.map((c) =>
              c.id === linkedConversationId
                ? {
                    ...c,
                    linkedTaskIds: c.linkedTaskIds.includes(updatedTask.id)
                      ? c.linkedTaskIds
                      : [updatedTask.id, ...c.linkedTaskIds].slice(0, 20),
                    messages: [...c.messages, msg].slice(-40),
                    updatedAt: msg.timestamp,
                  }
                : c,
            ),
          );
        } else {
          try {
            const updatedThread = await apiClient.appendConversationMessage(
              linkedConversationId,
              {
                role: 'assistant',
                content: summary,
                linkedTaskId: updatedTask.id,
                usedMemoryIds: updatedTask.usedMemories?.map((m) => m.id),
                verificationLabel,
              },
            );
            setConversations((prev) =>
              prev.map((c) => (c.id === updatedThread.id ? updatedThread : c)),
            );
          } catch {
            // Ignore non-fatal thread update error
          }
        }
      }

      if (desktopPrefs.nativeNotifications) {
        void sendDesktopOrWebNotification(
          `NEXORA AI · ${updatedTask.title}`,
          summary,
        );
      }
    },
    [desktopPrefs.nativeNotifications, operatingMode],
  );

  const hasRunningTask = tasks.some(
    (t) => t.status === 'running' || t.status === 'queued',
  );
  const canAccessWorkspace = Boolean(
    user || systemStatus?.storage.devPreviewAvailable !== false,
  );

  // Subscribe to per-owner SSE execution events (falls back to polling on stream drop)
  useEffect(() => {
    if (
      !authReady ||
      initialLoading ||
      !canAccessWorkspace ||
      !isOnline
    ) {
      setSseConnected(false);
      return;
    }

    const unsubscribe = apiClient.subscribeToTaskEvents({
      onConnected: () => setSseConnected(true),
      onFallbackError: () => setSseConnected(false),
      onTaskUpdate: (msg) => {
        if (msg.task) {
          const updatedTask = msg.task;
          setTasks((prev) => {
            const exists = prev.some((t) => t.id === updatedTask.id);
            return exists
              ? prev.map((t) => (t.id === updatedTask.id ? updatedTask : t))
              : [updatedTask, ...prev];
          });

          if (
            updatedTask.status === 'completed' ||
            updatedTask.status === 'failed' ||
            updatedTask.status === 'cancelled'
          ) {
            void handleTaskTerminalState(updatedTask);
            if (operatingMode === 'cloud') {
              void Promise.all([
                apiClient.listAgents(),
                apiClient.listMemories(),
                apiClient.listIrysLogs(),
                apiClient.getSystemHealth(),
                apiClient.getReadinessReport().catch(() => null),
              ])
                .then(([agentList, memoryList, logs, health, ready]) => {
                  setAgents(agentList);
                  setMemories(memoryList);
                  setIrysLogs(logs);
                  setSystemStatus(health);
                  setIrysStatus(health.irys);
                  if (ready) setReadinessReport(ready);
                })
                .catch(() => {
                  // Non-fatal background telemetry refresh failure
                });
            }
          } else {
            void apiClient
              .listAgents()
              .then(setAgents)
              .catch(() => undefined);
          }
        }
      },
    });

    return () => {
      setSseConnected(false);
      unsubscribe();
    };
  }, [
    authReady,
    initialLoading,
    canAccessWorkspace,
    isOnline,
    user,
    operatingMode,
    handleTaskTerminalState,
  ]);

  // Fallback polling when tasks are active and SSE is unavailable
  useEffect(() => {
    if (!canAccessWorkspace || !hasRunningTask || sseConnected || !isOnline) {
      return;
    }
    const interval = window.setInterval(async () => {
      try {
        const [taskList, agentList, health, memoryList, logs, ready] =
          await Promise.all([
            apiClient.listTasks(),
            apiClient.listAgents(),
            apiClient.getSystemHealth(),
            apiClient.listMemories(),
            apiClient.listIrysLogs(),
            apiClient.getReadinessReport().catch(() => null),
          ]);

        for (const t of taskList) {
          if (
            t.status === 'completed' ||
            t.status === 'failed' ||
            t.status === 'cancelled'
          ) {
            void handleTaskTerminalState(t);
          }
        }

        if (operatingMode === 'cloud') {
          setTasks(taskList);
          setMemories(memoryList);
        } else {
          // In local mode, update only tasks currently tracked in the local session
          setTasks((prev) =>
            prev.map((localT) => {
              const remote = taskList.find((r) => r.id === localT.id);
              return remote ?? localT;
            }),
          );
        }
        setAgents(agentList);
        setSystemStatus(health);
        setIrysStatus(health.irys);
        setIrysLogs(logs);
        if (ready) setReadinessReport(ready);
      } catch {
        // Keep existing state on transient poll error
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [
    canAccessWorkspace,
    hasRunningTask,
    sseConnected,
    isOnline,
    operatingMode,
    handleTaskTerminalState,
  ]);

  const handleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In failed.',
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setTasks([]);
    setMemories([]);
    setAgents([]);
    setConversations([]);
    setActiveConversationId(null);
    setIrysLogs([]);
    setActiveTaskId(null);
  };

  const handleChangeOperatingMode = (nextMode: OperatingMode) => {
    if (nextMode === operatingMode) return;
    persistOperatingMode(nextMode);
    setOperatingModeState(nextMode);
  };

  const handleUpdateDesktopPrefs = (nextPrefs: DesktopPreferences) => {
    const saved = saveDesktopPreferences(nextPrefs);
    setDesktopPrefs(saved);
  };

  const handleCreateConversation = async (
    title: string,
  ): Promise<ConversationThread> => {
    if (operatingMode === 'local') {
      const now = new Date().toISOString();
      const thread: ConversationThread = {
        id: createLocalId('conv'),
        title: title.trim() || 'Local NEXORA AI Session',
        mode: 'local',
        linkedTaskIds: [],
        messages: [],
        createdAt: now,
        updatedAt: now,
      };
      setConversations((prev) => [thread, ...prev]);
      setActiveConversationId(thread.id);
      return thread;
    }

    const created = await apiClient.createConversation({
      title,
      mode: operatingMode,
    });
    setConversations((prev) => [created, ...prev]);
    setActiveConversationId(created.id);
    return created;
  };

  const handleAppendConversationMessage = async (
    conversationId: string,
    payload: {
      role: 'user' | 'assistant' | 'system';
      content: string;
      linkedTaskId?: string;
      verificationLabel?:
        | 'verified_synthesis'
        | 'generated_response'
        | 'system_notice';
    },
  ): Promise<ConversationThread> => {
    if (operatingMode === 'local') {
      const now = new Date().toISOString();
      const msg: ConversationMessage = {
        id: createLocalId('msg'),
        role: payload.role,
        content: payload.content,
        timestamp: now,
        ...(payload.linkedTaskId ? { linkedTaskId: payload.linkedTaskId } : {}),
        ...(payload.verificationLabel
          ? { verificationLabel: payload.verificationLabel }
          : {}),
      };
      const existing = conversations.find((c) => c.id === conversationId);
      if (!existing) {
        throw new Error(`Conversation "${conversationId}" was not found.`);
      }
      const updatedThread: ConversationThread = {
        ...existing,
        linkedTaskIds:
          payload.linkedTaskId &&
          !existing.linkedTaskIds.includes(payload.linkedTaskId)
            ? [payload.linkedTaskId, ...existing.linkedTaskIds].slice(0, 20)
            : existing.linkedTaskIds,
        messages: [...existing.messages, msg].slice(-40),
        updatedAt: now,
      };
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? updatedThread : c)),
      );
      return updatedThread;
    }

    const updated = await apiClient.appendConversationMessage(
      conversationId,
      payload,
    );
    setConversations((prev) =>
      prev.map((c) => (c.id === updated.id ? updated : c)),
    );
    return updated;
  };

  const handleDeleteConversation = async (conversationId: string) => {
    if (operatingMode === 'cloud') {
      await apiClient.deleteConversation(conversationId);
    }
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== conversationId);
      if (activeConversationId === conversationId) {
        setActiveConversationId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
  };

  const handleSubmitTask = async (payload: {
    prompt: string;
    title?: string;
    assignedAgentIds: string[];
    attachedMemoryIds: string[];
    memoryContextLimit: number;
    maxRetries?: number;
    autoSaveInsight: boolean;
    anchorToIrys: boolean;
    conversationId?: string;
  }): Promise<NexusTask> => {
    if (!isOnline) {
      throw new Error(
        'Offline network detected. Cloud Gemini orchestration requires an active network connection.',
      );
    }
    const { conversationId, ...apiPayload } = payload;
    const created = await apiClient.createTask(apiPayload);
    const targetConvId = conversationId ?? activeConversationId;
    if (targetConvId) {
      taskConversationMapRef.current.set(created.id, targetConvId);
    }
    setTasks((prev) => [created, ...prev]);
    setActiveTaskId(created.id);
    return created;
  };

  const handleCancelTask = async (taskId: string) => {
    const updated = await apiClient.cancelTask(taskId);
    setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
  };

  const handleRetryTask = async (taskId: string) => {
    const retried = await apiClient.retryTask(taskId);
    setTasks((prev) => [retried, ...prev]);
    setActiveTaskId(retried.id);
  };

  const handleRefreshMemories = async (
    q?: string,
    category: MemoryCategory | 'all' = 'all',
    tag?: string,
  ) => {
    if (operatingMode === 'local') {
      const vault = loadLocalWorkspaceVault();
      const all = vault?.memories ?? memories;
      const filtered = all.filter((m) => {
        if (category !== 'all' && m.category !== category) return false;
        if (tag && !m.tags.includes(tag.toLowerCase())) return false;
        if (
          q &&
          !`${m.title} ${m.content} ${m.tags.join(' ')}`
            .toLowerCase()
            .includes(q.toLowerCase())
        ) {
          return false;
        }
        return true;
      });
      setMemories(filtered);
      return;
    }

    setMemoriesLoading(true);
    try {
      const list = await apiClient.listMemories({ q, category, tag });
      setMemories(list);
    } finally {
      setMemoriesLoading(false);
    }
  };

  const handleCreateMemory = async (payload: {
    title: string;
    content: string;
    category: MemoryCategory;
    tags: string[];
    sourceType?: MemorySourceType;
    provenance?: string;
    taskId?: string;
  }) => {
    if (operatingMode === 'local') {
      const now = new Date().toISOString();
      const localMem: MemoryRecord = {
        id: createLocalId('mem'),
        taskId: payload.taskId,
        title: payload.title.trim(),
        content: payload.content.trim(),
        category: payload.category,
        tags: payload.tags,
        sourceType: payload.sourceType ?? 'user_entry',
        provenance: payload.provenance ?? 'Local Mode browser vault',
        persistenceMode: 'in_memory_session',
        createdAt: now,
        updatedAt: now,
      };
      setMemories((prev) => [localMem, ...prev]);
      return;
    }

    const created = await apiClient.createMemory(payload);
    setMemories((prev) => [created, ...prev]);
  };

  const handleUpdateMemory = async (
    id: string,
    payload: {
      title?: string;
      content?: string;
      category?: MemoryCategory;
      tags?: string[];
    },
  ) => {
    if (operatingMode === 'local') {
      const now = new Date().toISOString();
      setMemories((prev) =>
        prev.map((m) => (m.id === id ? { ...m, ...payload, updatedAt: now } : m)),
      );
      return;
    }

    const updated = await apiClient.updateMemory(id, payload);
    setMemories((prev) => prev.map((m) => (m.id === id ? updated : m)));
  };

  const handleDeleteMemory = async (id: string) => {
    if (operatingMode === 'cloud') {
      await apiClient.deleteMemory(id);
    }
    setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  const handleCheckIrys = async () => {
    const res = await apiClient.runIrysCheck();
    setIrysStatus(res.status);
    setIrysLogs(res.logs);
  };

  const handlePrepareIrysPreview = async (taskId: string) => {
    const res = await apiClient.prepareIrysPreview(taskId);
    const logs = await apiClient.listIrysLogs();
    setIrysLogs(logs);
    return res;
  };

  const handleUploadTaskToIrys = async (taskId: string) => {
    const res = await apiClient.uploadToIrys({
      artifactType: 'task',
      id: taskId,
      consentConfirmed: true,
    });
    const [updatedTasks, logs] = await Promise.all([
      apiClient.listTasks(),
      apiClient.listIrysLogs(),
    ]);
    setTasks(updatedTasks);
    setIrysLogs(logs);
    setIrysStatus(res.status);
    return res;
  };

  const handleUploadMemoryToIrys = async (memoryId: string) => {
    const res = await apiClient.uploadToIrys({
      artifactType: 'memory',
      id: memoryId,
      consentConfirmed: true,
    });
    const [updatedMemories, logs] = await Promise.all([
      apiClient.listMemories(),
      apiClient.listIrysLogs(),
    ]);
    setMemories(updatedMemories);
    setIrysLogs(logs);
    setIrysStatus(res.status);
  };

  const handleRetrieveFromIrys = async (txId: string) => {
    const res = await apiClient.retrieveFromIrys(txId);
    const logs = await apiClient.listIrysLogs();
    setIrysLogs(logs);
    return res;
  };

  const handleInspectTask = (taskId: string) => {
    setActiveTaskId(taskId);
    setActivePage('workspace');
  };

  const handleInspectConversation = (conversationId: string) => {
    setActiveConversationId(conversationId);
    setActivePage('workspace');
  };

  const handleSearchMemoryJump = (query: string) => {
    setActivePage('memory');
    void handleRefreshMemories(query);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center p-6">
        <div className="w-72 h-24 rounded-xl bg-zinc-900/70 animate-pulse" />
      </div>
    );
  }

  // Production fail-closed gate (non-production enters Dev Preview directly)
  if (
    operatingMode === 'cloud' &&
    !user &&
    systemStatus?.storage.devPreviewAvailable === false
  ) {
    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-100 flex items-center justify-center p-6">
        <div className="nexus-panel rounded-xl p-8 max-w-md w-full space-y-6">
          <div className="space-y-2">
            <p className="text-xs font-medium text-red-400">
              NEXORA AI
            </p>
            <h1 className="font-display text-2xl font-semibold text-white">
              Multi-Agent Intelligence Platform
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Sign in with your verified Google account to access your private
              Firestore-backed tasks, persistent memory engine, Gemini 4 Hydrogen
              orchestration, and Irys integration controls.
            </p>
          </div>

          <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5 text-xs text-zinc-400">
            <div className="flex items-center gap-2 text-zinc-200 font-medium">
              <ShieldCheck className="h-4 w-4 text-red-500 shrink-0" />
              <span>Verified Backend Readiness</span>
            </div>
            <p>
              Database:{' '}
              <span className="text-zinc-200">
                {systemStatus?.storage.persistent
                  ? 'Firebase Firestore'
                  : 'Checking...'}
              </span>
            </p>
            <p>
              Reasoning:{' '}
              <span className="text-zinc-200">
                {systemStatus?.gemini.defaultModel ?? 'gemini-4-hydrogen'}
              </span>
            </p>
          </div>

          {authError && (
            <p role="alert" className="text-xs text-red-400">
              {authError}
            </p>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={handleSignIn}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg transition-colors"
          >
            <LogIn className="h-4 w-4" />
            <span>
              {signingIn ? 'Signing in...' : 'Sign in with Google'}
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <LayoutShell
      activePage={activePage}
      onNavigate={setActivePage}
      systemStatus={systemStatus}
      operatingMode={operatingMode}
      onToggleMode={handleChangeOperatingMode}
      isOnline={isOnline}
      isDesktop={isDesktopRuntime}
      tasks={tasks}
      memories={memories}
      conversations={conversations}
      onSelectTaskJump={handleInspectTask}
      onSelectConversationJump={handleInspectConversation}
      userDisplayName={user ? user.displayName || user.email || user.uid : null}
      isSignedIn={Boolean(user)}
      onSignIn={handleSignIn}
      onSignOut={handleSignOut}
      sseConnected={sseConnected}
    >
      {operatingMode === 'local' && (
        <div className="mb-6 rounded-xl bg-zinc-900/80 border border-zinc-700 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <p className="font-medium text-zinc-100">
              Local Mode Active (Isolated Browser Vault)
            </p>
            <p className="text-zinc-400">
              Threads and memories created in Local Mode remain inside this
              browser vault and are never auto-synced to Firebase Firestore.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleChangeOperatingMode('cloud')}
            className="px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Switch to Cloud Mode
          </button>
        </div>
      )}

      {operatingMode === 'cloud' &&
        !user &&
        !initialLoading &&
        systemStatus?.storage.devPreviewAvailable !== false && (
          <div className="mb-6 rounded-xl bg-zinc-900/80 border border-amber-500/35 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-medium text-amber-300">
                Development Preview Mode (Isolated In-Memory Session)
              </p>
              <p className="text-zinc-400">
                All 7 workspace modules and Gemini 4 Hydrogen orchestration are
                unlocked. Sign in with Google to switch to persistent Firebase
                Firestore storage.
              </p>
              {authError && (
                <p role="alert" className="text-red-400 pt-1">
                  {authError}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={signingIn}
              onClick={handleSignIn}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
          </div>
        )}

      {globalError && (
        <div
          role="alert"
          className="mb-6 rounded-xl bg-red-950/40 border border-red-500/40 p-4 flex items-center justify-between gap-4 text-xs text-red-200"
        >
          <span>{globalError}</span>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-md font-medium whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {initialLoading ? (
        <div className="space-y-4">
          <div className="h-36 rounded-xl bg-zinc-900/70 animate-pulse" />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="h-24 rounded-xl bg-zinc-900/70 animate-pulse" />
            <div className="h-24 rounded-xl bg-zinc-900/70 animate-pulse" />
            <div className="h-24 rounded-xl bg-zinc-900/70 animate-pulse" />
            <div className="h-24 rounded-xl bg-zinc-900/70 animate-pulse" />
          </div>
        </div>
      ) : (
        <>
          {activePage === 'overview' && (
            <OverviewDashboard
              systemStatus={systemStatus}
              readinessReport={readinessReport}
              browserTelemetry={browserTelemetry}
              operatingMode={operatingMode}
              isSignedIn={Boolean(user)}
              agents={agents}
              tasks={tasks}
              memories={memories}
              onNavigate={setActivePage}
              onInspectTask={handleInspectTask}
            />
          )}

          {activePage === 'workspace' && (
            <WorkspaceView
              agents={agents}
              memories={memories}
              tasks={tasks}
              conversations={conversations}
              activeConversationId={activeConversationId}
              activeTaskId={activeTaskId}
              operatingMode={operatingMode}
              geminiConfigured={Boolean(systemStatus?.gemini.configured)}
              irysStatus={irysStatus}
              onSelectTask={setActiveTaskId}
              onSelectConversation={setActiveConversationId}
              onCreateConversation={handleCreateConversation}
              onAppendConversationMessage={handleAppendConversationMessage}
              onDeleteConversation={handleDeleteConversation}
              onSubmitTask={handleSubmitTask}
              onCancelTask={handleCancelTask}
              onRetryTask={handleRetryTask}
              onSaveMemory={handleCreateMemory}
              onDeleteMemory={handleDeleteMemory}
              onSearchMemoryJump={handleSearchMemoryJump}
              onChangeMode={handleChangeOperatingMode}
              onPrepareIrysPreview={async (taskId) => {
                await handlePrepareIrysPreview(taskId);
              }}
              onUploadTaskToIrys={async (taskId) => {
                await handleUploadTaskToIrys(taskId);
              }}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'agents' && (
            <AgentsView
              agents={agents}
              tasks={tasks}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'research' && (
            <ResearchAnalysisView
              tasks={tasks}
              activeTaskId={activeTaskId}
              onSelectTask={setActiveTaskId}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'memory' && (
            <MemoryView
              memories={memories}
              persistent={Boolean(
                operatingMode === 'cloud' &&
                  user &&
                  systemStatus?.storage.persistent,
              )}
              loading={memoriesLoading}
              onRefresh={handleRefreshMemories}
              onCreateMemory={handleCreateMemory}
              onUpdateMemory={handleUpdateMemory}
              onDeleteMemory={handleDeleteMemory}
              onUploadMemoryToIrys={handleUploadMemoryToIrys}
            />
          )}

          {activePage === 'evaluation' && (
            <EvaluationHistoryView
              tasks={tasks}
              activeTaskId={activeTaskId}
              onSelectTask={setActiveTaskId}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'settings' && (
            <SettingsIntegrationsView
              systemStatus={systemStatus}
              readinessReport={readinessReport}
              browserTelemetry={browserTelemetry}
              operatingMode={operatingMode}
              onChangeOperatingMode={handleChangeOperatingMode}
              desktopPrefs={desktopPrefs}
              onUpdateDesktopPrefs={handleUpdateDesktopPrefs}
              isDesktopRuntime={isDesktopRuntime}
              biometricProfile={biometricProfile}
              onUpdateBiometricProfile={setBiometricProfile}
              irysStatus={irysStatus}
              irysLogs={irysLogs}
              tasks={tasks}
              onCheckIrys={handleCheckIrys}
              onPrepareIrysPreview={handlePrepareIrysPreview}
              onUploadTaskToIrys={handleUploadTaskToIrys}
              onRetrieveFromIrys={handleRetrieveFromIrys}
            />
          )}
        </>
      )}
    </LayoutShell>
  );
}
