import type { BiometricReadinessProfile } from '../shared/types';

const STORAGE_KEY = 'myra_nexus_biometric_readiness_v1';
const MAX_FAILED_ATTEMPTS = 3;
const LOCKOUT_MS = 5 * 60_000;

export function getDefaultBiometricProfile(): BiometricReadinessProfile {
  return {
    providerStatus: 'interface_ready_requires_hardware_provider',
    enrolled: false,
    consentGranted: false,
    confidenceThreshold: 0.85,
    livenessCheckSupported: false,
    rawImagesStored: false,
    failedAttempts: 0,
    fallbackMethod: 'google_oauth_or_dev_session',
  };
}

export function loadBiometricProfile(): BiometricReadinessProfile {
  if (typeof window === 'undefined') return getDefaultBiometricProfile();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultBiometricProfile();
    const parsed = JSON.parse(raw) as Partial<BiometricReadinessProfile>;
    return {
      ...getDefaultBiometricProfile(),
      ...parsed,
      providerStatus: 'interface_ready_requires_hardware_provider',
      rawImagesStored: false,
    };
  } catch {
    return getDefaultBiometricProfile();
  }
}

export function saveBiometricProfile(
  profile: BiometricReadinessProfile,
): BiometricReadinessProfile {
  const normalized: BiometricReadinessProfile = {
    ...profile,
    providerStatus: 'interface_ready_requires_hardware_provider',
    rawImagesStored: false,
    confidenceThreshold: Math.min(0.95, Math.max(0.7, profile.confidenceThreshold)),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage error
    }
  }
  return normalized;
}

export function enrollBiometricConsent(
  current: BiometricReadinessProfile,
  threshold = 0.85,
): BiometricReadinessProfile {
  return saveBiometricProfile({
    ...current,
    consentGranted: true,
    consentTimestamp: new Date().toISOString(),
    enrolled: true,
    confidenceThreshold: threshold,
    failedAttempts: 0,
    lockedUntil: undefined,
  });
}

export function revokeBiometricEnrollment(): BiometricReadinessProfile {
  return saveBiometricProfile(getDefaultBiometricProfile());
}

export function isBiometricLockedOut(
  profile: BiometricReadinessProfile,
  nowMs = Date.now(),
): boolean {
  if (!profile.lockedUntil) return false;
  return new Date(profile.lockedUntil).getTime() > nowMs;
}

export function recordBiometricCheckAttempt(
  profile: BiometricReadinessProfile,
  providerVerified: boolean,
  nowMs = Date.now(),
): {
  profile: BiometricReadinessProfile;
  allowed: boolean;
  message: string;
} {
  if (isBiometricLockedOut(profile, nowMs)) {
    return {
      profile,
      allowed: false,
      message:
        'Biometric check temporarily locked after repeated failures. Use Google Sign-In fallback or reset enrollment.',
    };
  }

  if (!providerVerified) {
    const nextFailures = profile.failedAttempts + 1;
    const lockedUntil =
      nextFailures >= MAX_FAILED_ATTEMPTS
        ? new Date(nowMs + LOCKOUT_MS).toISOString()
        : undefined;
    const updated = saveBiometricProfile({
      ...profile,
      failedAttempts: nextFailures,
      lockedUntil,
    });
    return {
      profile: updated,
      allowed: false,
      message: lockedUntil
        ? 'Maximum failed biometric attempts reached. Locked for 5 minutes; use Google Sign-In fallback.'
        : 'Hardware/OS biometric verification unavailable in web browser sandbox.',
    };
  }

  const updated = saveBiometricProfile({
    ...profile,
    failedAttempts: 0,
    lockedUntil: undefined,
    lastVerifiedAt: new Date(nowMs).toISOString(),
  });
  return {
    profile: updated,
    allowed: true,
    message: 'Biometric readiness interface verified.',
  };
}

export async function checkCameraHardwareAvailable(): Promise<{
  supported: boolean;
  reason?: string;
}> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return {
      supported: false,
      reason: 'MediaDevices API unavailable in this environment.',
    };
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const hasVideo = devices.some((d) => d.kind === 'videoinput');
    return hasVideo
      ? { supported: true }
      : { supported: false, reason: 'No camera device detected.' };
  } catch {
    return {
      supported: false,
      reason: 'Unable to enumerate camera devices.',
    };
  }
}
