export type AgentRole = 'orchestrator' | 'research' | 'analysis' | 'evaluation';

export type AgentStatus = 'ready' | 'active' | 'error';

export interface AgentDefinition {
  id: string;
  ownerId?: string;
  name: string;
  role: AgentRole;
  description: string;
  modelProvider: 'gemini' | 'orchestrator-core';
  modelId: string;
  status: AgentStatus;
  capabilities: string[];
  tasksCompleted: number;
  lastExecutedAt?: string;
  currentTaskId?: string;
  currentStep?: string;
  lastDurationMs?: number;
  failureCount?: number;
  retryCount?: number;
}

export type TaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type StageStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';

export interface TaskStage {
  id: string;
  name: string;
  agentId: string;
  agentName: string;
  status: StageStatus;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  retryAttempt?: number;
  summary?: string;
  error?: string;
}

export type VerificationStatus = 'verified' | 'unverified' | 'requires_verification';

export interface ResearchSubtaskResult {
  id: string;
  question: string;
  status: 'completed' | 'failed';
  findingsCount: number;
  durationMs: number;
  error?: string;
}

export interface ResearchFinding {
  id: string;
  claim: string;
  verificationStatus: VerificationStatus;
  sourceContext: string;
  retrievedAt?: string;
  notes: string;
}

export interface ResearchOutput {
  overview: string;
  subtasks?: ResearchSubtaskResult[];
  findings: ResearchFinding[];
  conflictingEvidence?: string[];
  knowledgeGaps: string[];
  liveWebUnavailableNotice?: string;
}

export interface AnalysisComparison {
  dimension: string;
  observation: string;
  implication: string;
}

export interface CalculationRecord {
  label: string;
  inputs: string;
  method: string;
  output: string;
}

export interface RiskItem {
  risk: string;
  severity: 'high' | 'medium' | 'low';
  mitigation: string;
}

export interface AnalysisOutput {
  executiveSummary: string;
  comparisons: AnalysisComparison[];
  patterns: string[];
  trends?: string[];
  opportunities: string[];
  risks?: RiskItem[];
  calculations?: CalculationRecord[];
  consistencyNotes?: string[];
  limitations: string[];
}

export type QualitativeLevel = 'high' | 'moderate' | 'low';
export type SourceQualityLevel = 'verified_sources' | 'mixed_unverified' | 'ai_synthesized_only';

export interface EvaluationOutput {
  passed?: boolean;
  revisionTargetAgent?: 'agent_research' | 'agent_analysis' | 'none';
  completeness: QualitativeLevel;
  consistency: QualitativeLevel;
  sourceQuality: SourceQualityLevel;
  assessmentSummary: string;
  unsupportedClaims?: string[];
  contradictions?: string[];
  missingInformation?: string[];
  strengths: string[];
  limitations: string[];
  recommendation: string;
}

export type BlackboardEntryKind =
  | 'task_context'
  | 'execution_plan'
  | 'research_finding'
  | 'evidence_reference'
  | 'analysis_result'
  | 'agent_decision'
  | 'evaluation_feedback'
  | 'error_retry'
  | 'final_synthesis';

export interface BlackboardEntry {
  id: string;
  taskId: string;
  ownerAgentId: string;
  ownerAgentName: string;
  kind: BlackboardEntryKind;
  title: string;
  summary: string;
  timestamp: string;
  version: number;
}

export interface BlackboardState {
  taskId: string;
  version: number;
  updatedAt: string;
  activeStage: string;
  entries: BlackboardEntry[];
}

export interface AgentHandoffEvent {
  id: string;
  fromAgentId: string;
  fromAgentName: string;
  toAgentId: string;
  toAgentName: string;
  reason: string;
  timestamp: string;
  blackboardVersion: number;
}

export interface ExecutionTraceEvent {
  id: string;
  timestamp: string;
  type:
    | 'task_created'
    | 'agent_started'
    | 'research_progress'
    | 'analysis_progress'
    | 'agent_handoff'
    | 'evaluation_progress'
    | 'retry_triggered'
    | 'blackboard_updated'
    | 'task_completed'
    | 'task_failed'
    | 'task_cancelled';
  agentId?: string;
  agentName?: string;
  message: string;
}

export interface FinalSynthesis {
  verifiedInformation: string[];
  reasonedAnalysis: string[];
  unverifiedAssumptions: string[];
  recommendations: string[];
  limitations: string[];
}

export interface UsedMemorySummary {
  id: string;
  title: string;
  category: MemoryCategory;
  relevanceScore: number;
  matchedTerms: string[];
  selectionReason: 'pinned' | 'relevance_match' | 'semantic_similarity';
  provenance?: string;
}

export interface IrysReceipt {
  txId: string;
  network: string;
  gatewayUrl: string;
  uploadedAt: string;
  status: 'uploaded';
  byteSize: number;
}

export interface NexusTask {
  id: string;
  ownerId?: string;
  title: string;
  prompt: string;
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
  retriedFromTaskId?: string;
  executionDurationMs?: number;
  retryCount?: number;
  maxRetries?: number;
  isDemonstrationSample?: boolean;
  assignedAgentIds: string[];
  attachedMemoryIds: string[];
  usedMemories?: UsedMemorySummary[];
  stages: TaskStage[];
  blackboard?: BlackboardState;
  handoffs?: AgentHandoffEvent[];
  executionTrace?: ExecutionTraceEvent[];
  providerAttribution: string;
  modelUsed: string;
  researchOutput?: ResearchOutput;
  analysisOutput?: AnalysisOutput;
  evaluationOutput?: EvaluationOutput;
  finalSynthesis?: FinalSynthesis;
  irysReceipt?: IrysReceipt;
  errorMessage?: string;
}

