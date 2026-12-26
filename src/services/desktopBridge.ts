import type { DesktopPreferences } from '../shared/types';

const PREFS_KEY = 'myra_nexus_desktop_prefs_v1';

export function isTauriDesktopRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__,
  );
}

export function getDefaultDesktopPreferences(): DesktopPreferences {
  return {
    launchOnStartup: false,
    nativeNotifications: false,
    compactTrayMode: false,
    windowTitle: 'NEXORA AI',
  };
}

export function loadDesktopPreferences(): DesktopPreferences {
  if (typeof window === 'undefined') return getDefaultDesktopPreferences();
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return getDefaultDesktopPreferences();
    return {
      ...getDefaultDesktopPreferences(),
      ...(JSON.parse(raw) as Partial<DesktopPreferences>),
    };
  } catch {
    return getDefaultDesktopPreferences();
  }
}

export function saveDesktopPreferences(
  prefs: DesktopPreferences,
): DesktopPreferences {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      if (prefs.windowTitle.trim()) {
        document.title = `${prefs.windowTitle.trim()} — Multi-Agent Intelligence Platform`;
      }
    } catch {
      // Ignore storage errors
    }
  }
  return prefs;
}

export async function sendDesktopOrWebNotification(
  title: string,
  body: string,
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission === 'granted') {
    new Notification(title, { body });
    return true;
  }
  if (Notification.permission === 'default') {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      new Notification(title, { body });
      return true;
    }
  }
  return false;
}
