import crypto from 'node:crypto';
import type { VerifiedUserContext } from '../config/firebaseConfig.ts';
import {
  createUserRepositories,
  type RepositoryBundle,
} from '../storage/repositories.ts';
import { geminiService, TaskCancelledError } from './geminiService.ts';
import { getIrysService } from './irysService.ts';
import { selectRelevantMemories } from './memoryRelevance.ts';
import { taskEventBus } from './taskEventBus.ts';
import { errorLogService } from './errorLogService.ts';
import type {
  BlackboardEntry,
  BlackboardEntryKind,
  ExecutionTraceEvent,
  FinalSynthesis,
  NexusTask,
  ResearchOutput,
  ResearchSubtaskResult,
  TaskStage,
} from '../../src/shared/types.ts';

const MAX_EXECUTION_MS = 110_000;

export class DuplicateTaskError extends Error {
  statusCode = 409;
  existingTaskId: string;

  constructor(message: string, existingTaskId: string) {
    super(message);
    this.name = 'DuplicateTaskError';
    this.existingTaskId = existingTaskId;
  }
}

function deriveTaskTitle(prompt: string): string {
  const cleaned = prompt.trim().replace(/\s+/g, ' ');
  if (cleaned.length <= 68) {
    return cleaned;
  }
  return `${cleaned.slice(0, 65)}...`;
}

export interface CreateTaskInput {
  prompt: string;
  title?: string;
  assignedAgentIds?: string[];
  attachedMemoryIds?: string[];
  memoryContextLimit?: number;
  maxRetries?: number;
  retriedFromTaskId?: string;
  autoSaveInsight?: boolean;
  anchorToIrys?: boolean;
}

class OrchestratorService {
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly taskWriteQueues = new Map<string, Promise<unknown>>();

  private ownerKeyFor(user: VerifiedUserContext | null): string {
    return user?.uid ?? '__dev_preview__';
  }

