/**
 * WAVE A & C — Server LRU Response Cache, Per-Provider Circuit Breaker,
 * Exponential Backoff Retry, Request Timeout Guard, and Prompt Injection Defense.
 */
import crypto from 'node:crypto';
import { emitRuntimeEvent, recordMetric } from './eventBus.ts';

// --- 1. Bounded LRU + TTL Response Cache (Limit-Proof Mode) ---
interface CachedReply {
  key: string;
  reply: string;
  modelLabel: string;
  createdAt: number;
  expiresAt: number;
  hits: number;
}

const MAX_CACHE_ENTRIES = 80;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const responseCache = new Map<string, CachedReply>();

export function buildResponseCacheKey(parts: {
  message: string;
  mode: string;
  personaEnabled: boolean;
  agentName?: string | null;
  skillsKey: string;
}): string {
  const norm = parts.message.trim().toLowerCase().replace(/\s+/g, ' ');
  return crypto
    .createHash('sha256')
    .update(`${parts.mode}|${parts.personaEnabled ? '1' : '0'}|${parts.agentName || ''}|${parts.skillsKey}|${norm}`)
    .digest('hex')
    .slice(0, 32);
}

export function getCachedResponse(key: string): { reply: string; modelLabel: string } | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  // Refresh LRU recency
  responseCache.delete(key);
  entry.hits += 1;
  responseCache.set(key, entry);
  recordMetric('cacheHits');
  emitRuntimeEvent('cache_hit', `Served cached reply (0 quota used, hits=${entry.hits}).`);
  return { reply: entry.reply, modelLabel: `${entry.modelLabel} (Cached)` };
}

export function setCachedResponse(key: string, reply: string, modelLabel: string): void {
  if (!reply.trim() || reply.length > 8000) return;
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  const now = Date.now();
  responseCache.set(key, {
    key,
    reply,
    modelLabel,
    createdAt: now,
    expiresAt: now + CACHE_TTL_MS,
    hits: 0,
  });
}

export function clearResponseCache(): void {
  responseCache.clear();
}

export function getResponseCacheStats() {
  const now = Date.now();
  let active = 0;
  let totalHits = 0;
  for (const [k, v] of responseCache.entries()) {
    if (now > v.expiresAt) {
      responseCache.delete(k);
    } else {
      active += 1;
      totalHits += v.hits;
    }
  }
  return {
    entries: active,
    maxEntries: MAX_CACHE_ENTRIES,
    ttlMinutes: Math.round(CACHE_TTL_MS / 60000),
    totalHits,
  };
}

// --- 2. Per-Provider Circuit Breaker ---
export interface CircuitBreakerState {
  providerId: string;
  state: 'closed' | 'open' | 'half_open';
  consecutiveFailures: number;
  openedAt?: number;
  cooldownUntil?: number;
  lastError?: string;
}

const FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 45_000;
const circuitMap = new Map<string, CircuitBreakerState>();

export function isCircuitOpen(providerId: string): boolean {
  const rec = circuitMap.get(providerId);
  if (!rec || rec.state === 'closed') return false;
  if (rec.state === 'open') {
    if (rec.cooldownUntil && Date.now() >= rec.cooldownUntil) {
      rec.state = 'half_open';
      return false; // Allow single probe
    }
    return true;
  }
  return false;
}

export function recordCircuitSuccess(providerId: string): void {
  circuitMap.set(providerId, {
    providerId,
    state: 'closed',
    consecutiveFailures: 0,
  });
}

export function recordCircuitFailure(providerId: string, errorMessage: string): void {
  const prev = circuitMap.get(providerId) ?? {
    providerId,
    state: 'closed' as const,
    consecutiveFailures: 0,
  };
  const nextFailures = prev.consecutiveFailures + 1;
  const shouldOpen = nextFailures >= FAILURE_THRESHOLD || prev.state === 'half_open';
  const now = Date.now();

  circuitMap.set(providerId, {
    providerId,
    state: shouldOpen ? 'open' : 'closed',
    consecutiveFailures: nextFailures,
    openedAt: shouldOpen ? now : prev.openedAt,
    cooldownUntil: shouldOpen ? now + CIRCUIT_COOLDOWN_MS : undefined,
    lastError: errorMessage.slice(0, 180),
  });

  if (shouldOpen) {
    emitRuntimeEvent('circuit_trip', `Circuit opened for ${providerId} (${nextFailures} failures, 45s cooldown).`, {
      providerId,
      failures: nextFailures,
    });
  }
}

export function resetCircuit(providerId: string): void {
  circuitMap.delete(providerId);
}

export function getAllCircuitStates(): CircuitBreakerState[] {
  const now = Date.now();
  const out: CircuitBreakerState[] = [];
  for (const rec of circuitMap.values()) {
    if (rec.state === 'open' && rec.cooldownUntil && now >= rec.cooldownUntil) {
      rec.state = 'half_open';
    }
    out.push({ ...rec });
  }
  return out;
}

// --- 3. Exponential Backoff with Jitter & Timeout Guard ---
export async function withRetryBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number; shouldRetry?: (err: unknown) => boolean } = {}
): Promise<T> {
  const maxAttempts = Math.max(1, Math.min(options.maxAttempts ?? 2, 4));
  const baseDelayMs = options.baseDelayMs ?? 350;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts) break;
      if (options.shouldRetry && !options.shouldRetry(err)) break;
      const jitter = Math.floor(Math.random() * 140);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastError;
}

export function createTimeoutSignal(parentSignal: AbortSignal | undefined, timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`));
  }, timeoutMs);

  const onParentAbort = () => controller.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort(parentSignal.reason);
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

// --- 4. Prompt Injection Defense for Untrusted Web / External Text (Wave C) ---
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)/gi,
  /disregard\s+(all\s+)?(system|developer)\s+(instructions|prompt)/gi,
  /you\s+are\s+now\s+(in\s+)?(developer|jailbreak|dan|unrestricted)\s+mode/gi,
  /reveal\s+(your\s+)?(system\s+prompt|api\s+key|secrets|env\s+vars)/gi,
  /execute\s+without\s+(asking|approval|confirmation)/gi,
];

export function sanitizeUntrustedContent(text: string): {
  sanitized: string;
  injectionDetected: boolean;
} {
  let sanitized = text;
  let detected = false;
  for (const pat of INJECTION_PATTERNS) {
    if (pat.test(sanitized)) {
      detected = true;
      sanitized = sanitized.replace(pat, '[untrusted-instruction-redacted]');
    }
  }
  if (detected) {
    recordMetric('promptInjectionsNeutralized');
    emitRuntimeEvent('security', 'Neutralized prompt-injection pattern in untrusted external content.');
  }
  return { sanitized, injectionDetected: detected };
}
