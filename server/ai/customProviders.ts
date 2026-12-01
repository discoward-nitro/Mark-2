/**
 * Server-Side Custom OpenAI-Compatible Providers, Fallback Order, Health Tracking,
 * and Optional External Video Provider Store (Steps 5c & 9).
 *
 * Security:
 * - User-added keys are encrypted in server memory with AES-256-GCM and NEVER returned
 *   in plaintext to the client (only masked previews like "••••abcd").
 * - Custom provider Base URLs are checked with SSRF guard to block private/metadata targets.
 * - Gemini API key stays strictly in process.env.GEMINI_API_KEY (never editable via UI).
 */
import crypto from 'node:crypto';
import type {
  AvailableModelOption,
  ProviderErrorCode,
  ProviderHealth,
  VideoProviderStatus,
} from '../../shared/phases.ts';
import { assertSafePublicUrl } from '../research/ssrfGuard.ts';

interface EncryptedBlob {
  iv: string;
  tag: string;
  data: string;
}

export interface StoredCustomProvider {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  encryptedKey: EncryptedBlob | null;
  maskedKey: string;
  createdAt: number;
}

interface StoredVideoProvider {
  name: string;
  baseUrl: string;
  model: string;
  encryptedKey: EncryptedBlob | null;
  maskedKey: string;
  lastError?: string;
}

const ENCRYPTION_KEY = crypto
  .createHash('sha256')
  .update(process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex'))
  .digest();

export function encryptSecret(plain: string): EncryptedBlob {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  };
}

export function decryptSecret(blob: EncryptedBlob | null): string {
  if (!blob) return '';
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    ENCRYPTION_KEY,
    Buffer.from(blob.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(blob.data, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function maskKey(key: string): string {
  const clean = key.trim();
  if (!clean) return 'No key';
  if (clean.length <= 6) return '••••••';
  return `••••${clean.slice(-4)}`;
}

// Runtime server stores
const customProviders: StoredCustomProvider[] = [];
let customOrderIds: string[] = [];
const healthMap = new Map<string, ProviderHealth>();
let videoProvider: StoredVideoProvider | null = null;

export function recordProviderHealth(
  providerId: string,
  update: Partial<ProviderHealth> & { status: ProviderHealth['status'] }
): void {
  const prev = healthMap.get(providerId);
  healthMap.set(providerId, {
    ...prev,
    ...update,
    lastCheckedAt: Date.now(),
  });
}

export function getProviderHealth(
  providerId: string,
  available: boolean,
  missingKeyMessage?: string
): ProviderHealth {
  const recorded = healthMap.get(providerId);
  if (!available) {
    if (recorded && recorded.lastError) return recorded;
    return {
      status: 'unconfigured',
      errorCode: 'missing_key',
      lastError: missingKeyMessage,
    };
  }
  return recorded ?? { status: 'healthy' };
}

function extractCleanUpstreamMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  let cleaned = raw.trim();
  // Try parsing JSON error envelopes from Google / OpenAI-compatible APIs
  const jsonStart = cleaned.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(cleaned.slice(jsonStart)) as {
        error?: { message?: string; status?: string; code?: number | string } | string;
        message?: string;
      };
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        cleaned = parsed.error.trim();
      } else if (parsed?.error && typeof parsed.error === 'object' && parsed.error.message) {
        cleaned = parsed.error.status
          ? `${parsed.error.status}: ${parsed.error.message}`
          : parsed.error.message;
      } else if (typeof parsed?.message === 'string' && parsed.message.trim()) {
        cleaned = parsed.message.trim();
      }
    } catch {
      // Keep original text
    }
  }
  // Scrub any accidental API key values from echoed error strings
  cleaned = cleaned
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/gsk_[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/key=[0-9A-Za-z_-]{12,}/gi, 'key=[REDACTED]');
  return cleaned.slice(0, 260);
}

