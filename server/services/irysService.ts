import { Uploader } from '@irys/upload';
import { Ethereum } from '@irys/upload-ethereum';
import { getIrysConfig } from '../config/env.ts';
import type {
  IIrysLogRepository,
  IMemoryRepository,
  ITaskRepository,
} from '../storage/repositories.ts';
import type {
  IrysIntegrationStatus,
  IrysReceipt,
  IrysRequestLog,
  MemoryRecord,
  NexusTask,
} from '../../src/shared/types.ts';

const MAX_IRYS_PAYLOAD_BYTES = 95 * 1024; // 95 KiB safety bound (< 100 KiB free tier limit)
const FREE_TIER_LIMIT_BYTES = 100 * 1024;
const IRYS_SDK_VERSION = '0.0.15 (@irys/upload-ethereum 0.0.16)';
const IRYS_TIMEOUT_MS = 15_000;
const TX_ID_PATTERN = /^[a-zA-Z0-9_-]{16,128}$/;

export class IrysServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'IrysServiceError';
    this.statusCode = statusCode;
  }
}

/**
 * Preserved Phase 1 interface extended cleanly for Phase 3 & Phase 6 live capabilities.
 */
export interface IIrysIntegrationService {
  getStatus(): IrysIntegrationStatus;
  getDetailedStatus(logRepo: IIrysLogRepository): Promise<IrysIntegrationStatus>;
  runConnectionCheck(logRepo: IIrysLogRepository): Promise<IrysIntegrationStatus>;
  listLogs(logRepo: IIrysLogRepository): Promise<IrysRequestLog[]>;
  preparePayloadPreview(
    task: NexusTask,
    logRepo: IIrysLogRepository,
  ): Promise<{
    log: IrysRequestLog;
    envelope: Record<string, unknown>;
  }>;
  uploadTaskArtifact(
    task: NexusTask,
    logRepo: IIrysLogRepository,
    taskRepo: ITaskRepository,
  ): Promise<{
    receipt: IrysReceipt;
    log: IrysRequestLog;
  }>;
  uploadMemoryArtifact(
    memory: MemoryRecord,
    logRepo: IIrysLogRepository,
    memoryRepo: IMemoryRepository,
  ): Promise<{
    receipt: IrysReceipt;
    log: IrysRequestLog;
  }>;
  retrieveByTxId(
    txId: string,
    logRepo: IIrysLogRepository,
  ): Promise<{
    txId: string;
    gatewayUrl: string;
    contentType: string;
    data: unknown;
    log: IrysRequestLog;
  }>;
  attemptUploadStub(
    label: string,
    logRepo: IIrysLogRepository,
  ): Promise<IrysRequestLog>;
}

function buildSanitizedTaskEnvelope(task: NexusTask): Record<string, unknown> {
  return {
    schemaVersion: 'myra-nexus-irys-v1',
    artifactType: 'nexus_task_bundle',
    taskId: task.id,
    title: task.title,
    status: task.status,
    generatedAt: task.updatedAt,
    aiAttribution: task.providerAttribution,
    modelUsed: task.modelUsed,
    usedMemories: (task.usedMemories ?? []).map((m) => ({
      id: m.id,
      title: m.title,
      category: m.category,
      relevanceScore: m.relevanceScore,
    })),
    researchOverview: task.researchOutput?.overview ?? null,
    researchFindings: task.researchOutput?.findings ?? [],
    analysisSummary: task.analysisOutput?.executiveSummary ?? null,
    evaluationSummary: task.evaluationOutput
      ? {
          completeness: task.evaluationOutput.completeness,
          consistency: task.evaluationOutput.consistency,
          sourceQuality: task.evaluationOutput.sourceQuality,
          recommendation: task.evaluationOutput.recommendation,
        }
      : null,
    finalSynthesis: task.finalSynthesis ?? null,
  };
}

