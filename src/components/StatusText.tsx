import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  MinusCircle,
} from 'lucide-react';
import type {
  IrysConnectionState,
  QualitativeLevel,
  SourceQualityLevel,
  StageStatus,
  TaskStatus,
  VerificationStatus,
} from '../shared/types';

export const TaskStatusText: React.FC<{ status: TaskStatus | StageStatus }> = ({
  status,
}) => {
  switch (status) {
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Completed</span>
        </span>
      );
    case 'running':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>Running</span>
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 whitespace-nowrap">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Failed</span>
        </span>
      );
    case 'skipped':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 whitespace-nowrap">
          <MinusCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Skipped</span>
        </span>
      );
    case 'cancelled':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
          <MinusCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Cancelled</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 whitespace-nowrap">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Pending</span>
        </span>
      );
  }
};

export const VerificationStatusText: React.FC<{
  status: VerificationStatus;
}> = ({ status }) => {
  if (status === 'verified') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>Verified Fact</span>
      </span>
    );
  }
  if (status === 'requires_verification') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
        <HelpCircle className="h-3.5 w-3.5 shrink-0" />
        <span>Requires Verification</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap">
      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      <span>Unverified Claim</span>
    </span>
  );
};

export function formatIrysStateLabel(state?: IrysConnectionState): string {
  switch (state) {
    case 'connected':
      return 'Connected';
    case 'connecting':
      return 'Connecting';
    case 'failed':
      return 'Failed';
    case 'demonstration_mode':
      return 'Demonstration mode';
    default:
      return 'Not configured';
  }
}

export function getIrysStateColor(state?: IrysConnectionState): string {
  switch (state) {
    case 'connected':
      return 'text-emerald-400';
    case 'connecting':
      return 'text-zinc-200';
    case 'failed':
      return 'text-red-400';
    case 'demonstration_mode':
      return 'text-amber-400';
    default:
      return 'text-zinc-400';
  }
}

export function formatQualitative(level: QualitativeLevel): string {
  if (level === 'high') return 'High';
  if (level === 'moderate') return 'Moderate';
  return 'Low';
}

export function formatSourceQuality(quality: SourceQualityLevel): string {
  if (quality === 'verified_sources') return 'Verified Sources';
  if (quality === 'mixed_unverified') return 'Mixed / Unverified';
  return 'AI Synthesized Only';
}

export function formatTimestamp(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
