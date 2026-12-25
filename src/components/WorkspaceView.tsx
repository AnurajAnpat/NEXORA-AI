import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Command,
  Download,
  ExternalLink,
  HardDrive,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  UploadCloud,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import {
  VOICE_LANGUAGES,
  defaultSpeechToText,
  defaultTextToSpeech,
  type VoiceListeningState,
} from '../services/voiceService';
import type {
  AgentDefinition,
  AssistantCommandProposal,
  ConversationThread,
  DashboardPage,
  IrysIntegrationStatus,
  MemoryRecord,
  NexusTask,
  OperatingMode,
  TaskStatus,
} from '../shared/types';
import { exportTaskAsJson, exportTaskAsMarkdown } from '../utils/exportReport';
import {
  TaskStatusText,
  VerificationStatusText,
  formatQualitative,
  formatSourceQuality,
  formatTimestamp,
} from './StatusText';

interface WorkspaceViewProps {
  agents: AgentDefinition[];
  memories: MemoryRecord[];
  tasks: NexusTask[];
  conversations: ConversationThread[];
  activeConversationId: string | null;
  activeTaskId: string | null;
  operatingMode: OperatingMode;
  geminiConfigured: boolean;
  irysStatus: IrysIntegrationStatus | null;
  onSelectTask: (taskId: string) => void;
  onSelectConversation: (conversationId: string) => void;
  onCreateConversation: (title: string) => Promise<ConversationThread>;
  onAppendConversationMessage: (
    conversationId: string,
    payload: {
      role: 'user' | 'assistant' | 'system';
      content: string;
      linkedTaskId?: string;
      verificationLabel?: 'verified_synthesis' | 'generated_response' | 'system_notice';
    },
  ) => Promise<ConversationThread>;
  onDeleteConversation: (conversationId: string) => Promise<void>;
  onSubmitTask: (payload: {
    prompt: string;
    title?: string;
    assignedAgentIds: string[];
    attachedMemoryIds: string[];
    memoryContextLimit: number;
    maxRetries?: number;
    autoSaveInsight: boolean;
    anchorToIrys: boolean;
    conversationId?: string;
  }) => Promise<NexusTask>;
  onCancelTask: (taskId: string) => Promise<void>;
  onRetryTask: (taskId: string) => Promise<void>;
  onSaveMemory: (payload: {
    title: string;
    content: string;
    category: 'research_finding' | 'analysis_insight' | 'evaluation_note';
    tags: string[];
    sourceType: 'gemini_output';
    provenance?: string;
    taskId?: string;
  }) => Promise<void>;
  onDeleteMemory: (memoryId: string) => Promise<void>;
  onSearchMemoryJump: (query: string) => void;
  onChangeMode: (mode: OperatingMode) => void;
  onPrepareIrysPreview: (taskId: string) => Promise<void>;
  onUploadTaskToIrys: (taskId: string) => Promise<void>;
  onNavigate: (page: DashboardPage) => void;
}

