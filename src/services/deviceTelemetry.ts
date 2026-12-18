export interface BrowserDeviceTelemetry {
  online: boolean;
  batterySupported: boolean;
  batteryLevelPercent: number | null;
  batteryCharging: boolean | null;
  storageSupported: boolean;
  storageUsageMb: number | null;
  storageQuotaMb: number | null;
  notificationsPermission: string;
  collectedAt: string;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<{
    level: number;
    charging: boolean;
  }>;
}

/**
 * Collects strictly real browser/client telemetry. Never fabricates battery or storage numbers.
 */
export async function collectBrowserDeviceTelemetry(): Promise<BrowserDeviceTelemetry> {
  const collectedAt = new Date().toISOString();
  if (typeof navigator === 'undefined') {
    return {
      online: true,
      batterySupported: false,
      batteryLevelPercent: null,
      batteryCharging: null,
      storageSupported: false,
      storageUsageMb: null,
      storageQuotaMb: null,
      notificationsPermission: 'unavailable',
      collectedAt,
    };
  }

  let batterySupported = false;
  let batteryLevelPercent: number | null = null;
  let batteryCharging: boolean | null = null;

  const nav = navigator as NavigatorWithBattery;
  if (typeof nav.getBattery === 'function') {
    try {
      const bat = await nav.getBattery();
      batterySupported = true;
      batteryLevelPercent = Math.round(bat.level * 100);
      batteryCharging = Boolean(bat.charging);
    } catch {
      batterySupported = false;
    }
  }

  let storageSupported = false;
  let storageUsageMb: number | null = null;
  let storageQuotaMb: number | null = null;
  if (navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      storageSupported = true;
      storageUsageMb =
        typeof est.usage === 'number'
          ? Number((est.usage / (1024 * 1024)).toFixed(2))
          : null;
      storageQuotaMb =
        typeof est.quota === 'number'
          ? Number((est.quota / (1024 * 1024)).toFixed(0))
          : null;
    } catch {
      storageSupported = false;
    }
  }

  const notificationsPermission =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  return {
    online: navigator.onLine,
    batterySupported,
    batteryLevelPercent,
    batteryCharging,
    storageSupported,
    storageUsageMb,
    storageQuotaMb,
    notificationsPermission,
    collectedAt,
  };
}