function buildSanitizedMemoryEnvelope(
  memory: MemoryRecord,
): Record<string, unknown> {
  return {
    schemaVersion: 'myra-nexus-irys-v1',
    artifactType: 'memory_record',
    memoryId: memory.id,
    title: memory.title,
    category: memory.category,
    tags: memory.tags,
    content: memory.content,
    sourceType: memory.sourceType,
    createdAt: memory.createdAt,
  };
}

async function enrichStatusFromLogs(
  base: IrysIntegrationStatus,
  logRepo: IIrysLogRepository,
): Promise<IrysIntegrationStatus> {
  const logs = await logRepo.list();
  const uploadCount = logs.filter(
    (l) => l.operation === 'upload' && l.status === 'uploaded',
  ).length;
  const retrievalCount = logs.filter(
    (l) => l.operation === 'retrieve' && l.status === 'retrieved',
  ).length;
  const lastSuccessLog = logs.find(
    (l) =>
      l.status === 'uploaded' ||
      l.status === 'retrieved' ||
      l.status === 'connected',
  );
  const lastFailureLog = logs.find(
    (l) => l.status === 'failed' || l.status === 'rejected_not_connected',
  );

  return {
    ...base,
    uploadCount,
    retrievalCount,
    lastSuccessAt: base.lastSuccessAt ?? lastSuccessLog?.timestamp,
    lastFailureAt: base.lastFailureAt ?? lastFailureLog?.timestamp,
  };
}

/**
 * Fallback Demonstration Adapter when IRYS_PRIVATE_KEY is not configured.
 */
export class IrysPlaceholderAdapter implements IIrysIntegrationService {
  private lastCheckedAt = new Date().toISOString();

  getStatus(): IrysIntegrationStatus {
    const cfg = getIrysConfig();
    const configuredInEnv = Boolean(cfg.privateKeyPresent);
    return {
      mode: 'demonstration_placeholder',
      connectionState: configuredInEnv ? 'not_configured' : 'demonstration_mode',
      connected: false,
      configuredInEnv,
      sdkPackage: '@irys/upload',
      sdkVersion: IRYS_SDK_VERSION,
      network: cfg.network,
      token: cfg.token || (cfg.privateKeyPresent ? 'ethereum' : null),
      walletAddress: null,
      loadedBalanceAtomic: null,
      freeTierLimitBytes: FREE_TIER_LIMIT_BYTES,
      hasRpcUrl: Boolean(cfg.rpcUrl),
      hasSigningKey: cfg.privateKeyPresent,
      supportsUpload: false,
      supportsRetrieval: true,
      lastCheckedAt: this.lastCheckedAt,
      message:
        'Operating in demonstration mode. Configure IRYS_PRIVATE_KEY (and IRYS_RPC_URL for devnet) in Settings > Secrets to enable authenticated uploads.',
    };
  }

  async getDetailedStatus(
    logRepo: IIrysLogRepository,
  ): Promise<IrysIntegrationStatus> {
    return enrichStatusFromLogs(this.getStatus(), logRepo);
  }

  async runConnectionCheck(
    logRepo: IIrysLogRepository,
  ): Promise<IrysIntegrationStatus> {
    this.lastCheckedAt = new Date().toISOString();
    const status = await this.getDetailedStatus(logRepo);
    await logRepo.append({
      operation: 'health_check',
      status: 'demonstration_mode',
      network: status.network ?? undefined,
      detail:
        'Probe confirmed Phase 6 demonstration fallback mode (IRYS_PRIVATE_KEY not configured). No on-chain operations attempted.',
    });
    return status;
  }

  async listLogs(logRepo: IIrysLogRepository): Promise<IrysRequestLog[]> {
    return logRepo.list();
  }

  async preparePayloadPreview(
    task: NexusTask,
    logRepo: IIrysLogRepository,
  ): Promise<{ log: IrysRequestLog; envelope: Record<string, unknown> }> {
    const envelope = buildSanitizedTaskEnvelope(task);
    const previewString = JSON.stringify(envelope, null, 2);
    const log = await logRepo.append({
      operation: 'prepare_payload',
      status: 'demonstration_mode',
      taskId: task.id,
      detail: `Prepared local JSON envelope preview for task "${task.title}" (${Buffer.byteLength(previewString, 'utf8')} bytes). Not uploaded to Irys.`,
      payloadPreview: previewString,
    });
    return { log, envelope };
  }