const SAMPLE_BRIEFS = [
  {
    label: 'Verifiable AI Provenance',
    title: 'Verifiable Provenance for Multi-Agent AI Outputs',
    prompt:
      'Evaluate architectural patterns for storing verifiable AI reasoning traces and provenance metadata on permanent programmable data layers, comparing trade-offs between hash-anchored audit logs and full payload storage.',
  },
  {
    label: 'Decentralized Research Pipelines',
    title: 'Incentive & Verification Design for Collaborative Research Agents',
    prompt:
      'Analyze how independent research, analysis, and evaluation agents should separate verified facts from unverified claims in high-stakes technical due diligence.',
  },
];

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  agents,
  memories,
  tasks,
  conversations,
  activeConversationId,
  activeTaskId,
  operatingMode,
  geminiConfigured,
  irysStatus,
  onSelectTask,
  onSelectConversation,
  onCreateConversation,
  onAppendConversationMessage,
  onDeleteConversation,
  onSubmitTask,
  onCancelTask,
  onRetryTask,
  onSaveMemory,
  onDeleteMemory,
  onSearchMemoryJump,
  onChangeMode,
  onPrepareIrysPreview,
  onUploadTaskToIrys,
  onNavigate,
}) => {
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [selectedAgents, setSelectedAgents] = useState<string[]>([
    'agent_research',
    'agent_analysis',
    'agent_evaluation',
  ]);
  const [attachedMemoryIds, setAttachedMemoryIds] = useState<string[]>([]);
  const [memoryContextLimit, setMemoryContextLimit] = useState<number>(4);
  const [maxRetries, setMaxRetries] = useState<number>(1);
  const [autoSaveInsight, setAutoSaveInsight] = useState<boolean>(true);
  const [anchorToIrys, setAnchorToIrys] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [uploadingIrys, setUploadingIrys] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Voice Assistant State (Explicit Push-to-Talk only)
  const [voiceState, setVoiceState] = useState<VoiceListeningState>('idle');
  const [voiceLang, setVoiceLang] = useState('en-US');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [ttsSpeaking, setTtsSpeaking] = useState(false);
  const stopVoiceRef = useRef<(() => void) | null>(null);

  // Personal Assistant Command Bar + Confirmation Modal
  const [commandInput, setCommandInput] = useState('');
  const [commandStatus, setCommandStatus] = useState<string | null>(null);
  const [pendingProposal, setPendingProposal] =
    useState<AssistantCommandProposal | null>(null);

  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
      defaultTextToSpeech.stop();
    };
  }, []);

  const filteredTasks =
    statusFilter === 'all'
      ? tasks
      : tasks.filter((t) => t.status === statusFilter);

  const activeTask =
    tasks.find((t) => t.id === activeTaskId) ??
    filteredTasks[0] ??
    tasks[0] ??
    null;

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) ??
    conversations[0] ??
    null;

  const toggleAgent = (agentId: string) => {
    setSelectedAgents((prev) =>
      prev.includes(agentId)
        ? prev.filter((id) => id !== agentId)
        : [...prev, agentId],
    );
  };

  const toggleMemory = (memoryId: string) => {
    setAttachedMemoryIds((prev) =>
      prev.includes(memoryId)
        ? prev.filter((id) => id !== memoryId)
        : [...prev, memoryId],
    );
  };

  const handleToggleVoice = () => {
    setVoiceError(null);
    if (voiceState === 'listening' || voiceState === 'requesting_permission') {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
      return;
    }

    stopVoiceRef.current = defaultSpeechToText.startListening({
      lang: voiceLang,
      onTranscript: (text, isFinal) => {
        setPrompt(text);
        if (isFinal) {
          setCommandInput(text);
        }
      },
      onStateChange: setVoiceState,
      onError: setVoiceError,
    });
  };

  const handleReadAloud = () => {
    if (ttsSpeaking) {
      defaultTextToSpeech.stop();
      setTtsSpeaking(false);
      return;
    }
    const textToSpeak =
      activeTask?.analysisOutput?.executiveSummary ||
      activeTask?.researchOutput?.overview ||
      activeConversation?.messages[activeConversation.messages.length - 1]
        ?.content ||
      'No completed synthesis available to read aloud yet.';
    defaultTextToSpeech.speak(textToSpeak, voiceLang);
    setTtsSpeaking(true);
    window.setTimeout(() => setTtsSpeaking(false), 12_000);
  };

  const ensureThread = async (suggestedTitle: string): Promise<ConversationThread> => {
    if (activeConversation) return activeConversation;
    return onCreateConversation(suggestedTitle.slice(0, 80));
  };

  const executeCommandProposal = async (proposal: AssistantCommandProposal) => {
    setPendingProposal(null);
    if (!proposal.safeToExecute) {
      setCommandStatus(proposal.description);
      return;
    }

    if (proposal.command === 'help') {
      setCommandStatus(
        'Commands: "open memory", "search memory <term>", "run research <topic>", "summarize tasks", "check agents", "export report", "switch mode local|cloud", "delete memory <id>" (confirmed), "upload task <id> to irys" (confirmed).',
      );
      return;
    }

    if (proposal.command === 'navigate' && proposal.targetPage) {
      onNavigate(proposal.targetPage);
      setCommandStatus(proposal.description);
      return;
    }

    if (proposal.command === 'check_agents') {
      const ready = agents.filter((a) => a.status === 'ready').length;
      setCommandStatus(
        `Agents checked: ${agents.length} registered (${ready} ready). Opening Agent Management.`,
      );
      onNavigate('agents');
      return;
    }

    if (proposal.command === 'search_memory' && proposal.searchQuery) {
      setCommandStatus(proposal.description);
      onSearchMemoryJump(proposal.searchQuery);
      return;
    }

    if (proposal.command === 'summarize_tasks') {
      const completed = tasks.filter((t) => t.status === 'completed');
      const summary =
        completed.length === 0
          ? 'No completed tasks available to summarize yet.'
          : completed
              .slice(0, 3)
              .map(
                (t) =>
                  `• ${t.title}: ${t.analysisOutput?.executiveSummary?.slice(0, 140) || t.status}`,
              )
              .join(' ');
      const thread = await ensureThread('Task Summary');
      await onAppendConversationMessage(thread.id, {
        role: 'assistant',
        content: summary,
        verificationLabel: 'system_notice',
      });
      setCommandStatus(`Appended summary of ${completed.length} completed task(s) to thread.`);
      return;
    }

    if (proposal.command === 'export_report') {
      if (!activeTask) {
        setCommandStatus('Select or run a task first to export a report.');
        return;
      }
      exportTaskAsMarkdown(activeTask);
      setCommandStatus(`Exported Markdown report for ${activeTask.id}.`);
      return;
    }

    if (proposal.command === 'switch_mode' && proposal.targetMode) {
      onChangeMode(proposal.targetMode);
      setCommandStatus(`Switched operating mode to ${proposal.targetMode.toUpperCase()}.`);
      return;
    }

    if (proposal.command === 'delete_memory' && proposal.targetMemoryId) {
      await onDeleteMemory(proposal.targetMemoryId);
      setCommandStatus(`Deleted memory record ${proposal.targetMemoryId}.`);
      return;
    }

    if (proposal.command === 'upload_irys') {
      const targetId = proposal.targetTaskId || activeTask?.id;
      if (!targetId) {
        setCommandStatus('No task selected for Irys upload.');
        return;
      }
      await onUploadTaskToIrys(targetId);
      setCommandStatus(`Uploaded task ${targetId} artifact to Irys.`);
      return;
    }

    if (proposal.command === 'run_task' && proposal.taskPrompt) {
      setPrompt(proposal.taskPrompt);
      setTitle(proposal.taskPrompt.slice(0, 68));
      const thread = await ensureThread(proposal.taskPrompt.slice(0, 70));
      const created = await onSubmitTask({
        title: proposal.taskPrompt.slice(0, 68),
        prompt: proposal.taskPrompt,
        assignedAgentIds: ['agent_orchestrator', ...selectedAgents],
        attachedMemoryIds,
        memoryContextLimit,
        maxRetries,
        autoSaveInsight,
        anchorToIrys,
        conversationId: thread.id,
      });
      await onAppendConversationMessage(thread.id, {
        role: 'user',
        content: proposal.taskPrompt,
        linkedTaskId: created.id,
      });
      setCommandInput('');
      setCommandStatus(`Dispatched task ${created.id} from workspace command.`);
      return;
    }

    setCommandStatus(proposal.description);
  };

  const handleInterpretCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    setCommandStatus(null);
    const trimmed = commandInput.trim();
    if (!trimmed) return;
    try {
      const proposal = await apiClient.interpretCommand(trimmed);
      if (!proposal.safeToExecute) {
        setCommandStatus(proposal.description);
        return;
      }
      if (proposal.requiresConfirmation) {
        setPendingProposal(proposal);
        return;
      }
      await executeCommandProposal(proposal);
      if (proposal.command !== 'run_task') {
        setCommandInput('');
      }
    } catch (err) {
      setCommandStatus(
        err instanceof Error ? err.message : 'Unable to interpret command.',
      );
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setActionFeedback(null);
    setActionError(null);

    if (prompt.trim().length < 10) {
      setSubmitError('Enter a task prompt of at least 10 characters.');
      return;
    }

    if (selectedAgents.length === 0) {
      setSubmitError('Select at least one specialized agent to execute.');
      return;
    }

    setSubmitting(true);
    try {
      const thread = await ensureThread(title.trim() || prompt.trim().slice(0, 68));
      const created = await onSubmitTask({
        title: title.trim() || undefined,
        prompt: prompt.trim(),
        assignedAgentIds: ['agent_orchestrator', ...selectedAgents],
        attachedMemoryIds,
        memoryContextLimit,
        maxRetries,
        autoSaveInsight,
        anchorToIrys,
        conversationId: thread.id,
      });
      await onAppendConversationMessage(thread.id, {
        role: 'user',
        content: prompt.trim(),
        linkedTaskId: created.id,
      });
      setTitle('');
      setPrompt('');
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to launch orchestration.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (taskId: string) => {
    setActionFeedback(null);
    setActionError(null);
    setCancelling(true);
    try {
      await onCancelTask(taskId);
      setActionFeedback(`Cancellation requested for task ${taskId}.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not cancel task.',
      );
    } finally {
      setCancelling(false);
    }
  };

  const handleRetry = async (taskId: string) => {
    setActionFeedback(null);
    setActionError(null);
    setRetrying(true);
    try {
      await onRetryTask(taskId);
      setActionFeedback(`Dispatched retry run from ${taskId}.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not retry task.',
      );
    } finally {
      setRetrying(false);
    }
  };

  const handleSaveTaskInsight = async (task: NexusTask) => {
    setActionFeedback(null);
    setActionError(null);
    try {
      const content =
        task.analysisOutput?.executiveSummary ||
        task.researchOutput?.overview ||
        task.prompt;
      await onSaveMemory({
        title: `Insight: ${task.title.slice(0, 90)}`,
        content,
        category: task.analysisOutput ? 'analysis_insight' : 'research_finding',
        tags: ['nexus-task', task.modelUsed],
        sourceType: 'gemini_output',
        provenance: `Saved from task ${task.id} (${task.modelUsed})`,
        taskId: task.id,
      });
      setActionFeedback('Saved synthesis to Memory Centre.');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not save to memory.',
      );
    }
  };

  const handlePrepareIrys = async (taskId: string) => {
    setActionFeedback(null);
    setActionError(null);
    try {
      await onPrepareIrysPreview(taskId);
      setActionFeedback(
        'Prepared Irys JSON artifact preview (not uploaded). View in Settings & Integrations.',
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not prepare preview.',
      );
    }
  };

  const handleUploadIrys = async (taskId: string) => {
    setActionFeedback(null);
    setActionError(null);
    setUploadingIrys(true);
    try {
      await onUploadTaskToIrys(taskId);
      setActionFeedback(
        'Uploaded sanitized task artifact to Irys and recorded transaction receipt.',
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Irys upload failed.',
      );
    } finally {
      setUploadingIrys(false);
    }
  };

  const selectableAgents = agents.filter((a) => a.role !== 'orchestrator');
  const irysLiveAvailable = irysStatus?.mode === 'live_sdk';

  return (
    <div className="space-y-6">
      {/* Phase 7: Personal Assistant Command Bar + Voice Controls */}
      <section className="nexus-surface rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Command className="h-4 w-4 text-red-500" />
            <h2 className="font-display text-sm font-semibold text-white">
              NEXORA AI Assistant Command &amp; Voice Bar
            </h2>
            <span className="text-xs text-zinc-500 font-mono">
              Mode: {operatingMode.toUpperCase()}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Voice language"
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value)}
              className="rounded-md bg-[#09090B] border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-red-500"
            >
              {VOICE_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleToggleVoice}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                voiceState === 'listening'
                  ? 'bg-red-600 text-white border-red-500'
                  : 'bg-zinc-900 text-zinc-200 hover:bg-zinc-800 border-zinc-700'
              }`}
            >
              {voiceState === 'listening' ? (
                <>
                  <MicOff className="h-3.5 w-3.5" />
                  <span>Stop Mic</span>
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" />
                  <span>Push to Talk</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReadAloud}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
            >
              {ttsSpeaking ? (
                <>
                  <VolumeX className="h-3.5 w-3.5" />
                  <span>Stop Audio</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Read Synthesis</span>
                </>
              )}
            </button>
          </div>
        </div>

        <form
          onSubmit={handleInterpretCommand}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder='Try "open memory", "search memory irys", "summarize tasks", "run research <topic>", or "help"...'
            className="flex-1 rounded-lg bg-[#09090B] border border-zinc-800 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-red-500"
          />
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap"
          >
            Run Command
          </button>
        </form>

        {(commandStatus || voiceError) && (
          <p className="text-xs text-zinc-300">
            {voiceError || commandStatus}
          </p>
        )}

        {pendingProposal && (
          <div
            role="dialog"
            aria-label="Confirm consequential action"
            className="rounded-lg bg-red-950/35 border border-red-500/45 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
          >
            <div className="space-y-0.5">
              <p className="font-semibold text-red-200">
                Confirmation Required
              </p>
              <p className="text-zinc-300">
                {pendingProposal.confirmationPrompt ||
                  pendingProposal.description}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void executeCommandProposal(pendingProposal)}
                className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md"
              >
                Confirm Action
              </button>
              <button
                type="button"
                onClick={() => setPendingProposal(null)}
                className="px-3 py-1.5 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 rounded-md"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Conversation History + Task Composer + Task Runs */}
        <section className="xl:col-span-5 space-y-6">
          {/* Persistent Workspace Conversation Threads */}
          <div className="nexus-surface rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">
                  Persistent Workspace Threads ({conversations.length})
                </h2>
                <p className="text-xs text-zinc-500">
                  Conversations linked to tasks and retrieved memories
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onCreateConversation('New NEXORA AI Session')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                <span>New Thread</span>
              </button>
            </div>

            {conversations.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {conversations.map((thread) => {
                  const selected = activeConversation?.id === thread.id;
                  return (
                    <div
                      key={thread.id}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs shrink-0 ${
                        selected
                          ? 'bg-zinc-900 border-red-600/60 text-white'
                          : 'bg-[#09090B] border-zinc-800 text-zinc-400'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectConversation(thread.id)}
                        className="truncate max-w-[140px] hover:text-white"
                      >
                        {thread.title}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete conversation ${thread.title}`}
                        onClick={() => void onDeleteConversation(thread.id)}
                        className="text-zinc-500 hover:text-red-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {activeConversation && activeConversation.messages.length > 0 ? (
              <div className="max-h-44 overflow-y-auto space-y-2 rounded-lg bg-[#09090B] border border-zinc-800 p-3 text-xs">
                {activeConversation.messages.map((msg) => (
                  <div key={msg.id} className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-zinc-500">
                      <span className="font-medium text-zinc-300 capitalize">
                        {msg.role}
                        {msg.verificationLabel
                          ? ` · ${msg.verificationLabel.replace('_', ' ')}`
                          : ''}
                      </span>
                      <span className="tabular-nums">
                        {formatTimestamp(msg.timestamp)}
                      </span>
                    </div>
                    <p className="text-zinc-300 leading-relaxed">
                      {msg.content}
                    </p>
                    {msg.linkedTaskId && (
                      <button
                        type="button"
                        onClick={() => onSelectTask(msg.linkedTaskId!)}
                        className="font-mono text-red-400 hover:underline"
                      >
                        View linked task {msg.linkedTaskId}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                Submit a prompt below or run a command to record thread turns.
              </p>
            )}
          </div>

          <form
            onSubmit={handleRun}
            className="nexus-surface rounded-xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  NEXUS Core Task Composer
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Server-side Gemini 4 Hydrogen Blackboard orchestrator
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {SAMPLE_BRIEFS.map((brief) => (
                  <button
                    key={brief.label}
                    type="button"
                    onClick={() => {
                      setTitle(brief.title);
                      setPrompt(brief.prompt);
                      setSubmitError(null);
                    }}
                    className="px-2.5 py-1 text-xs text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    {brief.label}
                  </button>
                ))}
              </div>
            </div>

            {!geminiConfigured && (
              <div className="rounded-lg bg-amber-950/30 border border-amber-500/30 p-3 text-xs text-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Server <span className="font-mono">GEMINI_API_KEY</span> is
                  not configured. Task submission will return an explicit server
                  error until set in Settings &gt; Secrets.
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="nexus-task-title"
                className="block text-xs font-medium text-zinc-300"
              >
                Task Title (Optional)
              </label>
              <input
                id="nexus-task-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={140}
                placeholder="Short identifier for this investigation"
                className="w-full rounded-lg bg-[#09090B] border border-zinc-800 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-red-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="nexus-task-prompt"
                className="block text-xs font-medium text-zinc-300"
              >
                Problem Statement or Research Request
              </label>
              <textarea
                id="nexus-task-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                maxLength={4000}
                placeholder="Describe the research objective, constraints, and questions for the NEXUS agents..."
                className="w-full rounded-lg bg-[#09090B] border border-zinc-800 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-red-500 resize-y"
              />
              <div className="flex justify-between text-xs text-zinc-500 tabular-nums">
                <span>Minimum 10 characters</span>
                <span>{prompt.length} / 4000</span>
              </div>
            </div>

            {/* Agent Assignment */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-zinc-300">
                Assigned Agents (Orchestrator runs automatically)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {selectableAgents.map((agent) => {
                  const active = selectedAgents.includes(agent.id);
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => toggleAgent(agent.id)}
                      className={`flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg border transition-colors text-left ${
                        active
                          ? 'bg-red-950/30 border-red-600/60 text-white'
                          : 'bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <span className="truncate">{agent.name}</span>
                      {active && (
                        <Check className="h-3.5 w-3.5 text-red-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Relevance-Bounded Memory & Retry Configuration */}
            <div className="space-y-2.5 pt-1 border-t border-zinc-800/80">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="memory-context-limit"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    Memory Context Limit
                  </label>
                  <select
                    id="memory-context-limit"
                    value={memoryContextLimit}
                    onChange={(e) =>
                      setMemoryContextLimit(Number.parseInt(e.target.value, 10))
                    }
                    className="w-full rounded-md bg-[#09090B] border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100 tabular-nums focus:outline-none focus:border-red-500"
                  >
                    <option value={0}>0 records (disabled)</option>
                    <option value={2}>Up to 2 relevant</option>
                    <option value={4}>Up to 4 relevant</option>
                    <option value={6}>Up to 6 relevant</option>
                    <option value={8}>Up to 8 relevant</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="evaluation-max-retries"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    Evaluation Revision Loop
                  </label>
                  <select
                    id="evaluation-max-retries"
                    value={maxRetries}
                    onChange={(e) =>
                      setMaxRetries(Number.parseInt(e.target.value, 10))
                    }
                    className="w-full rounded-md bg-[#09090B] border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100 tabular-nums focus:outline-none focus:border-red-500"
                  >
                    <option value={0}>0 revisions (single pass)</option>
                    <option value={1}>Up to 1 revision</option>
                    <option value={2}>Up to 2 revisions</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-medium text-zinc-300">
                  Pin Specific Memories (Optional)
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('memory')}
                  className="text-xs text-zinc-400 hover:text-white"
                >
                  Manage Memory
                </button>
              </div>
              {memories.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No memory records stored yet.
                </p>
              ) : (
                <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
                  {memories.map((mem) => {
                    const selected = attachedMemoryIds.includes(mem.id);
                    return (
                      <button
                        key={mem.id}
                        type="button"
                        onClick={() => toggleMemory(mem.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left text-xs transition-colors ${
                          selected
                            ? 'bg-zinc-900 border-red-600/50 text-zinc-100'
                            : 'bg-[#09090B] border-zinc-800/80 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <span className="truncate">{mem.title}</span>
                        <span className="text-zinc-500 shrink-0">
                          {selected ? 'Pinned' : 'Pin'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Workflow Options */}
            <div className="space-y-2 pt-1 border-t border-zinc-800/80 text-xs">
              <label className="flex items-center gap-2.5 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSaveInsight}
                  onChange={(e) => setAutoSaveInsight(e.target.checked)}
                  className="rounded border-zinc-700 bg-[#09090B] text-red-600 focus:ring-red-500"
                />
                <span>Auto-save final synthesis to Memory Engine</span>
              </label>

              <label
                className={`flex items-center gap-2.5 ${
                  irysLiveAvailable
                    ? 'text-zinc-300 cursor-pointer'
                    : 'text-zinc-500 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!irysLiveAvailable}
                  checked={anchorToIrys}
                  onChange={(e) => setAnchorToIrys(e.target.checked)}
                  className="rounded border-zinc-700 bg-[#09090B] text-red-600 focus:ring-red-500 disabled:opacity-50"
                />
                <span>
                  Upload sanitized artifact to Irys on completion (
                  {irysLiveAvailable
                    ? 'consent confirmed'
                    : 'requires IRYS_PRIVATE_KEY'}
                  )
                </span>
              </label>
            </div>

            {submitError && (
              <div
                role="alert"
                className="rounded-lg bg-red-950/40 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Dispatching Task...</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  <span>Execute Orchestration</span>
                </>
              )}
            </button>
          </form>

          {/* Task History Switcher with Status Filter */}
          <div className="nexus-surface rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-white">
                Task Runs ({filteredTasks.length})
              </h3>
              <div className="flex items-center gap-1">
                {(
                  ['all', 'running', 'completed', 'failed', 'cancelled'] as const
                ).map((st) => (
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
                ))}
              </div>
            </div>
            {filteredTasks.length === 0 ? (
              <div className="p-5 text-xs text-zinc-500">
                {tasks.length === 0
                  ? 'Submitted tasks are recorded and listed here.'
                  : 'No tasks match the selected status filter.'}
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/80 max-h-72 overflow-y-auto">
                {filteredTasks.map((task) => {
                  const isSelected = activeTask?.id === task.id;
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onSelectTask(task.id)}
                      className={`w-full px-5 py-3 text-left flex items-center justify-between gap-3 transition-colors ${
                        isSelected ? 'bg-zinc-900' : 'hover:bg-zinc-900/40'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-zinc-100 truncate">
                          {task.title}
                        </p>
                        <p className="text-xs text-zinc-500 font-mono mt-0.5 tabular-nums">
                          {task.id} · {formatTimestamp(task.createdAt)}
                          {task.retryCount ? ` · ${task.retryCount} retry` : ''}
                        </p>
                      </div>
                      <TaskStatusText status={task.status} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Live Pipeline, Blackboard, Handoffs & Structured Outputs */}
        <section className="xl:col-span-7 space-y-6">
          {!activeTask ? (
            <div className="nexus-surface rounded-xl p-10 text-center space-y-3">
              <Sparkles className="h-6 w-6 text-red-500 mx-auto" />
              <h3 className="font-display text-base font-semibold text-white">
                Ready for Coordinated Reasoning
              </h3>
              <p className="text-sm text-zinc-400 max-w-lg mx-auto">
                Submit a prompt on the left, use Push-to-Talk voice input, or
                type an assistant command above to retrieve relevant memories
                and run coordinated multi-agent reasoning.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Active Task Header, Lifecycle Controls & Stages */}
              <div className="nexus-surface rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 tabular-nums">
                      <span className="font-mono text-zinc-300">
                        {activeTask.id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{activeTask.modelUsed}</span>
                      {activeTask.blackboard && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            Blackboard v{activeTask.blackboard.version}
                          </span>
                        </>
                      )}
                      {activeTask.executionDurationMs !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {(activeTask.executionDurationMs / 1000).toFixed(1)}
                            s
                          </span>
                        </>
                      )}
                      {activeTask.retryCount !== undefined &&
                        activeTask.retryCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-400">
                              {activeTask.retryCount} revision(s)
                            </span>
                          </>
                        )}
                    </div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      {activeTask.title}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <TaskStatusText status={activeTask.status} />
                    {(activeTask.status === 'running' ||
                      activeTask.status === 'queued') && (
                      <button
                        type="button"
                        disabled={cancelling}
                        onClick={() => handleCancel(activeTask.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-300 bg-amber-950/40 hover:bg-amber-950/70 border border-amber-500/40 rounded-md transition-colors"
                      >
                        <Square className="h-3 w-3" />
                        <span>{cancelling ? 'Cancelling...' : 'Cancel'}</span>
                      </button>
                    )}
                    {(activeTask.status === 'failed' ||
                      activeTask.status === 'cancelled' ||
                      activeTask.status === 'completed') && (
                      <button
                        type="button"
                        disabled={retrying}
                        onClick={() => handleRetry(activeTask.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-md transition-colors"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{retrying ? 'Retrying...' : 'Retry'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-sm text-zinc-300 bg-[#09090B] border border-zinc-800/80 rounded-lg p-3.5 leading-relaxed">
                  {activeTask.prompt}
                </p>

                {/* Transparent Memory Attribution */}
                <div className="space-y-2">
                  <h3 className="text-xs font-medium text-zinc-400">
                    Memories Injected Into Context (
                    {activeTask.usedMemories?.length ?? 0})
                  </h3>
                  {!activeTask.usedMemories ||
                  activeTask.usedMemories.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      No prior memories matched or were pinned for this run.
                    </p>
                  ) : (
                    <div className="divide-y divide-zinc-800/80 rounded-lg bg-[#09090B] border border-zinc-800/90 px-3.5">
                      {activeTask.usedMemories.map((m) => (
                        <div
                          key={m.id}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="text-zinc-200 font-medium">
                              {m.title}
                            </span>
                            <span className="text-zinc-500 ml-2 font-mono">
                              (
                              {m.selectionReason === 'pinned'
                                ? 'pinned'
                                : `${m.selectionReason.replace('_', ' ')} · score ${m.relevanceScore}`}
                              )
                            </span>
                          </div>
                          {m.matchedTerms.length > 0 && (
                            <span className="text-zinc-500 font-mono">
                              matched: {m.matchedTerms.join(', ')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Stage Progress Grid */}
                <div className="space-y-2">
                  <h3 className="text-xs font-medium text-zinc-400">
                    Execution Pipeline Stages
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeTask.stages.map((stage, idx) => (
                      <div
                        key={stage.id}
                        className="rounded-lg bg-[#09090B] border border-zinc-800/90 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-zinc-200 tabular-nums">
                            0{idx + 1}. {stage.agentName}
                          </span>
                          <TaskStatusText status={stage.status} />
                        </div>
                        <p className="text-xs text-zinc-500">
                          {stage.name}
                          {stage.durationMs !== undefined
                            ? ` · ${(stage.durationMs / 1000).toFixed(1)}s`
                            : ''}
                          {stage.retryAttempt
                            ? ` · retry #${stage.retryAttempt}`
                            : ''}
                        </p>
                        {stage.summary && (
                          <p className="text-xs text-zinc-300 pt-1">
                            {stage.summary}
                          </p>
                        )}
                        {stage.error && (
                          <p className="text-xs text-red-400 pt-1">
                            {stage.error}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {activeTask.errorMessage && (
                  <div
                    role="alert"
                    className="rounded-lg bg-red-950/40 border border-red-500/40 p-3.5 text-xs text-red-200"
                  >
                    {activeTask.errorMessage}
                  </div>
                )}

                {activeTask.irysReceipt && (
                  <div className="rounded-lg bg-emerald-950/25 border border-emerald-500/35 p-3.5 text-xs space-y-1">
                    <p className="font-medium text-emerald-300">
                      Anchored to Irys ({activeTask.irysReceipt.network})
                    </p>
                    <div className="flex flex-wrap items-center gap-3 text-zinc-300 font-mono">
                      <span>Tx: {activeTask.irysReceipt.txId}</span>
                      <a
                        href={activeTask.irysReceipt.gatewayUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                      >
                        <span>View on Gateway</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                )}

                {/* Export & Irys Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => exportTaskAsJson(activeTask)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportTaskAsMarkdown(activeTask)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export MD</span>
                    </button>
                  </div>

                  {activeTask.status === 'completed' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveTaskInsight(activeTask)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                        <span>Save to Memory</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrepareIrys(activeTask.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <HardDrive className="h-3.5 w-3.5" />
                        <span>Prepare Irys Preview</span>
                      </button>
                      <button
                        type="button"
                        disabled={uploadingIrys}
                        onClick={() => handleUploadIrys(activeTask.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <UploadCloud className="h-3.5 w-3.5" />
                        <span>
                          {uploadingIrys ? 'Uploading...' : 'Upload to Irys'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {actionFeedback && (
                  <p className="text-xs text-emerald-400">{actionFeedback}</p>
                )}
                {actionError && (
                  <p role="alert" className="text-xs text-red-400">
                    {actionError}
                  </p>
                )}
              </div>

              {/* Final Structured Synthesis */}
              {activeTask.finalSynthesis && (
                <div className="nexus-surface rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-white">
                      Final Structured Synthesis
                    </h3>
                    <span className="text-xs text-zinc-500">
                      Verified vs Generated Separation
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="rounded-lg bg-[#09090B] border border-zinc-800/80 p-3.5 space-y-1.5">
                      <h4 className="font-semibold text-emerald-400">
                        Verified Information
                      </h4>
                      <ul className="space-y-1 text-zinc-300 list-disc pl-4">
                        {activeTask.finalSynthesis.verifiedInformation.length >
                        0 ? (
                          activeTask.finalSynthesis.verifiedInformation.map(
                            (v, i) => <li key={i}>{v}</li>,
                          )
                        ) : (
                          <li className="text-zinc-500">
                            No externally verified facts asserted.
                          </li>
                        )}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-[#09090B] border border-zinc-800/80 p-3.5 space-y-1.5">
                      <h4 className="font-semibold text-amber-400">
                        Unverified Assumptions &amp; Gaps
                      </h4>
                      <ul className="space-y-1 text-zinc-300 list-disc pl-4">
                        {activeTask.finalSynthesis.unverifiedAssumptions
                          .length > 0 ? (
                          activeTask.finalSynthesis.unverifiedAssumptions.map(
                            (u, i) => <li key={i}>{u}</li>,
                          )
                        ) : (
                          <li className="text-zinc-500">None flagged.</li>
                        )}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-[#09090B] border border-zinc-800/80 p-3.5 space-y-1.5">
                      <h4 className="font-semibold text-zinc-200">
                        Reasoned Analysis &amp; Recommendations
                      </h4>
                      <ul className="space-y-1 text-zinc-300 list-disc pl-4">
                        {activeTask.finalSynthesis.recommendations.map(
                          (rec, i) => (
                            <li key={i}>{rec}</li>
                          ),
                        )}
                      </ul>
                    </div>
                    <div className="rounded-lg bg-[#09090B] border border-zinc-800/80 p-3.5 space-y-1.5">
                      <h4 className="font-semibold text-zinc-200">
                        Explicit Limitations
                      </h4>
                      <ul className="space-y-1 text-zinc-400 list-disc pl-4">
                        {activeTask.finalSynthesis.limitations.map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {/* Shared Blackboard, Handoffs & Execution Trace */}
              {(activeTask.blackboard ||
                activeTask.handoffs?.length ||
                activeTask.executionTrace?.length) && (
                <div className="nexus-surface rounded-xl p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-white">
                      Shared Blackboard &amp; Execution Telemetry
                    </h3>
                    {activeTask.blackboard && (
                      <span className="text-xs font-mono text-zinc-400">
                        v{activeTask.blackboard.version} ·{' '}
                        {activeTask.blackboard.entries.length} entries · Stage:{' '}
                        {activeTask.blackboard.activeStage}
                      </span>
                    )}
                  </div>

                  {activeTask.blackboard &&
                    activeTask.blackboard.entries.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-medium text-zinc-400">
                          Blackboard Activity
                        </h4>
                        <div className="divide-y divide-zinc-800/80 rounded-lg bg-[#09090B] border border-zinc-800 max-h-56 overflow-y-auto px-3.5">
                          {activeTask.blackboard.entries.map((entry) => (
                            <div
                              key={entry.id}
                              className="py-2.5 text-xs space-y-0.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-zinc-200">
                                  {entry.title}
                                </span>
                                <span className="font-mono text-zinc-500">
                                  v{entry.version} · {entry.ownerAgentName}
                                </span>
                              </div>
                              <p className="text-zinc-400">{entry.summary}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {activeTask.handoffs && activeTask.handoffs.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-medium text-zinc-400">
                        Agent Handoff History ({activeTask.handoffs.length})
                      </h4>
                      <div className="divide-y divide-zinc-800/80 rounded-lg bg-[#09090B] border border-zinc-800 px-3.5">
                        {activeTask.handoffs.map((h) => (
                          <div
                            key={h.id}
                            className="py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                          >
                            <span className="text-zinc-200">
                              {h.fromAgentName} -&gt; {h.toAgentName}:{' '}
                              <span className="text-zinc-400">{h.reason}</span>
                            </span>
                            <span className="font-mono text-zinc-500">
                              v{h.blackboardVersion}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeTask.executionTrace &&
                    activeTask.executionTrace.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-medium text-zinc-400">
                          Live Execution Trace (
                          {activeTask.executionTrace.length})
                        </h4>
                        <div className="rounded-lg bg-[#09090B] border border-zinc-800 max-h-44 overflow-y-auto p-3 space-y-1 font-mono text-xs">
                          {activeTask.executionTrace.map((ev) => (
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
                </div>
              )}

              {/* Structured Gemini Outputs */}
              {activeTask.researchOutput && (
                <div className="nexus-surface rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-white">
                      Research Agent Findings
                    </h3>
                    <span className="text-xs text-zinc-500">
                      Gemini Output · Claim Verification Tagged
                    </span>
                  </div>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    {activeTask.researchOutput.overview}
                  </p>

                  {activeTask.researchOutput.liveWebUnavailableNotice && (
                    <p className="text-xs text-amber-300 bg-amber-950/25 border border-amber-500/30 rounded-lg p-3">
                      {activeTask.researchOutput.liveWebUnavailableNotice}
                    </p>
                  )}

                  {activeTask.researchOutput.subtasks &&
                    activeTask.researchOutput.subtasks.length > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-medium text-zinc-400">
                          Parallel Research Subtasks
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {activeTask.researchOutput.subtasks.map((st) => (
                            <div
                              key={st.id}
                              className="rounded-lg bg-[#09090B] border border-zinc-800 p-2.5 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={
                                    st.status === 'completed'
                                      ? 'text-emerald-400'
                                      : 'text-red-400'
                                  }
                                >
                                  {st.status}
                                </span>
                                <span className="font-mono text-zinc-500">
                                  {st.findingsCount} findings · {st.durationMs}
                                  ms
                                </span>
                              </div>
                              <p className="text-zinc-300">{st.question}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  <div className="divide-y divide-zinc-800/80 border-t border-zinc-800/80">
                    {activeTask.researchOutput.findings.map((finding) => (
                      <div key={finding.id} className="py-3.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-4">
                          <p className="text-sm text-zinc-100 font-medium">
                            {finding.claim}
                          </p>
                          <VerificationStatusText
                            status={finding.verificationStatus}
                          />
                        </div>
                        <p className="text-xs text-zinc-400">
                          Basis: {finding.sourceContext}
                        </p>
                        <p className="text-xs text-zinc-500">{finding.notes}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTask.analysisOutput && (
                <div className="nexus-surface rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-white">
                      Analysis Agent Synthesis
                    </h3>
                    <span className="text-xs text-zinc-500">Gemini Output</span>
                  </div>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    {activeTask.analysisOutput.executiveSummary}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="space-y-2">
                      <h4 className="text-xs font-medium text-zinc-300">
                        Identified Patterns &amp; Opportunities
                      </h4>
                      <ul className="space-y-1.5 text-xs text-zinc-400 list-disc pl-4">
                        {activeTask.analysisOutput.patterns.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                        {activeTask.analysisOutput.opportunities.map((o, i) => (
                          <li key={`opp-${i}`} className="text-zinc-300">
                            {o}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="space-y-2">
                      <h4 className="text-xs font-medium text-zinc-300">
                        Structural Limitations
                      </h4>
                      <ul className="space-y-1.5 text-xs text-zinc-400 list-disc pl-4">
                        {activeTask.analysisOutput.limitations.map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {activeTask.evaluationOutput && (
                <div className="nexus-surface rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-white">
                      Evaluation Agent Audit
                    </h3>
                    <span className="text-xs text-zinc-500">
                      {activeTask.evaluationOutput.passed === false
                        ? 'Revision Triggered'
                        : 'Gemini Output'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-4 border-y border-zinc-800 py-3">
                    <div>
                      <p className="text-xs text-zinc-500">Completeness</p>
                      <p className="text-sm font-semibold text-zinc-100 mt-0.5">
                        {formatQualitative(
                          activeTask.evaluationOutput.completeness,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500">Consistency</p>
                      <p className="text-sm font-semibold text-zinc-100 mt-0.5">
                        {formatQualitative(
                          activeTask.evaluationOutput.consistency,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-zinc-500">Source Quality</p>
                      <p className="text-sm font-semibold text-zinc-100 mt-0.5">
                        {formatSourceQuality(
                          activeTask.evaluationOutput.sourceQuality,
                        )}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    {activeTask.evaluationOutput.assessmentSummary}
                  </p>
                  <p className="text-xs text-zinc-400">
                    Recommendation:{' '}
                    {activeTask.evaluationOutput.recommendation}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
