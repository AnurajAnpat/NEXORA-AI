import React, { useState } from 'react';
import {
  AlertCircle,
  Bell,
  Camera,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Laptop,
  Lock,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import {
  checkCameraHardwareAvailable,
  enrollBiometricConsent,
  isBiometricLockedOut,
  recordBiometricCheckAttempt,
  revokeBiometricEnrollment,
} from '../services/biometricAuth';
import type { BrowserDeviceTelemetry } from '../services/deviceTelemetry';
import { sendDesktopOrWebNotification } from '../services/desktopBridge';
import type {
  BiometricReadinessProfile,
  DesktopPreferences,
  IrysIntegrationStatus,
  IrysReceipt,
  IrysRequestLog,
  NexusTask,
  OperatingMode,
  SystemReadinessReport,
  SystemStatusResponse,
} from '../shared/types';
import {
  formatIrysStateLabel,
  formatTimestamp,
  getIrysStateColor,
} from './StatusText';

interface SettingsIntegrationsViewProps {
  systemStatus: SystemStatusResponse | null;
  readinessReport: SystemReadinessReport | null;
  browserTelemetry: BrowserDeviceTelemetry | null;
  operatingMode: OperatingMode;
  onChangeOperatingMode: (mode: OperatingMode) => void;
  desktopPrefs: DesktopPreferences;
  onUpdateDesktopPrefs: (prefs: DesktopPreferences) => void;
  isDesktopRuntime: boolean;
  biometricProfile: BiometricReadinessProfile;
  onUpdateBiometricProfile: (profile: BiometricReadinessProfile) => void;
  irysStatus: IrysIntegrationStatus | null;
  irysLogs: IrysRequestLog[];
  tasks: NexusTask[];
  onCheckIrys: () => Promise<void>;
  onPrepareIrysPreview: (taskId: string) => Promise<{
    log: IrysRequestLog;
    envelope: Record<string, unknown>;
  }>;
  onUploadTaskToIrys: (taskId: string) => Promise<{
    receipt: IrysReceipt;
    log: IrysRequestLog;
  }>;
  onRetrieveFromIrys: (txId: string) => Promise<{
    txId: string;
    gatewayUrl: string;
    contentType: string;
    data: unknown;
    log: IrysRequestLog;
  }>;
}

export const SettingsIntegrationsView: React.FC<
  SettingsIntegrationsViewProps
> = ({
  systemStatus,
  readinessReport,
  browserTelemetry,
  operatingMode,
  onChangeOperatingMode,
  desktopPrefs,
  onUpdateDesktopPrefs,
  isDesktopRuntime,
  biometricProfile,
  onUpdateBiometricProfile,
  irysStatus,
  irysLogs,
  tasks,
  onCheckIrys,
  onPrepareIrysPreview,
  onUploadTaskToIrys,
  onRetrieveFromIrys,
}) => {
  const [checking, setChecking] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string>(
    tasks[0]?.id ?? '',
  );
  const [previewJson, setPreviewJson] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [retrieveTxId, setRetrieveTxId] = useState('');
  const [retrieving, setRetrieving] = useState(false);
  const [retrievedResult, setRetrievedResult] = useState<{
    txId: string;
    gatewayUrl: string;
    data: unknown;
  } | null>(null);
  const [retrieveError, setRetrieveError] = useState<string | null>(null);
  const [logOperationFilter, setLogOperationFilter] = useState<
    'all' | 'upload' | 'retrieve' | 'health_check'
  >('all');

  const [biometricNotice, setBiometricNotice] = useState<string | null>(null);
  const [biometricThreshold, setBiometricThreshold] = useState<number>(
    biometricProfile.confidenceThreshold,
  );
  const [cameraStatus, setCameraStatus] = useState<string | null>(null);
  const [notificationResult, setNotificationResult] = useState<string | null>(
    null,
  );

  const filteredLogs =
    logOperationFilter === 'all'
      ? irysLogs
      : irysLogs.filter((l) => l.operation === logOperationFilter);

  const handleCheck = async () => {
    setChecking(true);
    setActionMessage(null);
    setActionError(null);
    try {
      await onCheckIrys();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Irys probe failed.',
      );
    } finally {
      setChecking(false);
    }
  };

  const handlePreview = async () => {
    const targetId = selectedTaskId || tasks[0]?.id;
    if (!targetId) return;
    setActionMessage(null);
    setActionError(null);
    try {
      const res = await onPrepareIrysPreview(targetId);
      setPreviewJson(JSON.stringify(res.envelope, null, 2));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Preview generation failed.',
      );
    }
  };

  const handleUpload = async () => {
    const targetId = selectedTaskId || tasks[0]?.id;
    if (!targetId) return;
    setActionMessage(null);
    setActionError(null);
    if (!consentChecked) {
      setActionError(
        'Confirm consent before uploading this task artifact to Irys.',
      );
      return;
    }
    setUploading(true);
    try {
      const res = await onUploadTaskToIrys(targetId);
      setActionMessage(
        `Uploaded to Irys (${res.receipt.network}). Transaction ID: ${res.receipt.txId}`,
      );
      setRetrieveTxId(res.receipt.txId);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Irys upload failed.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRetrieve = async (e: React.FormEvent) => {
    e.preventDefault();
    setRetrieveError(null);
    setRetrievedResult(null);
    if (!retrieveTxId.trim()) {
      setRetrieveError('Enter an Irys transaction ID to retrieve.');
      return;
    }
    setRetrieving(true);
    try {
      const res = await onRetrieveFromIrys(retrieveTxId.trim());
      setRetrievedResult({
        txId: res.txId,
        gatewayUrl: res.gatewayUrl,
        data: res.data,
      });
    } catch (err) {
      setRetrieveError(
        err instanceof Error ? err.message : 'Gateway retrieval failed.',
      );
    } finally {
      setRetrieving(false);
    }
  };

  const handleCheckCamera = async () => {
    const res = await checkCameraHardwareAvailable();
    setCameraStatus(
      res.supported
        ? 'Camera device detected (no frames captured without explicit consent).'
        : res.reason ?? 'Camera hardware unavailable.',
    );
  };

  const handleTestNotification = async () => {
    const ok = await sendDesktopOrWebNotification(
      'MYRA NEXUS × IRYS',
      'Notification bridge verified for task completion alerts.',
    );
    setNotificationResult(
      ok
        ? 'Notification dispatched.'
        : 'Browser notifications blocked or unsupported in this preview.',
    );
  };

  const stateLabel = checking
    ? 'Connecting'
    : formatIrysStateLabel(irysStatus?.connectionState);
  const stateColor = checking
    ? 'text-zinc-200'
    : getIrysStateColor(irysStatus?.connectionState);

  const freeTierLabel = irysStatus?.freeTierLimitBytes
    ? `${Math.round(irysStatus.freeTierLimitBytes / 1024)} KiB tier / 95 KiB cap`
    : '100 KiB free tier / 95 KiB cap';

  const hardware = readinessReport?.hardware;
  const lockedOut = isBiometricLockedOut(biometricProfile);

  return (
    <div className="space-y-8">
      {/* Phase 8: Operating Modes & Desktop/Device Readiness */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="nexus-surface rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {operatingMode === 'local' ? (
                <Laptop className="h-5 w-5 text-amber-400 shrink-0" />
              ) : (
                <Cloud className="h-5 w-5 text-red-500 shrink-0" />
              )}
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Operating Mode Architecture
                </h2>
                <p className="text-xs text-zinc-400">
                  Explicit isolation between Local Vault and Cloud Sync
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                operatingMode === 'local'
                  ? 'text-amber-400'
                  : 'text-emerald-400'
              }`}
            >
              {operatingMode === 'local' ? 'LOCAL MODE' : 'CLOUD MODE'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onChangeOperatingMode('local')}
              className={`p-3.5 rounded-lg border text-left space-y-1 transition-colors ${
                operatingMode === 'local'
                  ? 'bg-zinc-900 border-amber-500/60 text-white'
                  : 'bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <p className="text-xs font-semibold">Local Mode</p>
              <p className="text-xs text-zinc-500">
                Stores workspace snapshots in browser vault only; zero silent
                uploads to Firestore or Irys.
              </p>
            </button>
            <button
              type="button"
              onClick={() => onChangeOperatingMode('cloud')}
              className={`p-3.5 rounded-lg border text-left space-y-1 transition-colors ${
                operatingMode === 'cloud'
                  ? 'bg-red-950/30 border-red-500/60 text-white'
                  : 'bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <p className="text-xs font-semibold">Cloud Mode</p>
              <p className="text-xs text-zinc-500">
                Uses authenticated Firestore persistence, server-side Gemini
                orchestration, and explicit Irys uploads.
              </p>
            </button>
          </div>

          <p className="text-xs text-zinc-500 leading-relaxed">
            Privacy guarantee: Switching from Local Mode to Cloud Mode never
            silently transfers private local vault records to Firebase
            Firestore without explicit user action.
          </p>
        </section>

        <section className="nexus-surface rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Cpu className="h-5 w-5 text-red-500 shrink-0" />
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Desktop Shell &amp; Hardware Telemetry
                </h2>
                <p className="text-xs text-zinc-400">
                  Tauri v2 wrapper bridge &amp; non-simulated OS sensors
                </p>
              </div>
            </div>
            <span className="text-xs font-mono text-zinc-300 whitespace-nowrap">
              {isDesktopRuntime ? 'Tauri Desktop' : 'Web Browser'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={desktopPrefs.launchOnStartup}
                onChange={(e) =>
                  onUpdateDesktopPrefs({
                    ...desktopPrefs,
                    launchOnStartup: e.target.checked,
                  })
                }
                className="rounded border-zinc-700 bg-[#09090B] text-red-600 focus:ring-red-500"
              />
              <span>Desktop autostart preference</span>
            </label>
            <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={desktopPrefs.nativeNotifications}
                onChange={(e) =>
                  onUpdateDesktopPrefs({
                    ...desktopPrefs,
                    nativeNotifications: e.target.checked,
                  })
                }
                className="rounded border-zinc-700 bg-[#09090B] text-red-600 focus:ring-red-500"
              />
              <span>Task completion notifications</span>
            </label>
          </div>

          <dl className="divide-y divide-zinc-800/80 text-xs">
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-zinc-500">Host CPU / Node</dt>
              <dd className="text-zinc-200 font-mono truncate max-w-xs">
                {hardware
                  ? `${hardware.cpuCount}x ${hardware.platform}/${hardware.arch} (${hardware.nodeVersion})`
                  : 'Loading...'}
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-zinc-500">Host Battery / Thermal</dt>
              <dd className="text-zinc-400">
                Unavailable on this host OS runtime
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-zinc-500">Browser Battery</dt>
              <dd className="text-zinc-300 font-mono">
                {browserTelemetry?.batterySupported &&
                browserTelemetry.batteryLevelPercent !== null
                  ? `${browserTelemetry.batteryLevelPercent}%`
                  : 'Unavailable on this browser'}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleTestNotification}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Test Notification</span>
            </button>
            {notificationResult && (
              <span className="text-xs text-zinc-400">
                {notificationResult}
              </span>
            )}
          </div>
        </section>
      </div>

      {/* Phase 8: Face Authentication Readiness */}
      <section className="nexus-surface rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-zinc-800 pb-4">
          <div className="flex items-start gap-2.5">
            <Lock className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Face Authentication Readiness (Modular Interface)
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Interface &amp; enrollment policy ready — requires OS/hardware
                biometric provider (Windows Hello, Touch ID, WebAuthn) for
                cryptographic verification
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-amber-400 whitespace-nowrap">
            {lockedOut
              ? 'Temporarily Locked'
              : biometricProfile.enrolled
                ? 'Consent Enrolled (Policy Only)'
                : 'Not Enrolled'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-1">
            <p className="text-zinc-500">Raw Image Storage</p>
            <p className="text-emerald-400 font-medium">
              Disabled (Zero raw face images stored)
            </p>
          </div>
          <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-1">
            <p className="text-zinc-500">Confidence Threshold</p>
            <div className="flex items-center gap-2">
              <input
                type="range"
                aria-label="Biometric confidence threshold"
                min={0.7}
                max={0.95}
                step={0.05}
                value={biometricThreshold}
                onChange={(e) =>
                  setBiometricThreshold(Number.parseFloat(e.target.value))
                }
                className="w-24 accent-red-600"
              />
              <span className="font-mono text-zinc-200 tabular-nums">
                {biometricThreshold.toFixed(2)}
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-1">
            <p className="text-zinc-500">Authoritative Fallback</p>
            <p className="text-zinc-200">
              Google Sign-In / Dev Session · Failures:{' '}
              <span className="font-mono tabular-nums">
                {biometricProfile.failedAttempts}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!biometricProfile.enrolled ? (
            <button
              type="button"
              onClick={() => {
                const updated = enrollBiometricConsent(
                  biometricProfile,
                  biometricThreshold,
                );
                onUpdateBiometricProfile(updated);
                setBiometricNotice(
                  'Recorded explicit biometric policy consent locally (no camera frames captured).',
                );
              }}
              className="px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
            >
              Grant Enrollment Consent
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  const res = recordBiometricCheckAttempt(
                    biometricProfile,
                    false,
                  );
                  onUpdateBiometricProfile(res.profile);
                  setBiometricNotice(res.message);
                }}
                className="px-3.5 py-2 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors"
              >
                Test Provider Check
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateBiometricProfile(revokeBiometricEnrollment());
                  setBiometricNotice('Revoked biometric enrollment policy.');
                }}
                className="px-3.5 py-2 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors"
              >
                Revoke &amp; Reset Lockout
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleCheckCamera}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Check Camera Hardware</span>
          </button>
        </div>

        {(biometricNotice || cameraStatus) && (
          <p className="text-xs text-zinc-400">
            {biometricNotice || cameraStatus}
          </p>
        )}
      </section>

      {/* Gemini + Database Separation Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="nexus-surface rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 text-red-500 shrink-0" />
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Google Gemini Integration
                </h2>
                <p className="text-xs text-zinc-400">
                  Server-side reasoning provider (@google/genai)
                </p>
              </div>
            </div>
            {systemStatus?.gemini.configured ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Server Key Ready</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>Key Missing</span>
              </span>
            )}
          </div>

          <dl className="divide-y divide-zinc-800/80 text-xs">
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-zinc-500">SDK Surface</dt>
              <dd className="text-zinc-200 font-mono">
                ai.interactions.create
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-zinc-500">Preserved Model</dt>
              <dd className="text-zinc-200 font-mono">
                {systemStatus?.gemini.defaultModel ?? 'gemini-4-hydrogen'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-zinc-500">Credential Handling</dt>
              <dd className="text-zinc-300">
                Server process.env.GEMINI_API_KEY only
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-zinc-500">Last Successful Call</dt>
              <dd className="text-zinc-400 tabular-nums">
                {formatTimestamp(systemStatus?.gemini.lastSuccessAt)}
              </dd>
            </div>
          </dl>
        </section>

        <section className="nexus-surface rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="h-5 w-5 text-zinc-400 shrink-0" />
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Persistent Database Status
                </h2>
                <p className="text-xs text-zinc-400">
                  Server-side Firestore REST adapter
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                systemStatus?.storage.persistent
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }`}
            >
              {systemStatus?.storage.persistent ? 'Connected' : 'In-Memory'}
            </span>
          </div>

          <dl className="divide-y divide-zinc-800/80 text-xs">
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-zinc-500">Active Engine</dt>
              <dd className="text-zinc-200 font-mono truncate max-w-xs">
                {systemStatus?.storage.engine ?? 'InMemoryRepository'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-zinc-500">Project ID</dt>
              <dd className="text-zinc-300 font-mono">
                {systemStatus?.storage.projectId ?? 'None'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-zinc-500">Database ID</dt>
              <dd className="text-zinc-300 font-mono truncate max-w-xs">
                {systemStatus?.storage.databaseId ?? 'None'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-zinc-500">Runtime Environment</dt>
              <dd className="text-zinc-300 font-mono">
                {systemStatus?.environment ?? 'development'}
              </dd>
            </div>
          </dl>

          <p className="text-xs text-zinc-500 leading-relaxed">
            {systemStatus?.storage.notice}
          </p>
        </section>
      </div>

      {/* Dedicated Irys Integration Module */}
      <section className="nexus-surface rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-zinc-800">
          <div className="flex items-start gap-3">
            <HardDrive className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Irys Integration Module
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Official SDK: <span className="font-mono">@irys/upload</span> +{' '}
                <span className="font-mono">@irys/upload-ethereum</span>{' '}
                {irysStatus?.sdkVersion ? `(${irysStatus.sdkVersion})` : ''} ·
                isolated from Gemini
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCheck}
            disabled={checking}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`}
            />
            <span>Verify Irys Connection</span>
          </button>
        </div>

        {/* Status Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-b border-zinc-800 pb-5 text-xs">
          <div>
            <p className="text-zinc-500">Connection Status</p>
            <p className={`text-sm font-semibold mt-1 ${stateColor}`}>
              {stateLabel}
            </p>
          </div>
          <div>
            <p className="text-zinc-500">Selected Network</p>
            <p className="text-sm font-mono text-zinc-200 mt-1">
              {irysStatus?.network ?? 'Unset'}
            </p>
          </div>
          <div>
            <p className="text-zinc-500">Credentials Config</p>
            <p className="text-sm text-zinc-200 mt-1">
              Key: {irysStatus?.hasSigningKey ? 'Present' : 'Unset'} · RPC:{' '}
              {irysStatus?.hasRpcUrl ? 'Present' : 'Unset'}
            </p>
          </div>
          <div>
            <p className="text-zinc-500">Authenticated Wallet</p>
            <p className="text-sm font-mono text-zinc-300 mt-1 truncate">
              {irysStatus?.walletAddress ?? 'Not authenticated'}
            </p>
          </div>
          <div>
            <p className="text-zinc-500">Loaded Balance (Atomic)</p>
            <p className="text-xs font-mono text-zinc-300 mt-1 tabular-nums">
              {irysStatus?.loadedBalanceAtomic ?? 'Not connected'}
            </p>
          </div>
          <div>
            <p className="text-zinc-500">Free-Tier &amp; Payload Guard</p>
            <p className="text-xs font-mono text-zinc-300 mt-1">
              {freeTierLabel}
            </p>
          </div>
          <div>
            <p className="text-zinc-500">Recorded Operations</p>
            <p className="text-xs text-zinc-300 mt-1 tabular-nums">
              Uploads: {irysStatus?.uploadCount ?? 0} · Retrievals:{' '}
              {irysStatus?.retrievalCount ?? 0}
            </p>
          </div>
          <div>
            <p className="text-zinc-500">Last Probe / Success</p>
            <p className="text-xs text-zinc-300 mt-1 tabular-nums">
              {formatTimestamp(irysStatus?.lastCheckedAt)}
            </p>
          </div>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">
          {irysStatus?.message}
        </p>

        {irysStatus?.lastError && (
          <p className="text-xs text-red-400 bg-red-950/30 border border-red-500/30 rounded-lg p-3">
            Last Error: {irysStatus.lastError}
          </p>
        )}

        {/* Artifact Preview & Signed Upload */}
        <div className="space-y-3 pt-2 border-t border-zinc-800/80">
          <h3 className="text-xs font-semibold text-zinc-200">
            Task Artifact Preview &amp; Authenticated Upload
          </h3>
          <div className="flex flex-col sm:flex-row gap-3">
            <select
              aria-label="Select task artifact"
              value={selectedTaskId || tasks[0]?.id || ''}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              disabled={tasks.length === 0}
              className="flex-1 rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs text-zinc-100 disabled:opacity-50 focus:outline-none focus:border-red-500"
            >
              {tasks.length === 0 ? (
                <option value="">
                  Run a task in AI Workspace first to select an artifact
                </option>
              ) : (
                tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.id})
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={tasks.length === 0}
              onClick={handlePreview}
              className="px-4 py-2 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
            >
              Generate Preview JSON
            </button>
            <button
              type="button"
              disabled={tasks.length === 0 || uploading}
              onClick={handleUpload}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>{uploading ? 'Uploading...' : 'Upload to Irys'}</span>
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="rounded border-zinc-700 bg-[#09090B] text-red-600 focus:ring-red-500"
            />
            <span>
              I confirm this sanitized task artifact contains no private secrets
              and consent to uploading it to Irys.
            </span>
          </label>

          {actionMessage && (
            <p className="text-xs text-emerald-400">{actionMessage}</p>
          )}
          {actionError && (
            <p role="alert" className="text-xs text-red-400">
              {actionError}
            </p>
          )}

          {previewJson && (
            <pre className="rounded-lg bg-[#09090B] border border-zinc-800 p-4 text-xs font-mono text-zinc-300 overflow-x-auto max-h-64">
              {previewJson}
            </pre>
          )}
        </div>

        {/* Gateway Retrieval by Transaction ID */}
        <div className="space-y-3 pt-4 border-t border-zinc-800/80">
          <h3 className="text-xs font-semibold text-zinc-200">
            Retrieve Data from Irys Gateway
          </h3>
          <form
            onSubmit={handleRetrieve}
            className="flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              value={retrieveTxId}
              onChange={(e) => setRetrieveTxId(e.target.value)}
              placeholder="Enter Irys transaction ID (16–128 chars)"
              className="flex-1 rounded-lg bg-[#09090B] border border-zinc-800 px-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-red-500"
            />
            <button
              type="submit"
              disabled={retrieving}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-zinc-200 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{retrieving ? 'Retrieving...' : 'Fetch from Gateway'}</span>
            </button>
          </form>

          {retrieveError && (
            <p role="alert" className="text-xs text-red-400">
              {retrieveError}
            </p>
          )}

          {retrievedResult && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-emerald-400">
                <span>Retrieved transaction {retrievedResult.txId}</span>
                <a
                  href={retrievedResult.gatewayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:underline font-mono"
                >
                  <span>{retrievedResult.gatewayUrl}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <pre className="rounded-lg bg-[#09090B] border border-zinc-800 p-4 text-xs font-mono text-zinc-300 overflow-x-auto max-h-64">
                {typeof retrievedResult.data === 'string'
                  ? retrievedResult.data
                  : JSON.stringify(retrievedResult.data, null, 2)}
              </pre>
            </div>
          )}
        </div>

        {/* Request History with Operation Filter */}
        <div className="space-y-3 pt-4 border-t border-zinc-800/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-zinc-200">
              Irys Request History ({filteredLogs.length})
            </h3>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'upload', label: 'Uploads' },
                  { id: 'retrieve', label: 'Retrievals' },
                  { id: 'health_check', label: 'Health Checks' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLogOperationFilter(tab.id)}
                  className={`px-2 py-0.5 text-xs rounded transition-colors ${
                    logOperationFilter === tab.id
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <p className="text-xs text-zinc-500">
              {irysLogs.length === 0
                ? 'No Irys operations recorded yet for this session.'
                : 'No logs match the selected operation filter.'}
            </p>
          ) : (
            <div className="overflow-x-auto border border-zinc-800 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#09090B] border-b border-zinc-800 text-zinc-400">
                    <th className="py-2.5 px-4 font-medium">Operation</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium">Transaction Ref</th>
                    <th className="py-2.5 px-4 font-medium">Detail</th>
                    <th className="py-2.5 px-4 font-medium text-right">
                      Timestamp
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-zinc-900/30">
                      <td className="py-2.5 px-4 font-mono text-zinc-200 whitespace-nowrap">
                        {log.operation}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={
                            log.status === 'uploaded' ||
                            log.status === 'retrieved' ||
                            log.status === 'connected'
                              ? 'text-emerald-400'
                              : log.status === 'failed' ||
                                  log.status === 'rejected_not_connected'
                                ? 'text-red-400'
                                : 'text-amber-400'
                          }
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                        {log.txId ? (
                          <a
                            href={
                              log.gatewayUrl ||
                              `https://gateway.irys.xyz/${log.txId}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-400 hover:underline"
                          >
                            {log.txId.slice(0, 12)}...
                          </a>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-zinc-400">{log.detail}</td>
                      <td className="py-2.5 px-4 text-zinc-500 text-right tabular-nums whitespace-nowrap">
                        {formatTimestamp(log.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