  async uploadTaskArtifact(
    task: NexusTask,
    logRepo: IIrysLogRepository,
  ): Promise<never> {
    await logRepo.append({
      operation: 'upload',
      status: 'rejected_not_connected',
      taskId: task.id,
      detail: `Task upload "${task.title}" rejected: IRYS_PRIVATE_KEY is not configured on the server.`,
    });
    throw new IrysServiceError(
      'Irys signing credentials (IRYS_PRIVATE_KEY) are not configured on the server. Add them in Settings > Secrets to upload.',
      503,
    );
  }

  async uploadMemoryArtifact(
    memory: MemoryRecord,
    logRepo: IIrysLogRepository,
  ): Promise<never> {
    await logRepo.append({
      operation: 'upload',
      status: 'rejected_not_connected',
      memoryId: memory.id,
      detail: `Memory upload "${memory.title}" rejected: IRYS_PRIVATE_KEY is not configured on the server.`,
    });
    throw new IrysServiceError(
      'Irys signing credentials (IRYS_PRIVATE_KEY) are not configured on the server.',
      503,
    );
  }

  async retrieveByTxId(
    txId: string,
    logRepo: IIrysLogRepository,
  ): Promise<{
    txId: string;
    gatewayUrl: string;
    contentType: string;
    data: unknown;
    log: IrysRequestLog;
  }> {
    return retrieveFromIrysGateway(txId, logRepo);
  }

  async attemptUploadStub(
    label: string,
    logRepo: IIrysLogRepository,
  ): Promise<IrysRequestLog> {
    return logRepo.append({
      operation: 'upload_stub',
      status: 'rejected_not_connected',
      detail: `Upload request for "${label}" rejected because Irys signing credentials are not configured.`,
    });
  }
}

/**
 * Live Official Irys SDK Adapter (@irys/upload + @irys/upload-ethereum)
 */
export class IrysLiveAdapter implements IIrysIntegrationService {
  private lastCheckedAt = new Date().toISOString();
  private lastSuccessAt?: string;
  private lastFailureAt?: string;
  private lastError?: string;
  private connected = false;
  private connecting = false;
  private walletAddress: string | null = null;
  private loadedBalanceAtomic: string | null = null;

  private async buildUploader() {
    const cfg = getIrysConfig();
    const privateKey = process.env.IRYS_PRIVATE_KEY?.trim();
    if (!privateKey) {
      throw new IrysServiceError(
        'IRYS_PRIVATE_KEY is not configured on the server.',
        503,
      );
    }

    const network = (cfg.network || 'devnet').toLowerCase();
    const token = (cfg.token || 'ethereum').toLowerCase();
    if (token !== 'ethereum' && token !== 'eth') {
      throw new IrysServiceError(
        `Configured IRYS_TOKEN "${cfg.token}" is not installed in Phase 3 (installed SDK: @irys/upload-ethereum).`,
        400,
      );
    }

    let builder = Uploader(Ethereum).withWallet(privateKey).timeout(IRYS_TIMEOUT_MS);

    if (network === 'devnet') {
      if (!cfg.rpcUrl) {
        throw new IrysServiceError(
          'IRYS_RPC_URL is required by @irys/upload when targeting the Irys devnet network.',
          400,
        );
      }
      builder = builder.withRpc(cfg.rpcUrl).devnet();
    } else if (network === 'mainnet') {
      builder = builder.mainnet();
      if (cfg.rpcUrl) {
        builder = builder.withRpc(cfg.rpcUrl);
      }
    } else {
      throw new IrysServiceError(
        `Unsupported IRYS_NETWORK "${cfg.network}". Use "devnet" or "mainnet".`,
        400,
      );
    }

    return { uploader: await builder.build(), network, token: 'ethereum' };
  }

