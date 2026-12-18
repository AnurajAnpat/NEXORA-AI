import React from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bot,
  Cpu,
  Database,
  HardDrive,
  Server,
  ShieldAlert,
} from 'lucide-react';
import type { BrowserDeviceTelemetry } from '../services/deviceTelemetry';
import type {
  AgentDefinition,
  DashboardPage,
  MemoryRecord,
  NexusTask,
  OperatingMode,
  SystemReadinessReport,
  SystemStatusResponse,
} from '../shared/types';
import {
  TaskStatusText,
  formatIrysStateLabel,
  formatTimestamp,
  getIrysStateColor,
} from './StatusText';

interface OverviewDashboardProps {
  systemStatus: SystemStatusResponse | null;
  readinessReport: SystemReadinessReport | null;
  browserTelemetry: BrowserDeviceTelemetry | null;
  operatingMode: OperatingMode;
  isSignedIn?: boolean;
  agents: AgentDefinition[];
  tasks: NexusTask[];
  memories: MemoryRecord[];
  onNavigate: (page: DashboardPage) => void;
  onInspectTask: (taskId: string) => void;
}

function formatBytesToMb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  systemStatus,
  readinessReport,
  browserTelemetry,
  operatingMode,
  isSignedIn,
  agents,
  tasks,
  memories,
  onNavigate,
  onInspectTask,
}) => {
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const runningCount = tasks.filter((t) => t.status === 'running').length;
  const failedTasks = tasks.filter((t) => t.status === 'failed');
  const anchoredCount = tasks.filter((t) => Boolean(t.irysReceipt)).length;
  const persistentSession = Boolean(
    operatingMode === 'cloud' && isSignedIn && systemStatus?.storage.persistent,
  );

  const hardware = readinessReport?.hardware;
  const recentErrors = readinessReport?.recentErrors ?? [];

  return (
    <div className="space-y-8">
      {/* Executive Hero Band */}
      <section className="nexus-panel rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-red-400">
            MYRA NEXUS × IRYS · System Intelligence &amp; Operations
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Persistent Intelligence. Coordinated Reasoning. Measurable Impact.
          </h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Real-time operational cockpit across multi-agent Gemini 4 Hydrogen
            orchestration, user-scoped Firestore or isolated Local Mode storage,
            live host resource telemetry, and modular Irys datachain readiness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('workspace')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <span>Open AI Workspace</span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <span>Modes &amp; Integrations</span>
          </button>
        </div>
      </section>

      {/* Primary KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="nexus-surface rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>NEXUS Tasks</span>
            <TerminalIcon />
          </div>
          <p className="font-display text-2xl font-semibold text-white tabular-nums">
            {tasks.length}
          </p>
          <p className="text-xs text-zinc-500 tabular-nums">
            {completedCount} completed · {runningCount} active ·{' '}
            {failedTasks.length} failed · {anchoredCount} on Irys
          </p>
        </div>

        <div className="nexus-surface rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Registered Agents</span>
            <Bot className="h-4 w-4 text-zinc-500" />
          </div>
          <p className="font-display text-2xl font-semibold text-white tabular-nums">
            {agents.length}
          </p>
          <p className="text-xs text-zinc-500">
            Orchestrator, Research, Analysis, Evaluation
          </p>
        </div>

        <div className="nexus-surface rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Storage &amp; Operating Mode</span>
            <Database className="h-4 w-4 text-zinc-500" />
          </div>
          <p className="font-display text-2xl font-semibold text-white tabular-nums">
            {memories.length} memories
          </p>
          <p
            className={`text-xs ${
              operatingMode === 'local'
                ? 'text-amber-400'
                : persistentSession
                  ? 'text-emerald-400'
                  : 'text-amber-400'
            }`}
          >
            {operatingMode === 'local'
              ? 'Local Mode (Isolated Vault)'
              : persistentSession
                ? 'Cloud Mode (Firestore)'
                : 'Cloud Preview (In-Memory)'}
          </p>
        </div>

        <div className="nexus-surface rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Irys &amp; Gemini Status</span>
            <HardDrive className="h-4 w-4 text-zinc-500" />
          </div>
          <p
            className={`font-display text-lg font-semibold ${getIrysStateColor(
              systemStatus?.irys.connectionState,
            )}`}
          >
            {formatIrysStateLabel(systemStatus?.irys.connectionState)}
          </p>
          <p className="text-xs text-zinc-500 truncate">
            Gemini:{' '}
            {systemStatus?.gemini.configured ? 'Configured' : 'Key Missing'} ·{' '}
            {systemStatus?.irys.network
              ? `Irys: ${systemStatus.irys.network}`
              : 'Irys Unconfigured'}
          </p>
        </div>
      </section>

      {systemStatus && !systemStatus.gemini.configured && (
        <div className="nexus-surface rounded-xl p-4 flex items-start gap-3 border-amber-500/40">
          <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-sm text-zinc-300 space-y-1">
            <p className="font-medium text-amber-300">
              Google Gemini API key not detected on server
            </p>
            <p className="text-xs text-zinc-400">
              Add <span className="font-mono text-zinc-200">GEMINI_API_KEY</span>{' '}
              in AI Studio Settings &gt; Secrets to run live multi-agent
              orchestrations.
            </p>
          </div>
        </div>
      )}

      {/* System Intelligence Telemetry & Error History Row */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="nexus-surface rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-red-500" />
              <h3 className="font-display text-sm font-semibold text-white">
                Backend Runtime &amp; Hardware Readiness
              </h3>
            </div>
            <span
              className={`text-xs font-medium ${
                readinessReport?.status === 'ready'
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }`}
            >
              {readinessReport?.status === 'ready' ? 'Ready' : 'Degraded'}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs">
            <div>
              <dt className="text-zinc-500">Server Uptime</dt>
              <dd className="text-zinc-200 font-mono tabular-nums mt-0.5">
                {readinessReport ? `${readinessReport.uptimeSeconds}s` : 'Loading...'}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Active Streams / Tasks</dt>
              <dd className="text-zinc-200 font-mono tabular-nums mt-0.5">
                {readinessReport?.activeSseClients ?? 0} SSE ·{' '}
                {readinessReport?.activeOrchestrations ?? 0} active
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Host CPU &amp; Platform</dt>
              <dd className="text-zinc-200 font-mono tabular-nums mt-0.5 truncate">
                {hardware
                  ? `${hardware.cpuCount} cores · ${hardware.platform}/${hardware.arch}`
                  : 'Unavailable'}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Process / System RAM</dt>
              <dd className="text-zinc-200 font-mono tabular-nums mt-0.5">
                {hardware
                  ? `${formatBytesToMb(hardware.processRssBytes)} RSS · ${formatBytesToMb(hardware.freeMemoryBytes)} free`
                  : 'Unavailable'}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Client Battery Sensor</dt>
              <dd className="text-zinc-300 font-mono tabular-nums mt-0.5">
                {browserTelemetry?.batterySupported &&
                browserTelemetry.batteryLevelPercent !== null
                  ? `${browserTelemetry.batteryLevelPercent}% (${browserTelemetry.batteryCharging ? 'Charging' : 'Battery'})`
                  : 'Unavailable on this browser/OS'}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500">Browser Local Storage</dt>
              <dd className="text-zinc-300 font-mono tabular-nums mt-0.5">
                {browserTelemetry?.storageSupported &&
                browserTelemetry.storageQuotaMb !== null
                  ? `${browserTelemetry.storageUsageMb ?? 0} / ${browserTelemetry.storageQuotaMb} MB`
                  : 'Unavailable'}
              </dd>
            </div>
          </dl>

          {hardware?.unavailableReason && (
            <p className="text-xs text-zinc-500 flex items-start gap-1.5 pt-1 border-t border-zinc-800/80">
              <Cpu className="h-3.5 w-3.5 shrink-0 mt-0.5 text-zinc-500" />
              <span>{hardware.unavailableReason}</span>
            </p>
          )}
        </div>

        <div className="nexus-surface rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-red-500" />
              <h3 className="font-display text-sm font-semibold text-white">
                Error &amp; Recovery History
              </h3>
            </div>
            <span className="text-xs text-zinc-500 font-mono tabular-nums">
              {recentErrors.length + failedTasks.length} event(s)
            </span>
          </div>

          {recentErrors.length === 0 && failedTasks.length === 0 ? (
            <p className="text-xs text-zinc-400 py-4">
              No runtime errors or failed tasks recorded in the current backend
              lifecycle. Interrupted tasks recovered on restart:{' '}
              <span className="font-mono text-zinc-200 tabular-nums">
                {readinessReport?.recoveredInterruptedTasks ?? 0}
              </span>
              .
            </p>
          ) : (
            <div className="divide-y divide-zinc-800/80 max-h-56 overflow-y-auto text-xs">
              {recentErrors.map((err) => (
                <div key={err.id} className="py-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-red-400">
                      <AlertCircle className="h-3 w-3 shrink-0" />
                      <span>{err.source}</span>
                      {err.statusCode ? ` (${err.statusCode})` : ''}
                    </span>
                    <span className="text-zinc-500 tabular-nums">
                      {formatTimestamp(err.timestamp)}
                    </span>
                  </div>
                  <p className="text-zinc-300">{err.message}</p>
                </div>
              ))}
              {failedTasks.slice(0, 4).map((ft) => (
                <div key={ft.id} className="py-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onInspectTask(ft.id)}
                      className="font-mono text-amber-400 hover:underline text-left"
                    >
                      Task {ft.id} failed
                    </button>
                    <span className="text-zinc-500 tabular-nums">
                      {formatTimestamp(ft.updatedAt)}
                    </span>
                  </div>
                  <p className="text-zinc-400 truncate">
                    {ft.errorMessage ?? 'Task execution failed.'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Two-Column Split: Recent Orchestrations + Agent Readiness */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 nexus-surface rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Recent Orchestrations
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                {operatingMode === 'local'
                  ? 'Local Mode session tasks (isolated from Cloud Firestore)'
                  : persistentSession
                    ? 'Persisted in Firebase Firestore across server restarts'
                    : 'Active in-memory dev preview session tasks'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('workspace')}
              className="text-xs font-medium text-red-400 hover:text-red-300 whitespace-nowrap"
            >
              Launch Task
            </button>
          </div>

          {tasks.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-zinc-300">
                No orchestrations stored yet for this session.
              </p>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Open the AI Workspace to converse with MYRA, run safe assistant
                commands, or dispatch a research request across the multi-agent
                pipeline.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('workspace')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
              >
                <span>Start First Orchestration</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/80">
              {tasks.slice(0, 6).map((task) => (
                <div
                  key={task.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-zinc-900/50 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <button
                      type="button"
                      onClick={() => onInspectTask(task.id)}
                      className="text-sm font-medium text-zinc-100 hover:text-red-400 text-left truncate block max-w-full transition-colors"
                    >
                      {task.title}
                    </button>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 tabular-nums">
                      <span className="font-mono">{task.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{task.modelUsed}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestamp(task.createdAt)}</span>
                      {task.irysReceipt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-400 font-mono">
                            Irys: {task.irysReceipt.txId.slice(0, 10)}...
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-4">
                    <TaskStatusText status={task.status} />
                    <button
                      type="button"
                      onClick={() => onInspectTask(task.id)}
                      className="text-xs text-zinc-400 hover:text-white whitespace-nowrap"
                    >
                      Inspect
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="nexus-surface rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white">
              Agent Readiness
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="text-xs font-medium text-zinc-400 hover:text-white whitespace-nowrap"
            >
              Manage
            </button>
          </div>
          <div className="divide-y divide-zinc-800/80">
            {agents.map((agent) => (
              <div key={agent.id} className="px-5 py-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-zinc-100">
                    {agent.name}
                  </span>
                  <span className="text-xs text-zinc-400 capitalize tabular-nums">
                    {agent.status} · {agent.tasksCompleted} runs
                  </span>
                </div>
                <p className="text-xs text-zinc-500 font-mono truncate">
                  {agent.modelId}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};

const TerminalIcon: React.FC = () => (
  <svg
    className="h-4 w-4 text-zinc-500"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="4 17 10 11 4 5" />
    <line x1="12" y1="19" x2="20" y2="19" />
  </svg>
);