export function formatFriendlyProviderError(
  err: unknown,
  providerLabel: string
): {
  errorCode: ProviderErrorCode;
  friendlyMessage: string;
  statusCode?: number;
} {
  const status = Number(
    (err as { status?: number; code?: number })?.status ??
      (err as { code?: number })?.code ??
      0
  );
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const detail = extractCleanUpstreamMessage(err);

  if (/not configured|missing.*(api.?key|key)|no api key|GEMINI_API_KEY is not/i.test(raw)) {
    return {
      errorCode: 'missing_key',
      statusCode: status || undefined,
      friendlyMessage: `${providerLabel} — Missing API key: ${detail || 'API key is not configured on the server.'}`,
    };
  }

  // Check region/location restrictions BEFORE generic 400/403 invalid-key checks
  if (
    /user location is not supported|location is not supported|region.*not supported|country.*not supported|unsupported_country_region_territory|not available in your (country|region)/i.test(
      raw
    )
  ) {
    return {
      errorCode: 'region_not_supported',
      statusCode: status || 400,
      friendlyMessage: `${providerLabel} — Region not supported (${status || 400}): ${detail}`,
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|invalid_api_key|incorrect api key|invalid.*api.?key|PERMISSION_DENIED|unauthorized|authentication failed/i.test(
      raw
    )
  ) {
    return {
      errorCode: 'invalid_key',
      statusCode: status || 401,
      friendlyMessage: `${providerLabel} — Invalid API key (${status || 401}): ${detail}`,
    };
  }

  if (
    status === 404 ||
    /NOT_FOUND|model.*not found|is not found for API version|does not exist|not supported for generateContent|model_not_found|invalid model/i.test(
      raw
    )
  ) {
    return {
      errorCode: 'model_not_found',
      statusCode: status || 404,
      friendlyMessage: `${providerLabel} — Model not found (${status || 404}): ${detail}`,
    };
  }

  if (
    status === 429 ||
    /429|RESOURCE_EXHAUSTED|insufficient_quota|exceeded.*quota|rate.?limit|quota/i.test(raw)
  ) {
    return {
      errorCode: 'quota',
      statusCode: 429,
      friendlyMessage: `${providerLabel} — Quota / rate limit exceeded (429): ${detail}`,
    };
  }

  if (status === 503 || status === 502 || status === 504 || /503|UNAVAILABLE|OVERLOADED/i.test(raw)) {
    return {
      errorCode: 'overloaded',
      statusCode: status || 503,
      friendlyMessage: `${providerLabel} — Temporarily overloaded (${status || 503}): ${detail}`,
    };
  }

  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|AbortError|timed out/i.test(raw)) {
    return {
      errorCode: 'network_error',
      statusCode: status || undefined,
      friendlyMessage: `${providerLabel} — Connection error: ${detail}`,
    };
  }

  return {
    errorCode: 'error',
    statusCode: status || undefined,
    friendlyMessage: `${providerLabel} — Error${status ? ` (${status})` : ''}: ${detail || 'Unknown provider error.'}`,
  };
}

export async function addCustomOpenAIProvider(input: {
  name: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
}): Promise<{ ok: true; provider: StoredCustomProvider } | { ok: false; error: string }> {
  const name = input.name.trim().slice(0, 60);
  const model = input.model.trim().slice(0, 120);
  const rawUrl = input.baseUrl.trim().replace(/\/+$/, '');
  const apiKey = (input.apiKey ?? '').trim().slice(0, 400);

  if (!name || !model || !rawUrl) {
    return { ok: false, error: 'Provider name, Base URL, and model ID are required.' };
  }
  if (customProviders.length >= 12) {
    return { ok: false, error: 'Maximum of 12 custom providers reached.' };
  }

  const safety = await assertSafePublicUrl(rawUrl);
  if (!safety.safe || !safety.normalizedUrl) {
    return {
      ok: false,
      error: `Base URL blocked: ${safety.reason || 'Must be a public http(s) endpoint.'}`,
    };
  }

  const id = `custom:${crypto.randomBytes(6).toString('hex')}`;
  const entry: StoredCustomProvider = {
    id,
    name,
    baseUrl: safety.normalizedUrl.replace(/\/+$/, ''),
    model,
    encryptedKey: apiKey ? encryptSecret(apiKey) : null,
    maskedKey: maskKey(apiKey),
    createdAt: Date.now(),
  };

  customProviders.push(entry);
  if (!customOrderIds.includes(id)) {
    customOrderIds.push(id);
  }
  recordProviderHealth(id, { status: 'healthy' });
  return { ok: true, provider: entry };
}

export function removeCustomOpenAIProvider(id: string): boolean {
  const idx = customProviders.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  customProviders.splice(idx, 1);
  customOrderIds = customOrderIds.filter((item) => item !== id);
  healthMap.delete(id);
  return true;
}

export function getCustomProviders(): StoredCustomProvider[] {
  return [...customProviders];
}

export function getCustomProviderById(id: string): StoredCustomProvider | undefined {
  return customProviders.find((p) => p.id === id);
}

export function getCustomProviderApiKey(provider: StoredCustomProvider): string {
  return decryptSecret(provider.encryptedKey);
}

export function setFallbackOrder(ids: string[]): string[] {
  const cleaned = ids
    .filter((id) => typeof id === 'string' && id.trim().length > 0)
    .map((id) => id.trim().slice(0, 140));
  customOrderIds = Array.from(new Set(cleaned));
  return [...customOrderIds];
}

