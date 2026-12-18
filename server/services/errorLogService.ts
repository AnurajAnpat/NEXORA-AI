import crypto from 'node:crypto';
import type { SystemErrorEntry } from '../../src/shared/types.ts';

const MAX_ERRORS = 50;

function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/0x[0-9a-fA-F]{32,}/g, '[REDACTED_HEX]')
    .slice(0, 400);
}

class ErrorLogService {
  private readonly entries: SystemErrorEntry[] = [];
  readonly startedAt = new Date().toISOString();
  recoveredInterruptedTasks = 0;

  record(
    source: SystemErrorEntry['source'],
    message: string,
    statusCode?: number,
  ): SystemErrorEntry {
    const entry: SystemErrorEntry = {
      id: `err_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      source,
      message: sanitizeErrorMessage(message),
      ...(statusCode !== undefined ? { statusCode } : {}),
    };
    this.entries.unshift(entry);
    if (this.entries.length > MAX_ERRORS) {
      this.entries.length = MAX_ERRORS;
    }
    return entry;
  }

  list(): SystemErrorEntry[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries.length = 0;
  }
}

export const errorLogService = new ErrorLogService();
