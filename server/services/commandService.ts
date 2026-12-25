import type {
  AssistantCommandProposal,
  DashboardPage,
} from '../../src/shared/types.ts';

const UNSAFE_SHELL_PATTERNS = [
  /(?:^|\s)(?:rm\s+-rf|sudo|chmod|chown|curl|wget|bash|sh\s+-c|powershell|cmd\.exe|eval\(|exec\()/i,
  /`[^`]+`|\$\([^)]+\)/,
];

const PAGE_SYNONYMS: Array<{ page: DashboardPage; terms: string[] }> = [
  { page: 'overview', terms: ['overview', 'dashboard', 'home', 'telemetry', 'health'] },
  { page: 'workspace', terms: ['workspace', 'nexus', 'chat', 'assistant'] },
  { page: 'agents', terms: ['agents', 'agent status', 'agent management'] },
  { page: 'research', terms: ['research', 'analysis', 'findings'] },
  { page: 'memory', terms: ['memory', 'memories', 'knowledge'] },
  { page: 'evaluation', terms: ['evaluation', 'history', 'audit'] },
  { page: 'settings', terms: ['settings', 'integrations', 'irys', 'biometric', 'mode'] },
];

export function interpretAssistantCommand(
  rawInput: string,
): AssistantCommandProposal {
  const input = rawInput.trim();
  const lower = input.toLowerCase();

  if (!input) {
    return {
      rawInput,
      command: 'help',
      safeToExecute: true,
      requiresConfirmation: false,
      description: 'Show supported NEXORA AI assistant commands.',
    };
  }

  for (const pattern of UNSAFE_SHELL_PATTERNS) {
    if (pattern.test(input)) {
      return {
        rawInput: input,
        command: 'unknown',
        safeToExecute: false,
        requiresConfirmation: false,
        description:
          'Rejected: Arbitrary shell execution or code evaluation is strictly prohibited by NEXORA AI safety policy.',
      };
    }
  }

  // Help
  if (lower === 'help' || lower === '/help' || lower === 'commands') {
    return {
      rawInput: input,
      command: 'help',
      safeToExecute: true,
      requiresConfirmation: false,
      description: 'List available safe assistant commands.',
    };
  }

  // Consequential: Delete memory
  const deleteMatch = input.match(
    /^(?:\/)?delete\s+memory\s+([a-zA-Z0-9_-]{3,128})$/i,
  );
  if (deleteMatch) {
    return {
      rawInput: input,
      command: 'delete_memory',
      safeToExecute: true,
      requiresConfirmation: true,
      targetMemoryId: deleteMatch[1],
      confirmationPrompt: `Permanently delete memory record "${deleteMatch[1]}"? This cannot be undone.`,
      description: `Delete memory record ${deleteMatch[1]} (requires confirmation).`,
    };
  }

  // Consequential: Upload to Irys
  const irysUploadMatch = input.match(
    /^(?:\/)?upload\s+(?:task\s+)?([a-zA-Z0-9_-]{3,128})?\s*(?:to\s+irys)?$/i,
  );
  if (
    lower.startsWith('upload') &&
    lower.includes('irys')
  ) {
    const idToken = irysUploadMatch?.[1];
    return {
      rawInput: input,
      command: 'upload_irys',
      safeToExecute: true,
      requiresConfirmation: true,
      ...(idToken ? { targetTaskId: idToken } : {}),
      confirmationPrompt: idToken
        ? `Confirm uploading sanitized artifact "${idToken}" to Irys permanent datachain?`
        : 'Confirm uploading the currently selected task artifact to Irys permanent datachain?',
      description: idToken
        ? `Upload task ${idToken} to Irys (requires confirmation).`
        : 'Upload active task to Irys (requires confirmation).',
    };
  }

  // Operating mode switch
  const modeMatch = input.match(
    /^(?:\/)?(?:switch|set)\s+mode\s+(?:to\s+)?(local|cloud)$/i,
  );
  if (modeMatch) {
    const targetMode = modeMatch[1].toLowerCase() as 'local' | 'cloud';
    return {
      rawInput: input,
      command: 'switch_mode',
      safeToExecute: true,
      requiresConfirmation: targetMode === 'cloud',
      targetMode,
      ...(targetMode === 'cloud'
        ? {
            confirmationPrompt:
              'Switch NEXORA AI operating mode to Cloud Mode? Local-only cached items remain isolated until you explicitly sync them.',
          }
        : {}),
      description: `Switch operating mode to ${targetMode.toUpperCase()} MODE.`,
    };
  }

  // Check agent status
  if (
    lower === 'check agents' ||
    lower === '/agents' ||
    lower.includes('agent status')
  ) {
    return {
      rawInput: input,
      command: 'check_agents',
      safeToExecute: true,
      requiresConfirmation: false,
      targetPage: 'agents',
      description: 'Inspect live status of registered NEXUS agents.',
    };
  }

  // Summarize previous tasks
  if (
    lower.startsWith('summarize') ||
    lower === '/summary' ||
    lower.includes('previous tasks')
  ) {
    return {
      rawInput: input,
      command: 'summarize_tasks',
      safeToExecute: true,
      requiresConfirmation: false,
      description: 'Generate an inline summary of recent orchestrated tasks.',
    };
  }

  // Export report
  if (lower.startsWith('export') || lower === '/export') {
    return {
      rawInput: input,
      command: 'export_report',
      safeToExecute: true,
      requiresConfirmation: false,
      description: 'Export the active task report as Markdown.',
    };
  }

  // Search saved memories
  const searchMatch = input.match(
    /^(?:\/)?(?:search\s+memor(?:y|ies)|find\s+memor(?:y|ies)|memory\s+search)\s+(.+)$/i,
  );
  if (searchMatch) {
    return {
      rawInput: input,
      command: 'search_memory',
      safeToExecute: true,
      requiresConfirmation: false,
      searchQuery: searchMatch[1].trim().slice(0, 200),
      targetPage: 'memory',
      description: `Search saved memories for "${searchMatch[1].trim()}".`,
    };
  }

  // Open dashboard section
  if (
    lower.startsWith('open ') ||
    lower.startsWith('go to ') ||
    lower.startsWith('/open ')
  ) {
    const targetPhrase = lower.replace(/^\/?(?:open|go to)\s+/i, '').trim();
    const matched = PAGE_SYNONYMS.find((entry) =>
      entry.terms.some((term) => targetPhrase.includes(term)),
    );
    if (matched) {
      return {
        rawInput: input,
        command: 'navigate',
        safeToExecute: true,
        requiresConfirmation: false,
        targetPage: matched.page,
        description: `Navigate to ${matched.page} module.`,
      };
    }
  }

  // Start a research / analysis task
  const taskMatch = input.match(
    /^(?:\/)?(?:run|research|analyze|investigate|task)\s+(.+)$/i,
  );
  if (taskMatch && taskMatch[1].trim().length >= 10) {
    return {
      rawInput: input,
      command: 'run_task',
      safeToExecute: true,
      requiresConfirmation: false,
      taskPrompt: taskMatch[1].trim().slice(0, 4000),
      description: `Start multi-agent research orchestration: "${taskMatch[1].trim().slice(0, 80)}"`,
    };
  }

  // Natural language prompt fallback (treat >=10 char conversational request as run_task proposal or chat turn)
  if (input.length >= 10) {
    return {
      rawInput: input,
      command: 'run_task',
      safeToExecute: true,
      requiresConfirmation: false,
      taskPrompt: input.slice(0, 4000),
      description: 'Run prompt through NEXUS multi-agent orchestrator.',
    };
  }

  return {
    rawInput: input,
    command: 'unknown',
    safeToExecute: false,
    requiresConfirmation: false,
    description:
      'Command not recognized. Type "help" to view safe NEXORA AI assistant commands.',
  };
}