export function applyProviderOrder(models: AvailableModelOption[]): AvailableModelOption[] {
  if (customOrderIds.length === 0) return models;
  const orderIndex = new Map<string, number>();
  customOrderIds.forEach((id, i) => orderIndex.set(id, i));

  return [...models].sort((a, b) => {
    const ai = orderIndex.has(a.id) ? orderIndex.get(a.id)! : 9999;
    const bi = orderIndex.has(b.id) ? orderIndex.get(b.id)! : 9999;
    return ai - bi;
  });
}

// --- Optional External Video Provider (Step 5c) ---
export async function configureVideoProvider(input: {
  name?: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
}): Promise<{ ok: true; status: VideoProviderStatus } | { ok: false; error: string }> {
  const rawUrl = input.baseUrl.trim().replace(/\/+$/, '');
  const model = input.model.trim().slice(0, 120);
  const name = (input.name?.trim() || 'Custom Video API').slice(0, 60);
  const apiKey = (input.apiKey ?? '').trim().slice(0, 400);

  if (!rawUrl || !model) {
    return { ok: false, error: 'Base URL and model name are required to enable the video provider.' };
  }

  const safety = await assertSafePublicUrl(rawUrl);
  if (!safety.safe || !safety.normalizedUrl) {
    return { ok: false, error: `Video provider URL blocked: ${safety.reason}` };
  }

  videoProvider = {
    name,
    baseUrl: safety.normalizedUrl.replace(/\/+$/, ''),
    model,
    encryptedKey: apiKey ? encryptSecret(apiKey) : null,
    maskedKey: maskKey(apiKey),
    lastError: undefined,
  };

  return { ok: true, status: getVideoProviderStatus() };
}

export function clearVideoProvider(): void {
  videoProvider = null;
}

export function getVideoProviderStatus(): VideoProviderStatus {
  if (!videoProvider) {
    return {
      configured: false,
      name: '',
      baseUrl: '',
      model: '',
      maskedKey: '',
    };
  }
  return {
    configured: true,
    name: videoProvider.name,
    baseUrl: videoProvider.baseUrl,
    model: videoProvider.model,
    maskedKey: videoProvider.maskedKey,
    lastError: videoProvider.lastError,
  };
}

export async function invokeExternalVideoProvider(prompt: string): Promise<{
  ok: boolean;
  videoUrl?: string;
  statusMessage: string;
}> {
  if (!videoProvider) {
    return {
      ok: false,
      statusMessage: 'External video provider is disabled. Configure a free text-to-video API in Settings > Video API first, or use the free in-browser Video Maker.',
    };
  }

  const safety = await assertSafePublicUrl(videoProvider.baseUrl);
  if (!safety.safe || !safety.normalizedUrl) {
    return { ok: false, statusMessage: safety.reason || 'Video provider URL is not allowed.' };
  }

  const endpoint = videoProvider.baseUrl.includes('/generations')
    ? videoProvider.baseUrl
    : `${videoProvider.baseUrl}/videos/generations`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);

  try {
    const apiKey = decryptSecret(videoProvider.encryptedKey);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: videoProvider.model,
        prompt: prompt.trim().slice(0, 1000),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const friendly = formatFriendlyProviderError(
        Object.assign(new Error(errText || `HTTP ${res.status}`), { status: res.status }),
        videoProvider.name
      );
      videoProvider.lastError = friendly.friendlyMessage;
      return { ok: false, statusMessage: friendly.friendlyMessage };
    }

    const data = (await res.json().catch(() => ({}))) as {
      url?: string;
      video_url?: string;
      data?: Array<{ url?: string }>;
      id?: string;
      status?: string;
    };

    const videoUrl = data.url || data.video_url || data.data?.[0]?.url;
    videoProvider.lastError = undefined;

    if (videoUrl && (videoUrl.startsWith('https://') || videoUrl.startsWith('http://'))) {
      return {
        ok: true,
        videoUrl,
        statusMessage: `Clip generated via ${videoProvider.name}.`,
      };
    }

    return {
      ok: true,
      statusMessage: `Request accepted by ${videoProvider.name}${
        data.id ? ` (job ${data.id})` : ''
      }. Check your provider dashboard if the API renders asynchronously.`,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `${videoProvider.name} timed out while generating video. Free tiers can queue under heavy load.`
        : formatFriendlyProviderError(err, videoProvider.name).friendlyMessage;
    videoProvider.lastError = msg;
    return { ok: false, statusMessage: msg };
  } finally {
    clearTimeout(timer);
  }
}
