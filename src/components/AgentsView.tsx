import React from 'react';
import { ArrowRight, Bot, Cpu, Layers } from 'lucide-react';
import type { AgentDefinition, DashboardPage, NexusTask } from '../shared/types';
import { formatTimestamp } from './StatusText';

interface AgentsViewProps {
  agents: AgentDefinition[];
  tasks: NexusTask[];
  onNavigate: (page: DashboardPage) => void;
}

export const AgentsView: React.FC<AgentsViewProps> = ({
  agents,
  tasks,
  onNavigate,
}) => {
  const recentExecutions = tasks.slice(0, 6);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            Modular Agent Orchestrator
          </h2>
          <p className="text-sm text-zinc-400 mt-1">
            Coordinated server-side multi-agent architecture over a versioned
            Blackboard with parallel research subtasks and bounded evaluation retries.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('workspace')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <span>Run Pipeline</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Agent Directory Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {agents.map((agent, index) => (
          <article
            key={agent.id}
            className="nexus-surface rounded-xl p-6 flex flex-col justify-between gap-5"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-zinc-500 font-mono">
                    <span>0{index + 1}</span>
                    <span aria-hidden="true">·</span>
                    <span>{agent.role}</span>
                  </div>
                  <h3 className="font-display text-base font-semibold text-white">
                    {agent.name}
                  </h3>
                </div>
                <span
                  className={`text-xs font-medium capitalize whitespace-nowrap ${
                    agent.status === 'active'
                      ? 'text-red-400'
                      : agent.status === 'error'
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                  }`}
                >
                  {agent.status}
                </span>
              </div>

              <p className="text-sm text-zinc-400 leading-relaxed">
                {agent.description}
              </p>

              {(agent.currentStep || agent.currentTaskId) && (
                <div className="rounded-lg bg-[#09090B] border border-red-500/30 p-2.5 text-xs space-y-0.5">
                  <p className="text-red-400 font-medium">
                    Active Execution ({agent.currentTaskId})
                  </p>
                  {agent.currentStep && (
                    <p className="text-zinc-300">{agent.currentStep}</p>
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-zinc-800/80 space-y-2">
                <p className="text-xs font-medium text-zinc-300">
                  Capabilities
                </p>
                <ul className="space-y-1 text-xs text-zinc-400 list-disc pl-4">
                  {agent.capabilities.map((cap) => (
                    <li key={cap}>{cap}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="pt-4 border-t border-zinc-800/80 space-y-1.5 text-xs text-zinc-500 tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-zinc-400">
                  {agent.modelProvider === 'gemini' ? (
                    <Cpu className="h-3.5 w-3.5 text-red-400" />
                  ) : (
                    <Layers className="h-3.5 w-3.5 text-zinc-400" />
                  )}
                  <span>{agent.modelId}</span>
                </span>
                <span>
                  {agent.tasksCompleted} runs · Last:{' '}
                  {formatTimestamp(agent.lastExecutedAt)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-zinc-500">
                <span>
                  Last duration:{' '}
                  {agent.lastDurationMs !== undefined
                    ? `${agent.lastDurationMs} ms`
                    : '—'}
                </span>
                <span>
                  Retries: {agent.retryCount ?? 0} · Failures:{' '}
                  {agent.failureCount ?? 0}
                </span>
              </div>
            </div>
          </article>
        ))}
      </section>

      {/* Orchestration Assignments Table */}
      <section className="nexus-surface rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-zinc-400" />
            <h3 className="font-display text-sm font-semibold text-white">
              Recent Task Assignments &amp; Blackboard Telemetry
            </h3>
          </div>
          <span className="text-xs text-zinc-500 tabular-nums">
            Showing {recentExecutions.length} recent runs
          </span>
        </div>

        {recentExecutions.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            No task assignments recorded yet. Execute a task in the AI Workspace
            to observe agent coordination.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400">
                  <th className="py-3 px-5 font-medium">Task</th>
                  <th className="py-3 px-4 font-medium">Assigned Pipeline</th>
                  <th className="py-3 px-4 font-medium">Handoffs / Retries</th>
                  <th className="py-3 px-4 font-medium">Blackboard / Duration</th>
                  <th className="py-3 px-5 font-medium text-right">
                    Timestamp
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {recentExecutions.map((task) => (
                  <tr key={task.id} className="hover:bg-zinc-900/40">
                    <td className="py-3 px-5 text-zinc-200 font-medium max-w-xs truncate">
                      {task.title}
                    </td>
                    <td className="py-3 px-4 text-zinc-400">
                      {task.stages
                        .filter((s) => s.status !== 'skipped')
                        .map((s) => s.agentName)
                        .join(' -> ')}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-400 tabular-nums">
                      {task.handoffs?.length ?? 0} handoffs ·{' '}
                      {task.retryCount ?? 0} retries
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-400 tabular-nums">
                      {task.blackboard ? `v${task.blackboard.version}` : '—'} ·{' '}
                      {task.executionDurationMs !== undefined
                        ? `${(task.executionDurationMs / 1000).toFixed(1)}s`
                        : '—'}
                    </td>
                    <td className="py-3 px-5 text-zinc-500 text-right tabular-nums">
                      {formatTimestamp(task.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
