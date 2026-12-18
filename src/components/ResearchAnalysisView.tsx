import React, { useState } from 'react';
import { ArrowRight, FileSearch } from 'lucide-react';
import type { DashboardPage, NexusTask, VerificationStatus } from '../shared/types';
import { VerificationStatusText, formatTimestamp } from './StatusText';

interface ResearchAnalysisViewProps {
  tasks: NexusTask[];
  activeTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onNavigate: (page: DashboardPage) => void;
}

export const ResearchAnalysisView: React.FC<ResearchAnalysisViewProps> = ({
  tasks,
  activeTaskId,
  onSelectTask,
  onNavigate,
}) => {
  const [claimFilter, setClaimFilter] = useState<'all' | VerificationStatus>(
    'all',
  );

  const inspectedTasks = tasks.filter(
    (t) => t.researchOutput || t.analysisOutput,
  );
  const selectedTask =
    inspectedTasks.find((t) => t.id === activeTaskId) ??
    inspectedTasks[0] ??
    null;

  if (!selectedTask) {
    return (
      <div className="nexus-surface rounded-xl p-10 text-center space-y-3">
        <FileSearch className="h-6 w-6 text-red-500 mx-auto" />
        <h2 className="font-display text-base font-semibold text-white">
          No Research or Analysis Reports Yet
        </h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto">
          Run an orchestration in the AI Workspace to inspect verified vs.
          unverified claims, comparative matrices, and strategic limitations.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('workspace')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
        >
          <span>Go to AI Workspace</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const findings = selectedTask.researchOutput?.findings ?? [];
  const filteredFindings =
    claimFilter === 'all'
      ? findings
      : findings.filter((f) => f.verificationStatus === claimFilter);

  const verifiedCount = findings.filter(
    (f) => f.verificationStatus === 'verified',
  ).length;
  const unverifiedCount = findings.filter(
    (f) => f.verificationStatus !== 'verified',
  ).length;

  return (
    <div className="space-y-6">
      {/* Task Selector Header */}
      <div className="nexus-surface rounded-xl p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-xs text-zinc-400">
            {selectedTask.providerAttribution} · {selectedTask.modelUsed} ·{' '}
            {formatTimestamp(selectedTask.createdAt)}
          </p>
          <h2 className="font-display text-lg font-semibold text-white truncate">
            {selectedTask.title}
          </h2>
        </div>

        <div className="shrink-0">
          <label htmlFor="research-task-select" className="sr-only">
            Select Task Report
          </label>
          <select
            id="research-task-select"
            value={selectedTask.id}
            onChange={(e) => onSelectTask(e.target.value)}
            className="rounded-lg bg-[#09090B] border border-zinc-700 px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-red-500 max-w-xs"
          >
            {inspectedTasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.id})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Research Findings with Verification Discipline */}
      {selectedTask.researchOutput && (
        <section className="nexus-surface rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                01. Research Agent Findings
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                {verifiedCount} verified fact(s) · {unverifiedCount} unverified
                or requiring external verification
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#09090B] border border-zinc-800 rounded-lg self-start">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'verified', label: 'Verified' },
                  { id: 'requires_verification', label: 'Needs Check' },
                  { id: 'unverified', label: 'Unverified' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setClaimFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    claimFilter === tab.id
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <p className="text-sm text-zinc-300 leading-relaxed">
            {selectedTask.researchOutput.overview}
          </p>

          {selectedTask.researchOutput.liveWebUnavailableNotice && (
            <p className="text-xs text-amber-300 bg-amber-950/25 border border-amber-500/30 rounded-lg p-3">
              {selectedTask.researchOutput.liveWebUnavailableNotice}
            </p>
          )}

          {selectedTask.researchOutput.subtasks &&
            selectedTask.researchOutput.subtasks.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-zinc-300">
                  Parallel Research Subtasks (
                  {selectedTask.researchOutput.subtasks.length})
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {selectedTask.researchOutput.subtasks.map((st) => (
                    <div
                      key={st.id}
                      className="rounded-lg bg-[#09090B] border border-zinc-800 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={
                            st.status === 'completed'
                              ? 'text-emerald-400 font-medium'
                              : 'text-red-400 font-medium'
                          }
                        >
                          {st.status}
                        </span>
                        <span className="font-mono text-zinc-500 tabular-nums">
                          {st.findingsCount} findings · {st.durationMs} ms
                        </span>
                      </div>
                      <p className="text-zinc-200">{st.question}</p>
                      {st.error && <p className="text-red-400">{st.error}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}

          <div className="divide-y divide-zinc-800/80 border-t border-zinc-800/80">
            {filteredFindings.length === 0 ? (
              <p className="py-6 text-xs text-zinc-500">
                No findings match the selected verification filter.
              </p>
            ) : (
              filteredFindings.map((item) => (
                <div key={item.id} className="py-4 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <p className="text-sm font-medium text-zinc-100">
                      {item.claim}
                    </p>
                    <VerificationStatusText status={item.verificationStatus} />
                  </div>
                  <div className="text-xs text-zinc-400 space-y-1">
                    <p>
                      <span className="text-zinc-500">Source Context:</span>{' '}
                      {item.sourceContext}
                      {item.retrievedAt && (
                        <span className="text-zinc-500 ml-2 font-mono">
                          (Recorded: {formatTimestamp(item.retrievedAt)})
                        </span>
                      )}
                    </p>
                    <p>
                      <span className="text-zinc-500">Verification Note:</span>{' '}
                      {item.notes}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>

          {selectedTask.researchOutput.conflictingEvidence &&
            selectedTask.researchOutput.conflictingEvidence.length > 0 && (
              <div className="pt-4 border-t border-zinc-800 space-y-2">
                <h4 className="text-xs font-semibold text-amber-400">
                  Conflicting Evidence Identified
                </h4>
                <ul className="space-y-1.5 text-xs text-zinc-400 list-disc pl-4">
                  {selectedTask.researchOutput.conflictingEvidence.map(
                    (conflict, i) => (
                      <li key={i}>{conflict}</li>
                    ),
                  )}
                </ul>
              </div>
            )}

          {selectedTask.researchOutput.knowledgeGaps.length > 0 && (
            <div className="pt-4 border-t border-zinc-800 space-y-2">
              <h4 className="text-xs font-semibold text-zinc-300">
                Explicit Knowledge Gaps
              </h4>
              <ul className="space-y-1.5 text-xs text-zinc-400 list-disc pl-4">
                {selectedTask.researchOutput.knowledgeGaps.map((gap, i) => (
                  <li key={i}>{gap}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Analysis Agent Comparative Matrix, Patterns, Risks & Calculations */}
      {selectedTask.analysisOutput && (
        <section className="nexus-surface rounded-xl p-6 space-y-6">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              02. Analysis Agent Synthesis
            </h3>
            <p className="text-sm text-zinc-300 mt-2 leading-relaxed">
              {selectedTask.analysisOutput.executiveSummary}
            </p>
          </div>

          {selectedTask.analysisOutput.comparisons.length > 0 && (
            <div className="overflow-x-auto border border-zinc-800 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#09090B] border-b border-zinc-800 text-zinc-400">
                    <th className="py-3 px-4 font-medium">Dimension</th>
                    <th className="py-3 px-4 font-medium">Observation</th>
                    <th className="py-3 px-4 font-medium">Implication</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {selectedTask.analysisOutput.comparisons.map((row, idx) => (
                    <tr key={idx} className="hover:bg-zinc-900/30">
                      <td className="py-3 px-4 font-medium text-zinc-200 align-top whitespace-nowrap">
                        {row.dimension}
                      </td>
                      <td className="py-3 px-4 text-zinc-300 align-top">
                        {row.observation}
                      </td>
                      <td className="py-3 px-4 text-zinc-400 align-top">
                        {row.implication}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-zinc-200">
                Recurring Patterns
              </h4>
              <ul className="space-y-1.5 text-xs text-zinc-400 list-disc pl-4">
                {selectedTask.analysisOutput.patterns.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-zinc-200">
                Opportunities &amp; Trends
              </h4>
              <ul className="space-y-1.5 text-xs text-zinc-400 list-disc pl-4">
                {selectedTask.analysisOutput.opportunities.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
                {(selectedTask.analysisOutput.trends ?? []).map((item, i) => (
                  <li key={`trend-${i}`} className="text-zinc-300">
                    Trend: {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-zinc-200">
                Limitations &amp; Constraints
              </h4>
              <ul className="space-y-1.5 text-xs text-zinc-400 list-disc pl-4">
                {selectedTask.analysisOutput.limitations.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          {selectedTask.analysisOutput.risks &&
            selectedTask.analysisOutput.risks.length > 0 && (
              <div className="pt-4 border-t border-zinc-800 space-y-2">
                <h4 className="text-xs font-semibold text-zinc-200">
                  Identified Risks &amp; Mitigations
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {selectedTask.analysisOutput.risks.map((r, i) => (
                    <div
                      key={i}
                      className="rounded-lg bg-[#09090B] border border-zinc-800 p-3 space-y-1"
                    >
                      <span className="font-mono uppercase text-amber-400">
                        [{r.severity}]
                      </span>
                      <p className="text-zinc-200 font-medium">{r.risk}</p>
                      <p className="text-zinc-400">Mitigation: {r.mitigation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {selectedTask.analysisOutput.calculations &&
            selectedTask.analysisOutput.calculations.length > 0 && (
              <div className="pt-4 border-t border-zinc-800 space-y-2">
                <h4 className="text-xs font-semibold text-zinc-200">
                  Logical &amp; Quantitative Checks
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {selectedTask.analysisOutput.calculations.map((calc, i) => (
                    <div
                      key={i}
                      className="rounded-lg bg-[#09090B] border border-zinc-800 p-3 space-y-1 font-mono"
                    >
                      <p className="text-zinc-200">{calc.label}</p>
                      <p className="text-zinc-300">{calc.output}</p>
                      <p className="text-zinc-500">
                        {calc.inputs} · {calc.method}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {selectedTask.analysisOutput.consistencyNotes &&
            selectedTask.analysisOutput.consistencyNotes.length > 0 && (
              <div className="pt-4 border-t border-zinc-800 space-y-2">
                <h4 className="text-xs font-semibold text-zinc-200">
                  Internal Consistency Notes
                </h4>
                <ul className="space-y-1 text-xs text-zinc-400 list-disc pl-4">
                  {selectedTask.analysisOutput.consistencyNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
        </section>
      )}
    </div>
  );
};