  private emitEvent(
    ownerKey: string,
    task: NexusTask,
    eventType: ExecutionTraceEvent['type'],
    message: string,
    agentId?: string,
    agentName?: string,
  ): void {
    const traceEntry: ExecutionTraceEvent = {
      id: `evt_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      type: eventType,
      ...(agentId ? { agentId } : {}),
      ...(agentName ? { agentName } : {}),
      message: message.slice(0, 300),
    };

    const trace = task.executionTrace ?? [];
    trace.push(traceEntry);
    if (trace.length > 90) {
      trace.splice(0, trace.length - 90);
    }
    task.executionTrace = trace;

    taskEventBus.emit({
      ownerKey,
      taskId: task.id,
      eventType,
      timestamp: traceEntry.timestamp,
      message: traceEntry.message,
      taskSnapshot: structuredClone(task),
    });
  }

  private appendBlackboard(
    task: NexusTask,
    entry: {
      ownerAgentId: string;
      ownerAgentName: string;
      kind: BlackboardEntryKind;
      title: string;
      summary: string;
      activeStage: string;
    },
  ): BlackboardEntry {
    const now = new Date().toISOString();
    const bb = task.blackboard ?? {
      taskId: task.id,
      version: 0,
      updatedAt: now,
      activeStage: entry.activeStage,
      entries: [],
    };
    const nextVersion = bb.version + 1;
    const record: BlackboardEntry = {
      id: `bb_${crypto.randomUUID().slice(0, 8)}`,
      taskId: task.id,
      ownerAgentId: entry.ownerAgentId,
      ownerAgentName: entry.ownerAgentName,
      kind: entry.kind,
      title: entry.title.slice(0, 140),
      summary: entry.summary.slice(0, 800),
      timestamp: now,
      version: nextVersion,
    };
    bb.version = nextVersion;
    bb.updatedAt = now;
    bb.activeStage = entry.activeStage;
    bb.entries.push(record);
    if (bb.entries.length > 40) {
      bb.entries.splice(0, bb.entries.length - 40);
    }
    task.blackboard = bb;
    return record;
  }

  private recordHandoff(
    task: NexusTask,
    fromAgentId: string,
    fromAgentName: string,
    toAgentId: string,
    toAgentName: string,
    reason: string,
  ): void {
    const handoffs = task.handoffs ?? [];
    handoffs.push({
      id: `ho_${crypto.randomUUID().slice(0, 8)}`,
      fromAgentId,
      fromAgentName,
      toAgentId,
      toAgentName,
      reason: reason.slice(0, 300),
      timestamp: new Date().toISOString(),
      blackboardVersion: task.blackboard?.version ?? 0,
    });
    if (handoffs.length > 30) {
      handoffs.splice(0, handoffs.length - 30);
    }
    task.handoffs = handoffs;
  }

  private async persistTaskLocked(
    repos: RepositoryBundle,
    task: NexusTask,
    expectedVersion?: number,
  ): Promise<NexusTask> {
    const prev = this.taskWriteQueues.get(task.id) ?? Promise.resolve();
    const next = prev.then(
      () => repos.tasks.save(task, expectedVersion),
      () => repos.tasks.save(task, expectedVersion),
    );
    this.taskWriteQueues.set(task.id, next);
    try {
      return await next;
    } finally {
      if (this.taskWriteQueues.get(task.id) === next) {
        this.taskWriteQueues.delete(task.id);
      }
    }
  }

  async listTasks(repos: RepositoryBundle): Promise<NexusTask[]> {
    return repos.tasks.list();
  }

  getActiveOrchestrationCount(): number {
    return this.activeControllers.size;
  }

  cancelAllActive(): number {
    let count = 0;
    for (const controller of this.activeControllers.values()) {
      controller.abort(new TaskCancelledError('Server shutting down cleanly.'));
      count += 1;
    }
    return count;
  }

  async recoverInterruptedTasks(repos: RepositoryBundle): Promise<number> {
    const tasks = await repos.tasks.list();
    let recovered = 0;
    const now = new Date().toISOString();

    for (const task of tasks) {
      if (
        (task.status === 'running' || task.status === 'queued') &&
        !this.activeControllers.has(task.id)
      ) {
        task.status = 'failed';
        task.errorMessage =
          'Execution interrupted by server restart or container scale-to-zero. Use Retry to re-run cleanly.';
        for (const stage of task.stages) {
          if (stage.status === 'running' || stage.status === 'pending') {
            stage.status = 'failed';
            stage.completedAt = now;
            stage.error = 'Interrupted by server restart.';
          }
        }
        this.appendBlackboard(task, {
          ownerAgentId: 'agent_orchestrator',
          ownerAgentName: 'NEXUS Orchestrator',
          kind: 'error_retry',
          title: 'Interrupted Run Recovered',
          summary: task.errorMessage,
          activeStage: 'failed',
        });
        await this.persistTaskLocked(repos, task);
        recovered += 1;
      }
    }

    if (recovered > 0) {
      errorLogService.recoveredInterruptedTasks += recovered;
      errorLogService.record(
        'runtime',
        `Recovered ${recovered} interrupted orchestration task(s) from prior runtime.`,
      );
    }
    return recovered;
  }

  async getTask(repos: RepositoryBundle, id: string): Promise<NexusTask | null> {
    return repos.tasks.getById(id);
  }

  async listAgents(repos: RepositoryBundle) {
    return repos.agents.list();
  }

  private async updateAgentTelemetry(
    repos: RepositoryBundle,
    agentId: string,
    update: {
      status: 'ready' | 'active' | 'error';
      currentTaskId: string;
      currentStep: string;
      incrementCompleted?: boolean;
      incrementFailures?: boolean;
      incrementRetries?: boolean;
      durationMs?: number;
    },
  ): Promise<void> {
    const agent = await repos.agents.getById(agentId);
    if (!agent) return;
    agent.status = update.status;
    agent.currentTaskId = update.currentTaskId;
    agent.currentStep = update.currentStep;
    if (update.incrementCompleted) {
      agent.tasksCompleted += 1;
      agent.lastExecutedAt = new Date().toISOString();
    }
    if (update.incrementFailures) {
      agent.failureCount = (agent.failureCount ?? 0) + 1;
    }
    if (update.incrementRetries) {
      agent.retryCount = (agent.retryCount ?? 0) + 1;
    }
    if (update.durationMs !== undefined) {
      agent.lastDurationMs = update.durationMs;
    }
    await repos.agents.update(agent);
  }

  async startTask(
    input: CreateTaskInput,
    user: VerifiedUserContext | null,
    options?: { allowDevEphemeral?: boolean },
  ): Promise<NexusTask> {
    const repos = createUserRepositories(user, options);
    const ownerKey = this.ownerKeyFor(user);
    await repos.agents.list();

    // Prevent duplicate concurrent execution of identical active prompt
    const existingTasks = await repos.tasks.list();
    const normPrompt = input.prompt.trim().toLowerCase();
    const activeDuplicate = existingTasks.find(
      (t) =>
        (t.status === 'queued' || t.status === 'running') &&
        t.prompt.trim().toLowerCase() === normPrompt,
    );
    if (activeDuplicate) {
      throw new DuplicateTaskError(
        `An identical orchestration task (${activeDuplicate.id}) is already running.`,
        activeDuplicate.id,
      );
    }

    const now = new Date().toISOString();
    const taskId = `task_${crypto.randomUUID().slice(0, 8)}`;

    const includeResearch =
      !input.assignedAgentIds ||
      input.assignedAgentIds.includes('agent_research');
    const includeAnalysis =
      !input.assignedAgentIds ||
      input.assignedAgentIds.includes('agent_analysis');
    const includeEvaluation =
      !input.assignedAgentIds ||
      input.assignedAgentIds.includes('agent_evaluation');

    const allMemories = await repos.memories.list();
    const contextLimit = input.memoryContextLimit ?? 4;
    const { selectedMemories, usedMemories } = selectRelevantMemories({
      prompt: input.prompt,
      allMemories,
      pinnedMemoryIds: input.attachedMemoryIds ?? [],
      contextLimit,
    });

    const stages: TaskStage[] = [
      {
        id: 'stage_orchestrate',
        name: 'Dynamic Planning & Blackboard Init',
        agentId: 'agent_orchestrator',
        agentName: 'NEXUS Orchestrator',
        status: 'running',
        startedAt: now,
      },
      {
        id: 'stage_research',
        name: 'Parallel Subtask Research & Claim Tagging',
        agentId: 'agent_research',
        agentName: 'Research Agent',
        status: includeResearch ? 'pending' : 'skipped',
      },
      {
        id: 'stage_analysis',
        name: 'Blackboard Pattern, Risk & Trade-Off Analysis',
        agentId: 'agent_analysis',
        agentName: 'Analysis Agent',
        status: includeAnalysis ? 'pending' : 'skipped',
      },
      {
        id: 'stage_evaluation',
        name: 'Quality Audit & Feedback Verification',
        agentId: 'agent_evaluation',
        agentName: 'Evaluation Agent',
        status: includeEvaluation ? 'pending' : 'skipped',
      },
    ];

    const maxRetries = Math.max(0, Math.min(2, input.maxRetries ?? 1));
    const task: NexusTask = {
      id: taskId,
      ownerId: user?.uid,
      title: input.title?.trim() || deriveTaskTitle(input.prompt),
      prompt: input.prompt.trim(),
      status: 'running',
      createdAt: now,
      updatedAt: now,
      retryCount: 0,
      maxRetries,
      ...(input.retriedFromTaskId
        ? { retriedFromTaskId: input.retriedFromTaskId }
        : {}),
      assignedAgentIds: [
        'agent_orchestrator',
        ...(includeResearch ? ['agent_research'] : []),
        ...(includeAnalysis ? ['agent_analysis'] : []),
        ...(includeEvaluation ? ['agent_evaluation'] : []),
      ],
      attachedMemoryIds: input.attachedMemoryIds ?? [],
      usedMemories,
      stages,
      handoffs: [],
      executionTrace: [],
      providerAttribution: 'Google Gemini (Server-Side @google/genai)',
      modelUsed: geminiService.getStatus().defaultModel,
    };

    this.appendBlackboard(task, {
      ownerAgentId: 'agent_orchestrator',
      ownerAgentName: 'NEXUS Orchestrator',
      kind: 'task_context',
      title: 'Initialized Task Blackboard',
      summary: `Scoped ${selectedMemories.length} relevant memory record(s); max evaluation retries=${maxRetries}.`,
      activeStage: 'stage_orchestrate',
    });
    this.emitEvent(
      ownerKey,
      task,
      'task_created',
      `Created orchestration "${task.title}" with Blackboard v1.`,
      'agent_orchestrator',
      'NEXUS Orchestrator',
    );

    const saved = await this.persistTaskLocked(repos, task);

    const controller = new AbortController();
    this.activeControllers.set(saved.id, controller);
    const timeoutId = setTimeout(() => {
      controller.abort(new Error('Task exceeded maximum orchestration timeout.'));
    }, MAX_EXECUTION_MS);

    void this.executePipeline(
      saved.id,
      ownerKey,
      repos,
      selectedMemories,
      controller.signal,
      {
        includeResearch,
        includeAnalysis,
        includeEvaluation,
        autoSaveInsight: Boolean(input.autoSaveInsight),
        anchorToIrys: Boolean(input.anchorToIrys),
      },
    ).finally(() => {
      clearTimeout(timeoutId);
      this.activeControllers.delete(saved.id);
    });

    return saved;
  }

  async cancelTask(
    repos: RepositoryBundle,
    user: VerifiedUserContext | null,
    taskId: string,
  ): Promise<NexusTask | null> {
    const existing = await repos.tasks.getById(taskId);
    if (!existing) return null;

    if (existing.status !== 'running' && existing.status !== 'queued') {
      return existing;
    }

    const controller = this.activeControllers.get(taskId);
    controller?.abort(new TaskCancelledError());

    const now = new Date().toISOString();
    existing.status = 'cancelled';
    existing.cancelledAt = now;
    existing.executionDurationMs = Math.max(
      0,
      Date.now() - new Date(existing.createdAt).getTime(),
    );
    existing.errorMessage = 'Task cancelled by user before completion.';
    for (const stage of existing.stages) {
      if (stage.status === 'running' || stage.status === 'pending') {
        stage.status = 'cancelled';
        stage.completedAt = now;
      }
    }
    this.appendBlackboard(existing, {
      ownerAgentId: 'agent_orchestrator',
      ownerAgentName: 'NEXUS Orchestrator',
      kind: 'error_retry',
      title: 'Execution Cancelled',
      summary: 'User requested task cancellation; backend halted remaining stages.',
      activeStage: 'cancelled',
    });
    this.emitEvent(
      this.ownerKeyFor(user),
      existing,
      'task_cancelled',
      `Task "${existing.title}" cancelled and persisted cleanly.`,
      'agent_orchestrator',
      'NEXUS Orchestrator',
    );

    const saved = await this.persistTaskLocked(repos, existing);
    for (const agentId of existing.assignedAgentIds) {
      await this.updateAgentTelemetry(repos, agentId, {
        status: 'ready',
        currentTaskId: '',
        currentStep: '',
      });
    }
    return saved;
  }

  async retryTask(
    repos: RepositoryBundle,
    user: VerifiedUserContext | null,
    taskId: string,
    options?: { allowDevEphemeral?: boolean },
  ): Promise<NexusTask | null> {
    const existing = await repos.tasks.getById(taskId);
    if (!existing) return null;

    return this.startTask(
      {
        title: existing.title,
        prompt: existing.prompt,
        assignedAgentIds: existing.assignedAgentIds,
        attachedMemoryIds: existing.attachedMemoryIds,
        maxRetries: existing.maxRetries ?? 1,
        retriedFromTaskId: existing.id,
        autoSaveInsight: true,
        anchorToIrys: false,
      },
      user,
      options,
    );
  }

  private async executeResearchStage(
    task: NexusTask,
    ownerKey: string,
    repos: RepositoryBundle,
    selectedMemories: Awaited<ReturnType<RepositoryBundle['memories']['list']>>,
    signal: AbortSignal,
    revisionCritique?: string,
  ): Promise<ResearchOutput> {
    const stageStart = Date.now();
    const stage = task.stages[1];
    stage.status = 'running';
    stage.startedAt = new Date().toISOString();
    stage.retryAttempt = task.retryCount ?? 0;

    await this.updateAgentTelemetry(repos, 'agent_research', {
      status: 'active',
      currentTaskId: task.id,
      currentStep: revisionCritique
        ? 'Revising research per evaluation feedback'
        : 'Running parallel research subtasks',
      incrementRetries: Boolean(revisionCritique),
    });

    const subtasks = geminiService.planResearchSubtasks(task.prompt);
    this.emitEvent(
      ownerKey,
      task,
      'agent_started',
      `Research Agent executing ${subtasks.length} subtask(s) in parallel.`,
      'agent_research',
      'Research Agent',
    );
    await this.persistTaskLocked(repos, task);

    // Parallel subtask execution with per-subtask status tracking & failure isolation
    const settled = await Promise.allSettled(
      subtasks.map(async (sub, idx) => {
        const subStart = Date.now();
        const out = await geminiService.runResearchAgent(
          sub.question,
          selectedMemories,
          {
            subtaskLabel: `Parallel Subtask ${idx + 1}/${subtasks.length}`,
            blackboardEntries: task.blackboard?.entries ?? [],
            revisionCritique,
            signal,
          },
        );
        return { sub, out, durationMs: Date.now() - subStart };
      }),
    );

    if (signal.aborted) {
      throw new TaskCancelledError();
    }

    const subtaskSummaries: ResearchSubtaskResult[] = [];
    const mergedFindings: ResearchOutput['findings'] = [];
    const mergedConflicts: string[] = [];
    const mergedGaps: string[] = [];
    const overviews: string[] = [];
    let liveWebUnavailableNotice = '';

    settled.forEach((res, idx) => {
      const sub = subtasks[idx];
      if (res.status === 'fulfilled') {
        const { out, durationMs } = res.value;
        subtaskSummaries.push({
          id: sub.id,
          question: sub.question.slice(0, 140),
          status: 'completed',
          findingsCount: out.findings.length,
          durationMs,
        });
        overviews.push(out.overview);
        for (const f of out.findings) {
          mergedFindings.push({
            ...f,
            id: `${sub.id}_${f.id}`,
          });
        }
        mergedConflicts.push(...(out.conflictingEvidence ?? []));
        mergedGaps.push(...out.knowledgeGaps);
        if (out.liveWebUnavailableNotice) {
          liveWebUnavailableNotice = out.liveWebUnavailableNotice;
        }
      } else {
        if (res.reason instanceof TaskCancelledError) {
          throw res.reason;
        }
        subtaskSummaries.push({
          id: sub.id,
          question: sub.question.slice(0, 140),
          status: 'failed',
          findingsCount: 0,
          durationMs: 0,
          error:
            res.reason instanceof Error
              ? res.reason.message
              : 'Subtask execution failed',
        });
      }
    });

    if (mergedFindings.length === 0) {
      const firstErr = subtaskSummaries.find((s) => s.error)?.error;
      throw new Error(firstErr || 'All parallel research subtasks failed.');
    }

    const researchOutput: ResearchOutput = {
      overview: overviews.join('\n\n'),
      subtasks: subtaskSummaries,
      findings: mergedFindings,
      conflictingEvidence: Array.from(new Set(mergedConflicts)),
      knowledgeGaps: Array.from(new Set(mergedGaps)),
      liveWebUnavailableNotice:
        liveWebUnavailableNotice ||
        'Live internet search is unavailable; findings synthesize persistent memories and Gemini knowledge.',
    };

    task.researchOutput = researchOutput;
    stage.status = 'completed';
    stage.completedAt = new Date().toISOString();
    stage.durationMs = Date.now() - stageStart;
    stage.summary = `${subtaskSummaries.filter((s) => s.status === 'completed').length}/${subtaskSummaries.length} subtask(s) succeeded · ${mergedFindings.length} finding(s) · ${researchOutput.knowledgeGaps.length} gap(s).`;

    const expectedBb = task.blackboard?.version;
    this.appendBlackboard(task, {
      ownerAgentId: 'agent_research',
      ownerAgentName: 'Research Agent',
      kind: 'research_finding',
      title: revisionCritique
        ? 'Updated Research Findings (Post-Evaluation)'
        : 'Parallel Research Synthesis Committed',
      summary: `${mergedFindings.length} tagged claim(s), ${researchOutput.conflictingEvidence?.length ?? 0} conflict(s), ${researchOutput.knowledgeGaps.length} gap(s).`,
      activeStage: 'stage_research',
    });
    this.emitEvent(
      ownerKey,
      task,
      'research_progress',
      stage.summary,
      'agent_research',
      'Research Agent',
    );
    await this.persistTaskLocked(repos, task, expectedBb);
    await this.updateAgentTelemetry(repos, 'agent_research', {
      status: 'ready',
      currentTaskId: '',
      currentStep: '',
      incrementCompleted: true,
      durationMs: stage.durationMs,
    });

    return researchOutput;
  }

  private async executeAnalysisStage(
    task: NexusTask,
    ownerKey: string,
    repos: RepositoryBundle,
    baseResearch: ResearchOutput,
    signal: AbortSignal,
    revisionCritique?: string,
  ) {
    const stageStart = Date.now();
    const stage = task.stages[2];
    stage.status = 'running';
    stage.startedAt = new Date().toISOString();
    stage.retryAttempt = task.retryCount ?? 0;

    await this.updateAgentTelemetry(repos, 'agent_analysis', {
      status: 'active',
      currentTaskId: task.id,
      currentStep: revisionCritique
        ? 'Revising analysis per evaluation feedback'
        : 'Analyzing Blackboard findings & risks',
      incrementRetries: Boolean(revisionCritique),
    });
    this.emitEvent(
      ownerKey,
      task,
      'agent_started',
      'Analysis Agent synthesizing Blackboard patterns, risks, and comparisons.',
      'agent_analysis',
      'Analysis Agent',
    );
    await this.persistTaskLocked(repos, task);

    const analysisOutput = await geminiService.runAnalysisAgent(
      task.prompt,
      baseResearch,
      {
        blackboardEntries: task.blackboard?.entries ?? [],
        revisionCritique,
        signal,
      },
    );

    if (signal.aborted) {
      throw new TaskCancelledError();
    }

    task.analysisOutput = analysisOutput;
    stage.status = 'completed';
    stage.completedAt = new Date().toISOString();
    stage.durationMs = Date.now() - stageStart;
    stage.summary = `${analysisOutput.comparisons.length} comparison(s) · ${analysisOutput.patterns.length} pattern(s) · ${analysisOutput.risks?.length ?? 0} risk(s).`;

    const expectedBb = task.blackboard?.version;
    this.appendBlackboard(task, {
      ownerAgentId: 'agent_analysis',
      ownerAgentName: 'Analysis Agent',
      kind: 'analysis_result',
      title: revisionCritique
        ? 'Revised Analysis Synthesis'
        : 'Analysis Trade-Offs & Risk Matrix',
      summary: analysisOutput.executiveSummary.slice(0, 500),
      activeStage: 'stage_analysis',
    });
    this.emitEvent(
      ownerKey,
      task,
      'analysis_progress',
      stage.summary,
      'agent_analysis',
      'Analysis Agent',
    );
    await this.persistTaskLocked(repos, task, expectedBb);
    await this.updateAgentTelemetry(repos, 'agent_analysis', {
      status: 'ready',
      currentTaskId: '',
      currentStep: '',
      incrementCompleted: true,
      durationMs: stage.durationMs,
    });

    return analysisOutput;
  }

  private buildFinalSynthesis(task: NexusTask): FinalSynthesis {
    const findings = task.researchOutput?.findings ?? [];
    const verifiedInformation = findings
      .filter((f) => f.verificationStatus === 'verified')
      .map((f) => `${f.claim} (${f.sourceContext})`);
    const unverifiedAssumptions = findings
      .filter((f) => f.verificationStatus !== 'verified')
      .map((f) => `${f.claim} — ${f.notes}`);

    const reasonedAnalysis = [
      ...(task.analysisOutput?.executiveSummary
        ? [task.analysisOutput.executiveSummary]
        : []),
      ...(task.analysisOutput?.patterns ?? []).slice(0, 3),
    ];

    const recommendations = [
      ...(task.evaluationOutput?.recommendation
        ? [task.evaluationOutput.recommendation]
        : []),
      ...(task.analysisOutput?.opportunities ?? []).slice(0, 3),
    ];

    const limitations = Array.from(
      new Set([
        ...(task.researchOutput?.knowledgeGaps ?? []),
        ...(task.analysisOutput?.limitations ?? []),
        ...(task.evaluationOutput?.limitations ?? []),
        ...(task.researchOutput?.liveWebUnavailableNotice
          ? [task.researchOutput.liveWebUnavailableNotice]
          : []),
      ]),
    );

    return {
      verifiedInformation:
        verifiedInformation.length > 0
          ? verifiedInformation
          : ['No claims were classified as independently verified without external sources.'],
      reasonedAnalysis,
      unverifiedAssumptions,
      recommendations,
      limitations,
    };
  }

  private async executePipeline(
    taskId: string,
    ownerKey: string,
    repos: RepositoryBundle,
    selectedMemories: Awaited<ReturnType<RepositoryBundle['memories']['list']>>,
    signal: AbortSignal,
    options: {
      includeResearch: boolean;
      includeAnalysis: boolean;
      includeEvaluation: boolean;
      autoSaveInsight: boolean;
      anchorToIrys: boolean;
    },
  ): Promise<void> {
    const taskStart = Date.now();
    const task = await repos.tasks.getById(taskId);
    if (!task) return;

    let activeAgentId = 'agent_orchestrator';

    try {
      // Stage 0: Orchestrator planning on Blackboard
      const stage0Start = Date.now();
      await this.updateAgentTelemetry(repos, 'agent_orchestrator', {
        status: 'active',
        currentTaskId: task.id,
        currentStep: 'Planning subtasks and Blackboard state',
      });

      const plannedSubtasks = geminiService.planResearchSubtasks(task.prompt);
      const stage0 = task.stages[0];
      stage0.status = 'completed';
      stage0.completedAt = new Date().toISOString();
      stage0.durationMs = Date.now() - stage0Start;
      stage0.summary = `Planned ${plannedSubtasks.length} research track(s); injected ${selectedMemories.length} relevant memory record(s).`;

      const expectedBb0 = task.blackboard?.version;
      this.appendBlackboard(task, {
        ownerAgentId: 'agent_orchestrator',
        ownerAgentName: 'NEXUS Orchestrator',
        kind: 'execution_plan',
        title: 'Dynamic DAG Execution Plan',
        summary: `Parallel research branches: ${plannedSubtasks.length}. Dependent stages: Analysis -> Evaluation (maxRetries=${task.maxRetries ?? 1}).`,
        activeStage: 'stage_orchestrate',
      });

      const firstTarget = options.includeResearch
        ? { id: 'agent_research', name: 'Research Agent' }
        : options.includeAnalysis
          ? { id: 'agent_analysis', name: 'Analysis Agent' }
          : { id: 'agent_evaluation', name: 'Evaluation Agent' };

      this.recordHandoff(
        task,
        'agent_orchestrator',
        'NEXUS Orchestrator',
        firstTarget.id,
        firstTarget.name,
        'Task context and execution plan committed to Blackboard.',
      );
      this.emitEvent(
        ownerKey,
        task,
        'agent_handoff',
        `Orchestrator handed off to ${firstTarget.name}.`,
        'agent_orchestrator',
        'NEXUS Orchestrator',
      );
      await this.persistTaskLocked(repos, task, expectedBb0);
      await this.updateAgentTelemetry(repos, 'agent_orchestrator', {
        status: 'ready',
        currentTaskId: '',
        currentStep: '',
        incrementCompleted: true,
        durationMs: stage0.durationMs,
      });

      // Stage 1: Research Agent
      let researchOutput = task.researchOutput;
      if (options.includeResearch) {
        activeAgentId = 'agent_research';
        researchOutput = await this.executeResearchStage(
          task,
          ownerKey,
          repos,
          selectedMemories,
          signal,
        );
      }

      // Stage 2: Analysis Agent
      let analysisOutput = task.analysisOutput;
      if (options.includeAnalysis) {
        if (options.includeResearch) {
          this.recordHandoff(
            task,
            'agent_research',
            'Research Agent',
            'agent_analysis',
            'Analysis Agent',
            'Research findings & conflicts committed to Blackboard for synthesis.',
          );
          this.emitEvent(
            ownerKey,
            task,
            'agent_handoff',
            'Research Agent handed off Blackboard evidence to Analysis Agent.',
            'agent_research',
            'Research Agent',
          );
        }

        activeAgentId = 'agent_analysis';
        const baseResearch: ResearchOutput = researchOutput ?? {
          overview: task.prompt,
          findings: [],
          conflictingEvidence: [],
          knowledgeGaps: ['Research Agent was bypassed for this run.'],
        };
        analysisOutput = await this.executeAnalysisStage(
          task,
          ownerKey,
          repos,
          baseResearch,
          signal,
        );
      }

      // Stage 3: Evaluation Agent + Bounded Feedback Loop
      const stage3 = task.stages[3];
      if (options.includeEvaluation) {
        const evalStart = Date.now();
        activeAgentId = 'agent_evaluation';
        stage3.status = 'running';
        stage3.startedAt = new Date().toISOString();

        const fromAgent = options.includeAnalysis
          ? { id: 'agent_analysis', name: 'Analysis Agent' }
          : options.includeResearch
            ? { id: 'agent_research', name: 'Research Agent' }
            : { id: 'agent_orchestrator', name: 'NEXUS Orchestrator' };

        this.recordHandoff(
          task,
          fromAgent.id,
          fromAgent.name,
          'agent_evaluation',
          'Evaluation Agent',
          'Deliverables ready on Blackboard for completeness & consistency audit.',
        );
        this.emitEvent(
          ownerKey,
          task,
          'agent_started',
          'Evaluation Agent auditing completeness, evidence quality, and contradictions.',
          'agent_evaluation',
          'Evaluation Agent',
        );
        await this.updateAgentTelemetry(repos, 'agent_evaluation', {
          status: 'active',
          currentTaskId: task.id,
          currentStep: 'Auditing Blackboard deliverables',
        });
        await this.persistTaskLocked(repos, task);

        const maxRetries = task.maxRetries ?? 1;
        let evaluationOutput = await geminiService.runEvaluationAgent(
          task.prompt,
          researchOutput ?? {
            overview: task.prompt,
            findings: [],
            knowledgeGaps: ['Research stage was not executed.'],
          },
          analysisOutput ?? {
            executiveSummary: 'Analysis stage was not executed.',
            comparisons: [],
            patterns: [],
            opportunities: [],
            limitations: ['Analysis stage bypassed.'],
          },
          {
            blackboardEntries: task.blackboard?.entries ?? [],
            canRequestRevision: (task.retryCount ?? 0) < maxRetries,
            signal,
          },
        );

        // Execute feedback loop if Evaluation failed quality gate & retries remain
        while (
          evaluationOutput.passed === false &&
          evaluationOutput.revisionTargetAgent &&
          evaluationOutput.revisionTargetAgent !== 'none' &&
          (task.retryCount ?? 0) < maxRetries
        ) {
          if (signal.aborted) throw new TaskCancelledError();

          const target = evaluationOutput.revisionTargetAgent;
          if (
            (target === 'agent_research' && !options.includeResearch) ||
            (target === 'agent_analysis' && !options.includeAnalysis)
          ) {
            break;
          }

          task.retryCount = (task.retryCount ?? 0) + 1;
          const critique = [
            evaluationOutput.assessmentSummary,
            ...(evaluationOutput.unsupportedClaims ?? []).map(
              (c) => `Unsupported claim: ${c}`,
            ),
            ...(evaluationOutput.contradictions ?? []).map(
              (c) => `Contradiction: ${c}`,
            ),
            ...(evaluationOutput.missingInformation ?? []).map(
              (m) => `Missing: ${m}`,
            ),
          ].join(' | ');

          this.appendBlackboard(task, {
            ownerAgentId: 'agent_evaluation',
            ownerAgentName: 'Evaluation Agent',
            kind: 'evaluation_feedback',
            title: `Revision Requested (Retry ${task.retryCount}/${maxRetries})`,
            summary: critique.slice(0, 700),
            activeStage: 'stage_evaluation',
          });

          const targetName =
            target === 'agent_research' ? 'Research Agent' : 'Analysis Agent';
          this.recordHandoff(
            task,
            'agent_evaluation',
            'Evaluation Agent',
            target,
            targetName,
            `Quality gate requested revision: ${evaluationOutput.assessmentSummary.slice(0, 180)}`,
          );
          this.emitEvent(
            ownerKey,
            task,
            'retry_triggered',
            `Evaluation routed task back to ${targetName} (retry ${task.retryCount}/${maxRetries}).`,
            'agent_evaluation',
            'Evaluation Agent',
          );
          await this.updateAgentTelemetry(repos, 'agent_evaluation', {
            status: 'active',
            currentTaskId: task.id,
            currentStep: `Waiting on ${targetName} revision`,
            incrementRetries: true,
          });
          await this.persistTaskLocked(repos, task);

          if (target === 'agent_research') {
            activeAgentId = 'agent_research';
            researchOutput = await this.executeResearchStage(
              task,
              ownerKey,
              repos,
              selectedMemories,
              signal,
              critique,
            );
            if (options.includeAnalysis) {
              activeAgentId = 'agent_analysis';
              analysisOutput = await this.executeAnalysisStage(
                task,
                ownerKey,
                repos,
                researchOutput,
                signal,
                'Re-synthesize following updated Research findings.',
              );
            }
          } else if (target === 'agent_analysis') {
            activeAgentId = 'agent_analysis';
            analysisOutput = await this.executeAnalysisStage(
              task,
              ownerKey,
              repos,
              researchOutput ?? {
                overview: task.prompt,
                findings: [],
                knowledgeGaps: [],
              },
              signal,
              critique,
            );
          }

          activeAgentId = 'agent_evaluation';
          evaluationOutput = await geminiService.runEvaluationAgent(
            task.prompt,
            researchOutput ?? {
              overview: task.prompt,
              findings: [],
              knowledgeGaps: [],
            },
            analysisOutput ?? {
              executiveSummary: 'Analysis stage bypassed.',
              comparisons: [],
              patterns: [],
              opportunities: [],
              limitations: [],
            },
            {
              blackboardEntries: task.blackboard?.entries ?? [],
              canRequestRevision: (task.retryCount ?? 0) < maxRetries,
              signal,
            },
          );
        }

        task.evaluationOutput = evaluationOutput;
        stage3.status = 'completed';
        stage3.completedAt = new Date().toISOString();
        stage3.durationMs = Date.now() - evalStart;
        stage3.retryAttempt = task.retryCount ?? 0;
        stage3.summary = `Completeness: ${evaluationOutput.completeness} · Consistency: ${evaluationOutput.consistency} · Retries: ${task.retryCount ?? 0}.`;

        this.appendBlackboard(task, {
          ownerAgentId: 'agent_evaluation',
          ownerAgentName: 'Evaluation Agent',
          kind: 'evaluation_feedback',
          title: 'Final Evaluation Audit Passed',
          summary: evaluationOutput.assessmentSummary.slice(0, 600),
          activeStage: 'stage_evaluation',
        });
        this.emitEvent(
          ownerKey,
          task,
          'evaluation_progress',
          stage3.summary,
          'agent_evaluation',
          'Evaluation Agent',
        );
        await this.updateAgentTelemetry(repos, 'agent_evaluation', {
          status: 'ready',
          currentTaskId: '',
          currentStep: '',
          incrementCompleted: true,
          durationMs: stage3.durationMs,
        });
      }

      if (signal.aborted) throw new TaskCancelledError();

      task.finalSynthesis = this.buildFinalSynthesis(task);
      this.appendBlackboard(task, {
        ownerAgentId: 'agent_orchestrator',
        ownerAgentName: 'NEXUS Orchestrator',
        kind: 'final_synthesis',
        title: 'Final Structured Synthesis Compiled',
        summary: `${task.finalSynthesis.verifiedInformation.length} verified item(s), ${task.finalSynthesis.unverifiedAssumptions.length} assumption(s), ${task.finalSynthesis.limitations.length} limitation(s).`,
        activeStage: 'completed',
      });

      task.status = 'completed';
      task.executionDurationMs = Date.now() - taskStart;
      this.emitEvent(
        ownerKey,
        task,
        'task_completed',
        `Completed orchestration "${task.title}" in ${(task.executionDurationMs / 1000).toFixed(1)}s.`,
        'agent_orchestrator',
        'NEXUS Orchestrator',
      );
      const completedTask = await this.persistTaskLocked(repos, task);

      if (options.autoSaveInsight) {
        const insightContent =
          completedTask.analysisOutput?.executiveSummary ||
          completedTask.researchOutput?.overview ||
          '';
        if (insightContent.length >= 8) {
          try {
            await repos.memories.create({
              taskId: completedTask.id,
              title: `Synthesis: ${completedTask.title.slice(0, 110)}`,
              content: insightContent.slice(0, 4000),
              category: completedTask.analysisOutput
                ? 'analysis_insight'
                : 'research_finding',
              tags: ['auto-saved', completedTask.modelUsed],
              sourceType: 'gemini_output',
              provenance: `Auto-saved from ${completedTask.id} (${completedTask.modelUsed})`,
            });
          } catch {
            // Ignore duplicate memory error
          }
        }
      }

      if (options.anchorToIrys) {
        const irys = getIrysService();
        if (irys.getStatus().mode === 'live_sdk') {
          try {
            await irys.uploadTaskArtifact(
              completedTask,
              repos.irysLogs,
              repos.tasks,
            );
          } catch {
            // Logged to repos.irysLogs
          }
        }
      }
    } catch (err) {
      if (err instanceof TaskCancelledError || signal.aborted) {
        if (task.status !== 'cancelled') {
          const now = new Date().toISOString();
          task.status = 'cancelled';
          task.cancelledAt = now;
          task.executionDurationMs = Date.now() - taskStart;
          task.errorMessage = 'Task cancelled before completion.';
          for (const stage of task.stages) {
            if (stage.status === 'running' || stage.status === 'pending') {
              stage.status = 'cancelled';
              stage.completedAt = now;
            }
          }
          await this.persistTaskLocked(repos, task);
        }
        await this.updateAgentTelemetry(repos, activeAgentId, {
          status: 'ready',
          currentTaskId: '',
          currentStep: '',
        });
        return;
      }

      const errorMessage =
        err instanceof Error ? err.message : 'Unexpected orchestration error.';
      errorLogService.record('orchestrator', `Task ${task.id}: ${errorMessage}`);
      task.status = 'failed';
      task.executionDurationMs = Date.now() - taskStart;
      task.errorMessage = errorMessage.slice(0, 1000);

      for (const stage of task.stages) {
        if (stage.status === 'running') {
          stage.status = 'failed';
          stage.completedAt = new Date().toISOString();
          stage.error = errorMessage.slice(0, 400);
        }
      }

      this.appendBlackboard(task, {
        ownerAgentId: activeAgentId,
        ownerAgentName: activeAgentId,
        kind: 'error_retry',
        title: 'Stage Execution Failure',
        summary: errorMessage.slice(0, 600),
        activeStage: 'failed',
      });
      this.emitEvent(
        ownerKey,
        task,
        'task_failed',
        errorMessage.slice(0, 260),
        activeAgentId,
        activeAgentId,
      );

      await this.persistTaskLocked(repos, task);
      await this.updateAgentTelemetry(repos, activeAgentId, {
        status: 'ready',
        currentTaskId: '',
        currentStep: '',
        incrementFailures: true,
      });
    }
  }
}

export const orchestratorService = new OrchestratorService();