  getStatus(): IrysIntegrationStatus {
    const cfg = getIrysConfig();
    const network = (cfg.network || 'devnet').toLowerCase();
    const missingDevnetRpc = network === 'devnet' && !cfg.rpcUrl;

    let connectionState: IrysIntegrationStatus['connectionState'] = 'not_configured';
    if (this.connecting) {
      connectionState = 'connecting';
    } else if (this.connected) {
      connectionState = 'connected';
    } else if (this.lastError) {
      connectionState = 'failed';
    } else if (cfg.privateKeyPresent && !missingDevnetRpc) {
      connectionState = 'not_configured';
    }

    return {
      mode: 'live_sdk',
      connectionState,
      connected: this.connected,
      configuredInEnv: Boolean(cfg.privateKeyPresent && !missingDevnetRpc),
      sdkPackage: '@irys/upload',
      sdkVersion: IRYS_SDK_VERSION,
      network,
      token: cfg.token || 'ethereum',
      walletAddress: this.walletAddress,
      loadedBalanceAtomic: this.loadedBalanceAtomic,
      freeTierLimitBytes: FREE_TIER_LIMIT_BYTES,
      hasRpcUrl: Boolean(cfg.rpcUrl),
      hasSigningKey: cfg.privateKeyPresent,
      supportsUpload: true,
      supportsRetrieval: true,
      lastCheckedAt: this.lastCheckedAt,
      lastSuccessAt: this.lastSuccessAt,
      lastFailureAt: this.lastFailureAt,
      lastError: this.lastError,
      message: this.connected
        ? `Authenticated to Irys (${network}) via @irys/upload.`
        : this.lastError
          ? `Last verification failed: ${this.lastError}`
          : missingDevnetRpc
            ? 'IRYS_PRIVATE_KEY is set, but IRYS_RPC_URL is missing for devnet.'
            : 'Credentials detected. Run connection verification to authenticate the Irys uploader.',
    };
  }

  async getDetailedStatus(
    logRepo: IIrysLogRepository,
  ): Promise<IrysIntegrationStatus> {
    return enrichStatusFromLogs(this.getStatus(), logRepo);
  }

  async runConnectionCheck(
    logRepo: IIrysLogRepository,
  ): Promise<IrysIntegrationStatus> {
    this.connecting = true;
    this.lastCheckedAt = new Date().toISOString();

    try {
      const { uploader, network } = await this.buildUploader();
      const address = uploader.address ?? null;
      const balance = await Promise.race([
        uploader.getLoadedBalance(),
        new Promise<unknown>((_, reject) =>
          setTimeout(
            () => reject(new Error('Irys balance check timed out.')),
            IRYS_TIMEOUT_MS,
          ),
        ),
      ]);

      this.connected = true;
      this.walletAddress = address;
      this.loadedBalanceAtomic = balance != null ? String(balance) : null;
      this.lastSuccessAt = new Date().toISOString();
      this.lastError = undefined;

      await logRepo.append({
        operation: 'health_check',
        status: 'connected',
        network,
        detail: `Authenticated Irys ${network} connection verified for wallet ${address ?? 'unknown'} (loaded balance: ${this.loadedBalanceAtomic ?? '0'} atomic).`,
      });
    } catch (err) {
      this.connected = false;
      this.lastFailureAt = new Date().toISOString();
      this.lastError =
        err instanceof Error ? err.message : 'Irys connection verification failed.';

      await logRepo.append({
        operation: 'health_check',
        status: 'failed',
        network: getIrysConfig().network ?? undefined,
        detail: this.lastError,
      });
    } finally {
      this.connecting = false;
    }

    return this.getDetailedStatus(logRepo);
  }

  async listLogs(logRepo: IIrysLogRepository): Promise<IrysRequestLog[]> {
    return logRepo.list();
  }

