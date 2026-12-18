import React, { useState } from 'react';
import { Activity, ArrowRight, Download } from 'lucide-react';
import type { DashboardPage, NexusTask, TaskStatus } from '../shared/types';
import { exportTaskAsJson, exportTaskAsMarkdown } from '../utils/exportReport';
import {
  TaskStatusText,
  formatQualitative,
  formatSourceQuality,
  formatTimestamp,
} from './StatusText';

interface EvaluationHistoryViewProps {
  tasks: NexusTask[];
  activeTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onNavigate: (page: DashboardPage) => void;
}

export const EvaluationHistoryView: React.FC<EvaluationHistoryViewProps> = ({
  tasks,
  activeTaskId,
  onSelectTask,
  onNavigate,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');

  const filteredTasks =
    statusFilter === 'all'
      ? tasks
      : tasks.filter((t) => t.status === statusFilter);

  const selectedTask =
    tasks.find((t) => t.id === activeTaskId) ??
    filteredTasks[0] ??
    tasks[0] ??
    null;

  if (tasks.length === 0) {
    return (
      <div className="nexus-surface rounded-xl p-10 text-center space-y-3">
        <Activity className="h-6 w-6 text-red-500 mx-auto" />
        <h2 className="font-display text-base font-semibold text-white">
          No Activity or Evaluation History Yet
        </h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto">
          Run an orchestration in the AI Workspace to generate stage timings,
          Blackboard handoffs, and Evaluation Agent quality audits.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('workspace')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
        >
          <span>Open AI Workspace</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Execution History Table with Status Filter */}
      <section className="xl:col-span-5 nexus-surface rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-white">
            Execution History ({filteredTasks.length})
          </h2>
          <div className="flex items-center gap-1">
            {(['all', 'running', 'completed', 'failed', 'cancelled'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2 py-0.5 text-xs rounded capitalize transition-colors ${
                    statusFilter === st
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {st}
                </button>
              ),
            )}
          </div>
        </div>
        <div className="divide-y divide-zinc-800/80 max-h-[680px] overflow-y-auto">
          {filteredTasks.length === 0 ? (
            <p className="p-6 text-xs text-zinc-500">
              No runs match the selected status filter.
            </p>
          ) : (
            filteredTasks.map((task) => {
              const isSelected = selectedTask?.id === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className={`w-full px-5 py-4 text-left flex items-center justify-between gap-4 transition-colors ${
                    isSelected ? 'bg-zinc-900' : 'hover:bg-zinc-900/40'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-zinc-100 truncate">
                      {task.title}
                    </p>
                    <p className="text-xs text-zinc-500 font-mono tabular-nums">
                      {task.id} · {formatTimestamp(task.createdAt)}
                      {task.executionDurationMs !== undefined
                        ? ` · ${(task.executionDurationMs / 1000).toFixed(1)}s`
                        : ''}
                      {task.retryCount ? ` · ${task.retryCount} retry` : ''}
                    </p>
                  </div>
                  <TaskStatusText status={task.status} />
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right: Selected Task Evaluation, Handoffs & Trace */}
      <section className="xl:col-span-7 space-y-6">
        {selectedTask && (
          <>
            <div className="nexus-surface rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-zinc-500 font-mono tabular-nums">
                    {selectedTask.id} · Blackboard{' '}
                    {selectedTask.blackboard
                      ? `v${selectedTask.blackboard.version}`
                      : '—'}{' '}
                    · Retries: {selectedTask.retryCount ?? 0} · Duration:{' '}
                    {selectedTask.executionDurationMs !== undefined
                      ? `${selectedTask.executionDurationMs} ms`
                      : '—'}
                  </p>
                  <h3 className="font-display text-base font-semibold text-white mt-0.5">
                    Evaluation Agent Assessment
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <TaskStatusText status={selectedTask.status} />
                  <button
                    type="button"
                    onClick={() => exportTaskAsJson(selectedTask)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-md"
                  >
                    <Download className="h-3 w-3" />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportTaskAsMarkdown(selectedTask)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-md"
                  >
                    <Download className="h-3 w-3" />
                    <span>MD</span>
                  </button>
                </div>
              </div>

              {selectedTask.evaluationOutput ? (
                <div className="space-y-5">
                  <div className="grid grid-cols-3 gap-4 border-y border-zinc-800 py-3.5">
                    <div>
                      <p className="text-xs text-zinc-500">Completeness</p>
                      <p className="text-sm font-semibold text-white mt-0.5">
                        {formatQualitative(
                          selectedTask.evaluationOutput.completeness,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500">Consistency</p>
                      <p className="text-sm font-semibold text-white mt-0.5">
                        {formatQualitative(
                          selectedTask.evaluationOutput.consistency,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500">Source Quality</p>
                      <p className="text-sm font-semibold text-white mt-0.5">
                        {formatSourceQuality(
                          selectedTask.evaluationOutput.sourceQuality,
                        )}
                      </p>
                    </div>
                  </div>

                  <p className="text-sm text-zinc-300 leading-relaxed">
                    {selectedTask.evaluationOutput.assessmentSummary}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-semibold text-zinc-200">
                        Verified Strengths
                      </h4>
                      <ul className="space-y-1 text-xs text-zinc-400 list-disc pl-4">
                        {selectedTask.evaluationOutput.strengths.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-semibold text-zinc-200">
                        Audit Limitations
                      </h4>
                      <ul className="space-y-1 text-xs text-zinc-400 list-disc pl-4">
                        {selectedTask.evaluationOutput.limitations.map(
                          (l, i) => (
                            <li key={i}>{l}</li>
                          ),
                        )}
                      </ul>
                    </div>
                  </div>

                  {((selectedTask.evaluationOutput.unsupportedClaims?.length ?? 0) > 0 ||
                    (selectedTask.evaluationOutput.contradictions?.length ?? 0) > 0 ||
                    (selectedTask.evaluationOutput.missingInformation?.length ?? 0) > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-zinc-800/80 text-xs">
                      <div className="space-y-1">
                        <h4 className="font-semibold text-amber-400">
                          Unsupported Claims
                        </h4>
                        <ul className="space-y-1 text-zinc-400 list-disc pl-4">
                          {(selectedTask.evaluationOutput.unsupportedClaims ?? []).length > 0 ? (
                            selectedTask.evaluationOutput.unsupportedClaims!.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))
                          ) : (
                            <li className="text-zinc-500">None detected</li>
                          )}
                        </ul>
                      </div>
                      <div className="space-y-1">
                        <h4 className="font-semibold text-red-400">
                          Contradictions
                        </h4>
                        <ul className="space-y-1 text-zinc-400 list-disc pl-4">
                          {(selectedTask.evaluationOutput.contradictions ?? []).length > 0 ? (
                            selectedTask.evaluationOutput.contradictions!.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))
                          ) : (
                            <li className="text-zinc-500">None detected</li>
                          )}
                        </ul>
                      </div>
                      <div className="space-y-1">
                        <h4 className="font-semibold text-zinc-200">
                          Missing Information
                        </h4>
                        <ul className="space-y-1 text-zinc-400 list-disc pl-4">
                          {(selectedTask.evaluationOutput.missingInformation ?? []).length > 0 ? (
                            selectedTask.evaluationOutput.missingInformation!.map((m, i) => (
                              <li key={i}>{m}</li>
                            ))
                          ) : (
                            <li className="text-zinc-500">None flagged</li>
                          )}
                        </ul>
                      </div>
                    </div>
                  )}

                  <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 text-xs text-zinc-300">
                    <span className="font-semibold text-zinc-100">
                      Recommendation:{' '}
                    </span>
                    {selectedTask.evaluationOutput.recommendation}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-zinc-500">
                  {selectedTask.status === 'running'
                    ? 'Evaluation stage is awaiting completion of upstream agents.'
                    : selectedTask.errorMessage ||
                      'Evaluation stage was not executed for this task.'}
                </p>
              )}
            </div>

            <div className="nexus-surface rounded-xl p-6 space-y-4">
              <h3 className="font-display text-sm font-semibold text-white">
                Stage Timeline
              </h3>
              <div className="divide-y divide-zinc-800/80">
                {selectedTask.stages.map((stage) => (
                  <div
                    key={stage.id}
                    className="py-3 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-medium text-zinc-200">
                        {stage.agentName} — {stage.name}
                      </p>
                      <p className="text-zinc-500 font-mono tabular-nums">
                        Started: {formatTimestamp(stage.startedAt)} · Completed:{' '}
                        {formatTimestamp(stage.completedAt)}
                        {stage.durationMs !== undefined
                          ? ` · ${stage.durationMs} ms`
                          : ''}
                      </p>
                    </div>
                    <TaskStatusText status={stage.status} />
                  </div>
                ))}
              </div>
            </div>

            {selectedTask.handoffs && selectedTask.handoffs.length > 0 && (
              <div className="nexus-surface rounded-xl p-6 space-y-3">
                <h3 className="font-display text-sm font-semibold text-white">
                  Agent Handoff Chain ({selectedTask.handoffs.length})
                </h3>
                <div className="divide-y divide-zinc-800/80 text-xs">
                  {selectedTask.handoffs.map((h) => (
                    <div key={h.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                      <div>
                        <p className="text-zinc-200 font-medium">
                          {h.fromAgentName} -&gt; {h.toAgentName}
                        </p>
                        <p className="text-zinc-400">{h.reason}</p>
                      </div>
                      <span className="font-mono text-zinc-500 tabular-nums">
                        v{h.blackboardVersion} · {formatTimestamp(h.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedTask.executionTrace && selectedTask.executionTrace.length > 0 && (
              <div className="nexus-surface rounded-xl p-6 space-y-3">
                <h3 className="font-display text-sm font-semibold text-white">
                  Execution Trace ({selectedTask.executionTrace.length})
                </h3>
                <div className="rounded-lg bg-[#09090B] border border-zinc-800 max-h-56 overflow-y-auto p-3 space-y-1 font-mono text-xs">
                  {selectedTask.executionTrace.map((ev) => (
                    <div key={ev.id} className="text-zinc-400">
                      <span className="text-zinc-600">
                        [{formatTimestamp(ev.timestamp)}]
                      </span>{' '}
                      <span className="text-zinc-300">{ev.type}</span>:{' '}
                      {ev.message}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
