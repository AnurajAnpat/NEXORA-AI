import { GoogleGenAI } from '@google/genai';
import { getGeminiConfig } from '../config/env.ts';
import type {
  AnalysisOutput,
  BlackboardEntry,
  EvaluationOutput,
  GeminiIntegrationStatus,
  MemoryRecord,
  ResearchOutput,
} from '../../src/shared/types.ts';

const GEMINI_STAGE_TIMEOUT_MS = 35_000;

class GeminiServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

export class TaskCancelledError extends Error {
  statusCode = 499;

  constructor(message = 'Task execution cancelled by user.') {
    super(message);
    this.name = 'TaskCancelledError';
  }
}

class GeminiService {
  private lastSuccessAt?: string;
  private lastError?: string;

  private getClient(): { client: GoogleGenAI; model: string } {
    const config = getGeminiConfig();
    if (!config.apiKey || config.apiKey === 'MY_GEMINI_API_KEY') {
      throw new GeminiServiceError(
        'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets to run Gemini-powered agent tasks.',
        503,
      );
    }

    const client = new GoogleGenAI({
      apiKey: config.apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    return { client, model: config.defaultModel };
  }

  getStatus(): GeminiIntegrationStatus {
    const config = getGeminiConfig();
    const configured = Boolean(
      config.apiKey && config.apiKey !== 'MY_GEMINI_API_KEY',
    );
    return {
      configured,
      provider: 'Google Gemini API (@google/genai Interactions API)',
      defaultModel: config.defaultModel,
      lastSuccessAt: this.lastSuccessAt,
      lastError: this.lastError,
    };
  }

  private formatContextMemories(memories: MemoryRecord[]): string {
    if (memories.length === 0) {
      return 'No prior memory records attached.';
    }
    return memories
      .map(
        (m, idx) =>
          `[Memory ${idx + 1}: ${m.title} (${m.category})]\n${m.content}`,
      )
      .join('\n\n');
  }

  private formatBlackboardContext(entries: BlackboardEntry[]): string {
    if (entries.length === 0) {
      return 'Blackboard has no prior entries.';
    }
    return entries
      .slice(-12)
      .map(
        (e) =>
          `[v${e.version} | ${e.kind} | ${e.ownerAgentName} | ${e.timestamp}] ${e.title}: ${e.summary}`,
      )
      .join('\n');
  }

  private async executeStructuredInteraction<T>(params: {
    systemInstruction: string;
    input: string;
    schema: Record<string, unknown>;
    signal?: AbortSignal;
  }): Promise<T> {
    if (params.signal?.aborted) {
      throw new TaskCancelledError();
    }

    const { client, model } = this.getClient();
    const maxAttempts = 2;
    let lastErr: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (params.signal?.aborted) {
        throw new TaskCancelledError();
      }

      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          const timer = setTimeout(
            () =>
              reject(
                new GeminiServiceError(
                  `Gemini interaction timed out after ${GEMINI_STAGE_TIMEOUT_MS / 1000}s.`,
                  504,
                ),
              ),
            GEMINI_STAGE_TIMEOUT_MS,
          );
          params.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new TaskCancelledError());
            },
            { once: true },
          );
        });

        const interactionPromise = client.interactions.create({
          model,
          system_instruction: params.systemInstruction,
          input: params.input,
          store: false,
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
        });

        const interaction = await Promise.race([interactionPromise, timeoutPromise]);

        if (params.signal?.aborted) {
          throw new TaskCancelledError();
        }

        const rawText = interaction.output_text?.trim();
        if (!rawText) {
          throw new GeminiServiceError(
            'Gemini returned an empty response body for this stage.',
            502,
          );
        }

        const parsed = JSON.parse(rawText) as T;
        this.lastSuccessAt = new Date().toISOString();
        this.lastError = undefined;
        return parsed;
      } catch (err) {
        if (err instanceof TaskCancelledError) {
          throw err;
        }
        lastErr = err;
        const message = err instanceof Error ? err.message : String(err);
        const isTransient =
          message.includes('503') ||
          message.includes('500') ||
          message.includes('UNAVAILABLE') ||
          message.includes('ECONNRESET');

        if (attempt < maxAttempts && isTransient) {
          await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
          continue;
        }
        break;
      }
    }

    const mapped = this.mapError(lastErr);
    this.lastError = mapped.message;
    throw mapped;
  }

  private mapError(err: unknown): GeminiServiceError {
    if (err instanceof GeminiServiceError) {
      return err;
    }

    const rawMessage = err instanceof Error ? err.message : String(err);

    if (
      rawMessage.includes('API_KEY_INVALID') ||
      rawMessage.includes('PERMISSION_DENIED') ||
      rawMessage.includes('403')
    ) {
      return new GeminiServiceError(
        'Gemini API authentication failed. Please verify GEMINI_API_KEY in Settings > Secrets.',
        403,
      );
    }

    if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
      return new GeminiServiceError(
        'Gemini API rate limit or quota reached (429). Retry shortly or review your quota in Settings > Secrets.',
        429,
      );
    }

    if (rawMessage.includes('NOT_FOUND') || rawMessage.includes('404')) {
      return new GeminiServiceError(
        'Configured Gemini model endpoint was not found (404). Verify model availability.',
        404,
      );
    }

    return new GeminiServiceError(
      `Gemini orchestration error: ${rawMessage}`,
      502,
    );
  }

  /**
   * Decomposes complex prompts into 2 focused parallel research questions deterministically
   * when compound clauses exist, avoiding wasted Gemini round-trips on simple queries.
   */
  planResearchSubtasks(prompt: string): Array<{ id: string; question: string }> {
    const normalized = prompt.trim();
    const parts = normalized
      .split(/\b(?:and also|additionally|versus|vs\.?|comparing)\b|;|(?<=[.?])\s+(?=[A-Z])/i)
      .map((p) => p.trim())
      .filter((p) => p.length >= 18);

    if (parts.length >= 2) {
      return [
        { id: 'subtask_1', question: parts[0] },
        { id: 'subtask_2', question: parts.slice(1).join(' ').slice(0, 1200) },
      ];
    }

    if (normalized.length > 140) {
      return [
        {
          id: 'subtask_1',
          question: `Core technical facts, verified evidence, and established mechanisms for: ${normalized}`,
        },
        {
          id: 'subtask_2',
          question: `Trade-offs, conflicting viewpoints, unverified assumptions, and knowledge gaps for: ${normalized}`,
        },
      ];
    }

    return [{ id: 'subtask_1', question: normalized }];
  }

  async runResearchAgent(
    prompt: string,
    memories: MemoryRecord[],
    options?: {
      subtaskLabel?: string;
      blackboardEntries?: BlackboardEntry[];
      revisionCritique?: string;
      signal?: AbortSignal;
    },
  ): Promise<ResearchOutput> {
    const contextBlock = this.formatContextMemories(memories);
    const blackboardBlock = this.formatBlackboardContext(
      options?.blackboardEntries ?? [],
    );

    const schema = {
      type: 'object',
      properties: {
        overview: {
          type: 'string',
          description:
            'Concise research briefing addressing the prompt with disciplined epistemic clarity.',
        },
        findings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              claim: {
                type: 'string',
                description: 'Specific factual or analytical statement.',
              },
              verificationStatus: {
                type: 'string',
                enum: ['verified', 'unverified', 'requires_verification'],
              },
              sourceContext: {
                type: 'string',
                description:
                  'Basis for the claim (attached memory ID, established specification, or AI synthesis without live web access).',
              },
              notes: {
                type: 'string',
                description: 'Caveat or verification guidance.',
              },
            },
            required: [
              'id',
              'claim',
              'verificationStatus',
              'sourceContext',
              'notes',
            ],
          },
        },
        conflictingEvidence: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Any competing interpretations, tensions, or contradictions discovered across sources/memories.',
        },
        knowledgeGaps: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Explicit missing primary evidence or external live data unavailable here.',
        },
      },
      required: ['overview', 'findings', 'conflictingEvidence', 'knowledgeGaps'],
    };

    const critiqueSection = options?.revisionCritique
      ? `\n\nEvaluation Agent Revision Feedback (MUST ADDRESS):\n${options.revisionCritique}`
      : '';

    const retrievedAt = new Date().toISOString();
    const result = await this.executeStructuredInteraction<ResearchOutput>({
      systemInstruction:
        'You are the MYRA NEXUS Research Agent powered by Google Gemini. ' +
        'Organize structured research findings for the assigned research query. ' +
        'CRITICAL EPISTEMIC RULE: You do NOT have live web search or live external index access in this runtime. ' +
        'Never fabricate URLs, fake citations, or fake metrics. Explicitly separate well-established facts ("verified") ' +
        'from unverified assumptions ("unverified") and claims needing external lookup ("requires_verification"). ' +
        'Surface any conflicting evidence explicitly and state when live information is unavailable. ' +
        'Produce 3 to 5 concise findings and 2 to 3 concrete knowledge gaps.',
      input:
        `${options?.subtaskLabel ? `Subtask Scope: ${options.subtaskLabel}\n` : ''}` +
        `Research Query:\n${prompt}\n\nAttached Persistent Memories:\n${contextBlock}\n\n` +
        `Shared Blackboard Context:\n${blackboardBlock}${critiqueSection}`,
      schema,
      signal: options?.signal,
    });

    return {
      overview: result.overview,
      findings: (result.findings ?? []).map((item, idx) => ({
        ...item,
        id: item.id || `finding_${idx + 1}`,
        retrievedAt,
      })),
      conflictingEvidence: result.conflictingEvidence ?? [],
      knowledgeGaps: result.knowledgeGaps ?? [],
      liveWebUnavailableNotice:
        'Live internet retrieval is not enabled in this runtime; findings rely on attached persistent memory records and Gemini synthesis.',
    };
  }

  async runAnalysisAgent(
    prompt: string,
    research: ResearchOutput,
    options?: {
      blackboardEntries?: BlackboardEntry[];
      revisionCritique?: string;
      signal?: AbortSignal;
    },
  ): Promise<AnalysisOutput> {
    const blackboardBlock = this.formatBlackboardContext(
      options?.blackboardEntries ?? [],
    );

    const schema = {
      type: 'object',
      properties: {
        executiveSummary: { type: 'string' },
        comparisons: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              dimension: { type: 'string' },
              observation: { type: 'string' },
              implication: { type: 'string' },
            },
            required: ['dimension', 'observation', 'implication'],
          },
        },
        patterns: { type: 'array', items: { type: 'string' } },
        trends: { type: 'array', items: { type: 'string' } },
        opportunities: { type: 'array', items: { type: 'string' } },
        risks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              risk: { type: 'string' },
              severity: { type: 'string', enum: ['high', 'medium', 'low'] },
              mitigation: { type: 'string' },
            },
            required: ['risk', 'severity', 'mitigation'],
          },
        },
        calculations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              inputs: { type: 'string' },
              method: { type: 'string' },
              output: { type: 'string' },
            },
            required: ['label', 'inputs', 'method', 'output'],
          },
        },
        consistencyNotes: { type: 'array', items: { type: 'string' } },
        limitations: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'executiveSummary',
        'comparisons',
        'patterns',
        'trends',
        'opportunities',
        'risks',
        'calculations',
        'consistencyNotes',
        'limitations',
      ],
    };

    const critiqueSection = options?.revisionCritique
      ? `\n\nEvaluation Agent Revision Feedback (MUST ADDRESS):\n${options.revisionCritique}`
      : '';

    return this.executeStructuredInteraction<AnalysisOutput>({
      systemInstruction:
        'You are the MYRA NEXUS Analysis Agent powered by Google Gemini. ' +
        'Perform multi-source analysis over the Blackboard research findings: compare trade-offs, surface patterns & trends, ' +
        'identify opportunities and concrete risks (high/medium/low with mitigations), check logical consistency, and document ' +
        'evidence-backed conclusions and limitations. If quantitative calculations or estimates are included, preserve inputs, method, and output; ' +
        'if no quantitative inputs exist, return an empty calculations array rather than inventing data.',
      input:
        `Original User Request:\n${prompt}\n\nResearch Findings JSON:\n${JSON.stringify(
          research,
          null,
          2,
        )}\n\nBlackboard Context:\n${blackboardBlock}${critiqueSection}`,
      schema,
      signal: options?.signal,
    });
  }

  async runEvaluationAgent(
    prompt: string,
    research: ResearchOutput,
    analysis: AnalysisOutput,
    options?: {
      blackboardEntries?: BlackboardEntry[];
      canRequestRevision?: boolean;
      signal?: AbortSignal;
    },
  ): Promise<EvaluationOutput> {
    const blackboardBlock = this.formatBlackboardContext(
      options?.blackboardEntries ?? [],
    );

    const schema = {
      type: 'object',
      properties: {
        passed: {
          type: 'boolean',
          description:
            'True if research completeness, logical consistency, and epistemic rigor are sufficient; false only if a concrete revision by research or analysis is clearly needed.',
        },
        revisionTargetAgent: {
          type: 'string',
          enum: ['agent_research', 'agent_analysis', 'none'],
        },
        completeness: { type: 'string', enum: ['high', 'moderate', 'low'] },
        consistency: { type: 'string', enum: ['high', 'moderate', 'low'] },
        sourceQuality: {
          type: 'string',
          enum: ['verified_sources', 'mixed_unverified', 'ai_synthesized_only'],
        },
        assessmentSummary: { type: 'string' },
        unsupportedClaims: { type: 'array', items: { type: 'string' } },
        contradictions: { type: 'array', items: { type: 'string' } },
        missingInformation: { type: 'array', items: { type: 'string' } },
        strengths: { type: 'array', items: { type: 'string' } },
        limitations: { type: 'array', items: { type: 'string' } },
        recommendation: { type: 'string' },
      },
      required: [
        'passed',
        'revisionTargetAgent',
        'completeness',
        'consistency',
        'sourceQuality',
        'assessmentSummary',
        'unsupportedClaims',
        'contradictions',
        'missingInformation',
        'strengths',
        'limitations',
        'recommendation',
      ],
    };

    const result = await this.executeStructuredInteraction<EvaluationOutput>({
      systemInstruction:
        'You are the MYRA NEXUS Evaluation Agent powered by Google Gemini. ' +
        'Critically audit Research and Analysis outputs for completeness, evidence quality, source reliability, logical consistency, ' +
        'unsupported claims, contradictions, and missing information. ' +
        (options?.canRequestRevision
          ? 'If major unsupported claims, missing requested scope, or logical contradictions remain, set passed=false and choose revisionTargetAgent ("agent_research" or "agent_analysis"). Otherwise set passed=true and revisionTargetAgent="none". '
          : 'This is a final evaluation pass; set passed=true and revisionTargetAgent="none" while candidly listing remaining limitations. ') +
        'Remember this runtime has no live web search, so classify sourceQuality honestly.',
      input:
        `User Request:\n${prompt}\n\nResearch Output:\n${JSON.stringify(
          research,
          null,
          2,
        )}\n\nAnalysis Output:\n${JSON.stringify(
          analysis,
          null,
          2,
        )}\n\nBlackboard History:\n${blackboardBlock}`,
      schema,
      signal: options?.signal,
    });

    if (!options?.canRequestRevision) {
      return { ...result, passed: true, revisionTargetAgent: 'none' };
    }
    return result;
  }
}

export const geminiService = new GeminiService();
export { GeminiServiceError };