  async preparePayloadPreview(
    task: NexusTask,
    logRepo: IIrysLogRepository,
  ): Promise<{ log: IrysRequestLog; envelope: Record<string, unknown> }> {
    const envelope = buildSanitizedTaskEnvelope(task);
    const previewString = JSON.stringify(envelope, null, 2);
    const log = await logRepo.append({
      operation: 'prepare_payload',
      status: this.connected ? 'connected' : 'demonstration_mode',
      taskId: task.id,
      network: getIrysConfig().network ?? undefined,
      detail: `Prepared local JSON artifact (${Buffer.byteLength(previewString, 'utf8')} bytes) for task "${task.title}".`,
      payloadPreview: previewString,
    });
    return { log, envelope };
  }

  private async executeUpload(
    payloadObj: Record<string, unknown>,
    tags: Array<{ name: string; value: string }>,
  ): Promise<{ txId: string; network: string; gatewayUrl: string; byteSize: number }> {
    const rawJson = JSON.stringify(payloadObj);
    const byteSize = Buffer.byteLength(rawJson, 'utf8');
    if (byteSize > MAX_IRYS_PAYLOAD_BYTES) {
      throw new IrysServiceError(
        `Payload (${byteSize} bytes) exceeds the ${MAX_IRYS_PAYLOAD_BYTES} byte limit.`,
        413,
      );
    }

    const { uploader, network } = await this.buildUploader();
    const receipt = await uploader.upload(rawJson, { tags });
    if (!receipt?.id) {
      throw new IrysServiceError(
        'Irys upload completed without returning a transaction ID.',
        502,
      );
    }

    this.connected = true;
    this.walletAddress = uploader.address ?? this.walletAddress;
    this.lastSuccessAt = new Date().toISOString();
    this.lastError = undefined;

    return {
      txId: receipt.id,
      network,
      gatewayUrl: `https://gateway.irys.xyz/${receipt.id}`,
      byteSize,
    };
  }

  async uploadTaskArtifact(
    task: NexusTask,
    logRepo: IIrysLogRepository,
    taskRepo: ITaskRepository,
  ): Promise<{ receipt: IrysReceipt; log: IrysRequestLog }> {
    const envelope = buildSanitizedTaskEnvelope(task);
    try {
      const uploaded = await this.executeUpload(envelope, [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'App-Name', value: 'MYRA-NEXUS-IRYS' },
        { name: 'Artifact-Type', value: 'nexus-task' },
        { name: 'Task-Id', value: task.id },
      ]);

      const receipt: IrysReceipt = {
        txId: uploaded.txId,
        network: uploaded.network,
        gatewayUrl: uploaded.gatewayUrl,
        uploadedAt: new Date().toISOString(),
        status: 'uploaded',
        byteSize: uploaded.byteSize,
      };

      await taskRepo.attachIrysReceipt(task.id, receipt);

      const log = await logRepo.append({
        operation: 'upload',
        status: 'uploaded',
        txId: receipt.txId,
        gatewayUrl: receipt.gatewayUrl,
        network: receipt.network,
        taskId: task.id,
        detail: `Uploaded task "${task.title}" (${receipt.byteSize} bytes) to Irys ${receipt.network}. Tx: ${receipt.txId}`,
      });

      return { receipt, log };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Irys task upload failed.';
      this.lastFailureAt = new Date().toISOString();
      this.lastError = msg;
      await logRepo.append({
        operation: 'upload',
        status: 'failed',
        taskId: task.id,
        network: getIrysConfig().network ?? undefined,
        detail: `Task upload failed: ${msg}`,
      });
      throw err instanceof IrysServiceError ? err : new IrysServiceError(msg, 502);
    }
  }

  async uploadMemoryArtifact(
    memory: MemoryRecord,
    logRepo: IIrysLogRepository,
    memoryRepo: IMemoryRepository,
  ): Promise<{ receipt: IrysReceipt; log: IrysRequestLog }> {
    const envelope = buildSanitizedMemoryEnvelope(memory);
    try {
      const uploaded = await this.executeUpload(envelope, [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'App-Name', value: 'MYRA-NEXUS-IRYS' },
        { name: 'Artifact-Type', value: 'memory-record' },
        { name: 'Memory-Id', value: memory.id },
      ]);

      const receipt: IrysReceipt = {
        txId: uploaded.txId,
        network: uploaded.network,
        gatewayUrl: uploaded.gatewayUrl,
        uploadedAt: new Date().toISOString(),
        status: 'uploaded',
        byteSize: uploaded.byteSize,
      };

      await memoryRepo.update(memory.id, { irysTxId: receipt.txId });

      const log = await logRepo.append({
        operation: 'upload',
        status: 'uploaded',
        txId: receipt.txId,
        gatewayUrl: receipt.gatewayUrl,
        network: receipt.network,
        memoryId: memory.id,
        detail: `Uploaded memory "${memory.title}" (${receipt.byteSize} bytes) to Irys ${receipt.network}. Tx: ${receipt.txId}`,
      });

      return { receipt, log };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Irys memory upload failed.';
      this.lastFailureAt = new Date().toISOString();
      this.lastError = msg;
      await logRepo.append({
        operation: 'upload',
        status: 'failed',
        memoryId: memory.id,
        network: getIrysConfig().network ?? undefined,
        detail: `Memory upload failed: ${msg}`,
      });
      throw err instanceof IrysServiceError ? err : new IrysServiceError(msg, 502);
    }
  }

  async retrieveByTxId(
    txId: string,
    logRepo: IIrysLogRepository,
  ): Promise<{
    txId: string;
    gatewayUrl: string;
    contentType: string;
    data: unknown;
    log: IrysRequestLog;
  }> {
    return retrieveFromIrysGateway(txId, logRepo);
  }

  async attemptUploadStub(
    label: string,
    logRepo: IIrysLogRepository,
  ): Promise<IrysRequestLog> {
    return logRepo.append({
      operation: 'upload_stub',
      status: 'demonstration_mode',
      network: getIrysConfig().network ?? undefined,
      detail: `Guardrail check executed for "${label}". Use real task/memory upload actions to submit signed payloads.`,
    });
  }
}