export type MemoryCategory =
  | 'task_context'
  | 'research_finding'
  | 'analysis_insight'
  | 'evaluation_note';

export type MemorySourceType = 'user_entry' | 'gemini_output' | 'demonstration_seed';

export type MemoryPersistenceMode = 'firestore_persistent' | 'in_memory_session';

export interface MemoryRecord {
  id: string;
  ownerId?: string;
  taskId?: string;
  title: string;
  content: string;
  category: MemoryCategory;
  tags: string[];
  sourceType: MemorySourceType;
  provenance?: string;
  persistenceMode: MemoryPersistenceMode;
  irysTxId?: string;
  createdAt: string;
  updatedAt: string;
}

export type IrysConnectionState =
  | 'not_configured'
  | 'demonstration_mode'
  | 'connecting'
  | 'connected'
  | 'failed';

export interface IrysIntegrationStatus {
  mode: 'live_sdk' | 'demonstration_placeholder';
  connectionState: IrysConnectionState;
  connected: boolean;
  configuredInEnv: boolean;
  sdkPackage: string;
  sdkVersion?: string;
  network: string | null;
  token: string | null;
  walletAddress?: string | null;
  loadedBalanceAtomic?: string | null;
  freeTierLimitBytes?: number;
  hasRpcUrl: boolean;
  hasSigningKey: boolean;
  supportsUpload: boolean;
  supportsRetrieval: boolean;
  uploadCount?: number;
  retrievalCount?: number;
  lastCheckedAt: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
  lastError?: string;
  message: string;
}

export type IrysOperationType =
  | 'health_check'
  | 'prepare_payload'
  | 'upload'
  | 'retrieve'
  | 'upload_stub';

export type IrysLogStatus =
  | 'connected'
  | 'uploaded'
  | 'retrieved'
  | 'demonstration_mode'
  | 'rejected_not_connected'
  | 'failed';

export interface IrysRequestLog {
  id: string;
  ownerId?: string;
  timestamp: string;
  operation: IrysOperationType;
  status: IrysLogStatus;
  detail: string;
  txId?: string;
  gatewayUrl?: string;
  network?: string;
  taskId?: string;
  memoryId?: string;
  payloadPreview?: string;
}

export interface GeminiIntegrationStatus {
  configured: boolean;
  provider: string;
  defaultModel: string;
  lastSuccessAt?: string;
  lastError?: string;
}

export interface StorageCapabilities {
  engine: string;
  persistent: boolean;
  connected: boolean;
  devPreviewAvailable?: boolean;
  projectId?: string;
  databaseId?: string;
  notice: string;
}

export interface SystemStatusResponse {
  appName: string;
  phase: string;
  environment?: string;
  storage: StorageCapabilities;
  gemini: GeminiIntegrationStatus;
  irys: IrysIntegrationStatus;
}

export type DashboardPage =
  | 'overview'
  | 'workspace'
  | 'agents'
  | 'research'
  | 'memory'
  | 'evaluation'
  | 'settings';

export type OperatingMode = 'local' | 'cloud';

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  linkedTaskId?: string;
  usedMemoryIds?: string[];
  verificationLabel?: 'verified_synthesis' | 'generated_response' | 'system_notice';
}

export interface ConversationThread {
  id: string;
  ownerId?: string;
  title: string;
  mode: OperatingMode;
  linkedTaskIds: string[];
  messages: ConversationMessage[];
  createdAt: string;
  updatedAt: string;
}

export type AssistantCommandType =
  | 'run_task'
  | 'navigate'
  | 'search_memory'
  | 'summarize_tasks'
  | 'check_agents'
  | 'export_report'
  | 'delete_memory'
  | 'upload_irys'
  | 'switch_mode'
  | 'help'
  | 'unknown';

export interface AssistantCommandProposal {
  rawInput: string;
  command: AssistantCommandType;
  safeToExecute: boolean;
  requiresConfirmation: boolean;
  confirmationPrompt?: string;
  description: string;
  targetPage?: DashboardPage;
  targetTaskId?: string;
  targetMemoryId?: string;
  searchQuery?: string;
  taskPrompt?: string;
  targetMode?: OperatingMode;
}

export interface HostHardwareTelemetry {
  hostname: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  uptimeSeconds: number;
  cpuCount: number;
  cpuModel: string;
  loadAvg1m: number | null;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
  processRssBytes: number;
  processHeapUsedBytes: number;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  thermalCelsius: number | null;
  unavailableReason: string;
  collectedAt: string;
}

export interface SystemErrorEntry {
  id: string;
  timestamp: string;
  source: 'api' | 'orchestrator' | 'gemini' | 'irys' | 'storage' | 'runtime';
  message: string;
  statusCode?: number;
}

export interface SystemReadinessReport {
  status: 'ready' | 'degraded';
  uptimeSeconds: number;
  startedAt: string;
  activeSseClients: number;
  activeOrchestrations: number;
  recoveredInterruptedTasks: number;
  operatingModeSupport: {
    local: boolean;
    cloud: boolean;
  };
  hardware: HostHardwareTelemetry;
  recentErrors: SystemErrorEntry[];
}

export interface VoiceLanguageOption {
  code: string;
  label: string;
}

export interface BiometricReadinessProfile {
  providerStatus: 'interface_ready_requires_hardware_provider';
  enrolled: boolean;
  consentGranted: boolean;
  consentTimestamp?: string;
  confidenceThreshold: number;
  livenessCheckSupported: boolean;
  rawImagesStored: false;
  failedAttempts: number;
  lockedUntil?: string;
  fallbackMethod: 'google_oauth_or_dev_session';
  lastVerifiedAt?: string;
}

export interface DesktopPreferences {
  launchOnStartup: boolean;
  nativeNotifications: boolean;
  compactTrayMode: boolean;
  windowTitle: string;
}

