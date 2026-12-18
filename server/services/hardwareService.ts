import os from 'node:os';
import type { HostHardwareTelemetry } from '../../src/shared/types.ts';

export function collectHostHardwareTelemetry(): HostHardwareTelemetry {
  const cpus = os.cpus();
  const load = os.loadavg();
  const loadAvg1m =
    Array.isArray(load) && typeof load[0] === 'number' && Number.isFinite(load[0])
      ? Number(load[0].toFixed(2))
      : null;
  const memUsage = process.memoryUsage();

  return {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(os.uptime()),
    cpuCount: cpus.length,
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    loadAvg1m,
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytes: os.freemem(),
    processRssBytes: memUsage.rss,
    processHeapUsedBytes: memUsage.heapUsed,
    // Node.js standard OS APIs do not expose battery or thermal sensors portably; never fabricate.
    batteryPercent: null,
    batteryCharging: null,
    thermalCelsius: null,
    unavailableReason:
      'Battery and thermal sensors are unavailable via standard Node.js runtime APIs on this host.',
    collectedAt: new Date().toISOString(),
  };
}
