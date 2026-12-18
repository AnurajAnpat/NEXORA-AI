import type {
  ConversationThread,
  MemoryRecord,
  NexusTask,
  OperatingMode,
} from '../shared/types';

const MODE_STORAGE_KEY = 'myra_nexus_operating_mode_v1';
const LOCAL_VAULT_KEY = 'myra_nexus_local_vault_v1';

export interface LocalWorkspaceVault {
  savedAt: string;
  tasks: NexusTask[];
  memories: MemoryRecord[];
  conversations: ConversationThread[];
}

export function getOperatingMode(defaultMode: OperatingMode = 'cloud'): OperatingMode {
  if (typeof window === 'undefined') return defaultMode;
  try {
    const raw = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === 'local' || raw === 'cloud') {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return defaultMode;
}

export function setOperatingMode(mode: OperatingMode): OperatingMode {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage access errors
    }
  }
  return mode;
}

/**
 * Explicit local-only vault used strictly when user selects LOCAL MODE.
 * Never automatically uploaded to Firebase Firestore without explicit user action.
 */
export function saveLocalWorkspaceVault(vault: LocalWorkspaceVault): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_VAULT_KEY, JSON.stringify(vault));
  } catch {
    // Quota or private-mode fallback
  }
}

export function loadLocalWorkspaceVault(): LocalWorkspaceVault | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalWorkspaceVault;
    if (
      parsed &&
      Array.isArray(parsed.tasks) &&
      Array.isArray(parsed.memories) &&
      Array.isArray(parsed.conversations)
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

export function clearLocalWorkspaceVault(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LOCAL_VAULT_KEY);
  } catch {
    // Ignore
  }
}
