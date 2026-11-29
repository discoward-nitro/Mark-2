/**
 * WAVE A & D — Typed In-Process Event Bus, Runtime Telemetry & Crash Recovery Recorder.
 */
import crypto from 'node:crypto';

export type RuntimeEventKind =
  | 'system'
  | 'chat'
  | 'cache_hit'
  | 'circuit_trip'
  | 'tool'
  | 'task_tick'
  | 'webhook'
  | 'security'
  | 'error';

export interface RuntimeEvent {
  id: string;
  kind: RuntimeEventKind;
  summary: string;
  meta?: Record<string, string | number | boolean>;
  timestamp: number;
}

type EventListener = (ev: RuntimeEvent) => void;

const MAX_EVENTS = 120;
const recentEvents: RuntimeEvent[] = [];
const listeners = new Set<EventListener>();

const telemetryCounters = {
  startedAt: Date.now(),
  chatRequests: 0,
  cacheHits: 0,
  fallbackSwitches: 0,
  localBrainFallbacks: 0,
  toolCalls: 0,
  tasksExecuted: 0,
  webhooksSent: 0,
  promptInjectionsNeutralized: 0,
  recoveredErrors: 0,
  totalLatencyMs: 0,
  latencySamples: 0,
};

export function emitRuntimeEvent(
  kind: RuntimeEventKind,
  summary: string,
  meta?: Record<string, string | number | boolean>
): RuntimeEvent {
  const ev: RuntimeEvent = {
    id: `ev_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    kind,
    summary: summary.slice(0, 220),
    meta,
    timestamp: Date.now(),
  };
  recentEvents.unshift(ev);
  if (recentEvents.length > MAX_EVENTS) {
    recentEvents.length = MAX_EVENTS;
  }
  for (const fn of listeners) {
    try {
      fn(ev);
    } catch {
      // Never let a listener break the bus
    }
  }
  return ev;
}

export function subscribeRuntimeEvents(fn: EventListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getRecentRuntimeEvents(limit = 40): RuntimeEvent[] {
  return recentEvents.slice(0, Math.max(1, Math.min(limit, MAX_EVENTS)));
}

export function recordMetric(
  key:
    | 'chatRequests'
    | 'cacheHits'
    | 'fallbackSwitches'
    | 'localBrainFallbacks'
    | 'toolCalls'
    | 'tasksExecuted'
    | 'webhooksSent'
    | 'promptInjectionsNeutralized'
    | 'recoveredErrors',
  delta = 1
): void {
  telemetryCounters[key] += delta;
}

export function recordLatency(ms: number): void {
  if (!Number.isFinite(ms) || ms < 0) return;
  telemetryCounters.totalLatencyMs += ms;
  telemetryCounters.latencySamples += 1;
}

export function getRuntimeTelemetry() {
  const avgLatencyMs =
    telemetryCounters.latencySamples > 0
      ? Math.round(telemetryCounters.totalLatencyMs / telemetryCounters.latencySamples)
      : 0;
  const mem = process.memoryUsage();
  return {
    startedAt: telemetryCounters.startedAt,
    uptimeSec: Math.floor((Date.now() - telemetryCounters.startedAt) / 1000),
    memoryRssMb: Math.round(mem.rss / (1024 * 1024)),
    memoryHeapMb: Math.round(mem.heapUsed / (1024 * 1024)),
    avgLatencyMs,
    counters: {
      chatRequests: telemetryCounters.chatRequests,
      cacheHits: telemetryCounters.cacheHits,
      fallbackSwitches: telemetryCounters.fallbackSwitches,
      localBrainFallbacks: telemetryCounters.localBrainFallbacks,
      toolCalls: telemetryCounters.toolCalls,
      tasksExecuted: telemetryCounters.tasksExecuted,
      webhooksSent: telemetryCounters.webhooksSent,
      promptInjectionsNeutralized: telemetryCounters.promptInjectionsNeutralized,
      recoveredErrors: telemetryCounters.recoveredErrors,
    },
  };
}

let crashHooksInstalled = false;

export function installCrashRecoveryHooks(): void {
  if (crashHooksInstalled) return;
  crashHooksInstalled = true;

  process.on('unhandledRejection', (reason) => {
    recordMetric('recoveredErrors');
    const msg = reason instanceof Error ? reason.message : String(reason);
    emitRuntimeEvent('error', `Recovered unhandled rejection: ${msg.slice(0, 140)}`);
  });

  process.on('uncaughtExceptionMonitor', (err) => {
    recordMetric('recoveredErrors');
    emitRuntimeEvent('error', `Uncaught exception observed: ${err.message.slice(0, 140)}`);
  });
}
