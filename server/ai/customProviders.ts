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
import type { CustomTtsStatus } from '../../shared/workflows.ts';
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

interface StoredTtsProvider {
  name: string;
  baseUrl: string;
  model: string;
  voice: string;
  encryptedKey: EncryptedBlob | null;
  maskedKey: string;
  usageCount: number;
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
let ttsProvider: StoredTtsProvider | null = null;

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

// --- Optional Custom OpenAI-Compatible TTS Provider (Part 2 Voice Studio) ---
const MAX_TTS_AUDIO_BYTES = 6 * 1024 * 1024; // 6 MB cap

export async function configureTtsProvider(input: {
  name?: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  voice: string;
}): Promise<{ ok: true; status: CustomTtsStatus } | { ok: false; error: string }> {
  const rawUrl = input.baseUrl.trim().replace(/\/+$/, '');
  const model = input.model.trim().slice(0, 120);
  const voice = input.voice.trim().slice(0, 100);
  const name = (input.name?.trim() || 'Custom TTS API').slice(0, 60);
  const apiKey = (input.apiKey ?? '').trim().slice(0, 400);

  if (!rawUrl || !model || !voice) {
    return { ok: false, error: 'Base URL, model ID, and voice name are required to enable Custom TTS.' };
  }

  const safety = await assertSafePublicUrl(rawUrl);
  if (!safety.safe || !safety.normalizedUrl) {
    return { ok: false, error: `TTS provider URL blocked: ${safety.reason || 'Must be a public http(s) URL.'}` };
  }

  // Keep previous encrypted key if user updated URL/model/voice without retyping key
  const keepPrevKey = !apiKey && ttsProvider?.baseUrl === safety.normalizedUrl.replace(/\/+$/, '');
  const prevUsage = ttsProvider?.usageCount ?? 0;

  ttsProvider = {
    name,
    baseUrl: safety.normalizedUrl.replace(/\/+$/, ''),
    model,
    voice,
    encryptedKey: apiKey
      ? encryptSecret(apiKey)
      : keepPrevKey
        ? ttsProvider?.encryptedKey ?? null
        : null,
    maskedKey: apiKey
      ? maskKey(apiKey)
      : keepPrevKey
        ? ttsProvider?.maskedKey ?? 'No key'
        : 'No key',
    usageCount: prevUsage,
    lastError: undefined,
  };

  return { ok: true, status: getTtsProviderStatus() };
}

export function clearTtsProvider(): void {
  ttsProvider = null;
}

export function getTtsProviderStatus(): CustomTtsStatus {
  if (!ttsProvider) {
    return {
      configured: false,
      name: '',
      baseUrl: '',
      model: '',
      voice: '',
      maskedKey: '',
      usageCount: 0,
    };
  }
  return {
    configured: true,
    name: ttsProvider.name,
    baseUrl: ttsProvider.baseUrl,
    model: ttsProvider.model,
    voice: ttsProvider.voice,
    maskedKey: ttsProvider.maskedKey,
    usageCount: ttsProvider.usageCount,
    lastError: ttsProvider.lastError,
  };
}

export async function synthesizeCustomTts(input: {
  text: string;
  voiceOverride?: string;
  speed?: number;
}): Promise<
  | { ok: true; audioBuffer: Buffer; contentType: string; usageCount: number }
  | { ok: false; error: string; statusCode?: number }
> {
  if (!ttsProvider) {
    return { ok: false, error: 'Custom TTS provider is not configured.', statusCode: 400 };
  }

  const cleanText = input.text.trim().slice(0, 1200);
  if (!cleanText) {
    return { ok: false, error: 'Text is empty.', statusCode: 400 };
  }

  const safety = await assertSafePublicUrl(ttsProvider.baseUrl);
  if (!safety.safe || !safety.normalizedUrl) {
    return { ok: false, error: safety.reason || 'Custom TTS URL blocked.', statusCode: 400 };
  }

  const normalizedBase = safety.normalizedUrl.replace(/\/+$/, '');
  const endpoint = /\/audio\/speech$|\/speech$|\/tts$/i.test(normalizedBase)
    ? normalizedBase
    : `${normalizedBase}/audio/speech`;

  const speed =
    typeof input.speed === 'number' && Number.isFinite(input.speed)
      ? Math.max(0.5, Math.min(2.0, input.speed))
      : 1.0;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18_000);

  try {
    const apiKey = decryptSecret(ttsProvider.encryptedKey);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg, audio/wav, audio/ogg, audio/webm, application/octet-stream',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: ttsProvider.model,
        voice: (input.voiceOverride?.trim() || ttsProvider.voice).slice(0, 100),
        input: cleanText,
        response_format: 'mp3',
        speed,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const friendly = formatFriendlyProviderError(
        Object.assign(new Error(errText || `HTTP ${res.status}`), { status: res.status }),
        ttsProvider.name
      );
      ttsProvider.lastError = friendly.friendlyMessage;
      return { ok: false, error: friendly.friendlyMessage, statusCode: res.status };
    }

    const contentType = res.headers.get('content-type') || 'audio/mpeg';
    if (contentType.includes('application/json') || contentType.includes('text/')) {
      const textErr = await res.text().catch(() => '');
      const msg = `${ttsProvider.name} returned non-audio content (${contentType}): ${textErr.slice(0, 140)}`;
      ttsProvider.lastError = msg;
      return { ok: false, error: msg, statusCode: 502 };
    }

    const declaredLen = Number(res.headers.get('content-length') || 0);
    if (declaredLen > MAX_TTS_AUDIO_BYTES) {
      const msg = `${ttsProvider.name} returned audio larger than 6 MB limit.`;
      ttsProvider.lastError = msg;
      return { ok: false, error: msg, statusCode: 413 };
    }

    if (!res.body) {
      ttsProvider.lastError = `${ttsProvider.name} returned empty audio stream.`;
      return { ok: false, error: ttsProvider.lastError, statusCode: 502 };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_TTS_AUDIO_BYTES) {
          await reader.cancel().catch(() => undefined);
          const msg = `${ttsProvider.name} audio stream exceeded 6 MB cap.`;
          ttsProvider.lastError = msg;
          return { ok: false, error: msg, statusCode: 413 };
        }
        chunks.push(value);
      }
    }

    const audioBuffer = Buffer.concat(chunks);
    if (audioBuffer.length < 32) {
      ttsProvider.lastError = `${ttsProvider.name} returned empty audio bytes.`;
      return { ok: false, error: ttsProvider.lastError, statusCode: 502 };
    }

    ttsProvider.usageCount += 1;
    ttsProvider.lastError = undefined;
    return {
      ok: true,
      audioBuffer,
      contentType: contentType.split(';')[0].trim() || 'audio/mpeg',
      usageCount: ttsProvider.usageCount,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `${ttsProvider.name} timed out (18s). Falling back to system voice.`
        : formatFriendlyProviderError(err, ttsProvider.name).friendlyMessage;
    ttsProvider.lastError = msg;
    return { ok: false, error: msg, statusCode: 502 };
  } finally {
    clearTimeout(timer);
  }
}