async function retrieveFromIrysGateway(
  rawTxId: string,
  logRepo: IIrysLogRepository,
): Promise<{
  txId: string;
  gatewayUrl: string;
  contentType: string;
  data: unknown;
  log: IrysRequestLog;
}> {
  const txId = rawTxId.trim();
  if (!TX_ID_PATTERN.test(txId)) {
    throw new IrysServiceError(
      'Invalid Irys transaction ID format (must be 16–128 alphanumeric, underscore, or hyphen characters).',
      400,
    );
  }

  const gatewayUrl = `https://gateway.irys.xyz/${txId}`;
  try {
    const res = await fetch(gatewayUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new IrysServiceError(
        `Irys gateway returned HTTP ${res.status} for transaction ${txId}.`,
        res.status === 404 ? 404 : 502,
      );
    }

    const contentType = res.headers.get('content-type') || 'text/plain';
    const text = await res.text();
    let parsed: unknown = text;
    if (contentType.includes('application/json') || text.startsWith('{')) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    const log = await logRepo.append({
      operation: 'retrieve',
      status: 'retrieved',
      txId,
      gatewayUrl,
      detail: `Retrieved ${Buffer.byteLength(text, 'utf8')} bytes from Irys gateway for transaction ${txId}.`,
    });

    return { txId, gatewayUrl, contentType, data: parsed, log };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Failed to retrieve from Irys gateway.';
    await logRepo.append({
      operation: 'retrieve',
      status: 'failed',
      txId,
      gatewayUrl,
      detail: `Gateway retrieval failed for ${txId}: ${msg}`,
    });
    throw err instanceof IrysServiceError ? err : new IrysServiceError(msg, 502);
  }
}

const placeholderAdapter = new IrysPlaceholderAdapter();
const liveAdapter = new IrysLiveAdapter();

export function getIrysService(): IIrysIntegrationService {
  const cfg = getIrysConfig();
  if (cfg.privateKeyPresent) {
    return liveAdapter;
  }
  return placeholderAdapter;
}
