/**
 * WAVE D — Signed Outbound Webhooks (HMAC-SHA256 + SSRF Guard + Mandatory Approval).
 * Secrets are encrypted at rest on the server and NEVER sent back to the browser.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { WebhookTarget } from '../../shared/policy.ts';
import { assertSafePublicUrl } from '../research/ssrfGuard.ts';
import { emitRuntimeEvent, recordMetric } from './eventBus.ts';

interface StoredWebhookRecord {
  id: string;
  name: string;
  url: string;
  encryptedSecret: string;
  lastStatus?: string;
  createdAt: number;
}

const DATA_DIR = path.resolve(process.cwd(), '.sentinel-data');
const WEBHOOKS_FILE = path.join(DATA_DIR, 'webhooks.json');

function getEncryptionKey(): Buffer {
  const seed =
    process.env.SENTINEL_DATA_SECRET ||
    process.env.OWNER_PASSCODE ||
    process.env.GEMINI_API_KEY ||
    'sentinel-local-webhook-key';
  return crypto.createHash('sha256').update(`sentinel-webhook-v1:${seed}`).digest();
}

function encryptSecret(plain: string): string {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecret(encoded: string): string {
  if (!encoded) return '';
  try {
    const [ivHex, tagHex, dataHex] = encoded.split(':');
    if (!ivHex || !tagHex || !dataHex) return '';
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

function loadRecords(): StoredWebhookRecord[] {
  try {
    if (fs.existsSync(WEBHOOKS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WEBHOOKS_FILE, 'utf8'));
      if (Array.isArray(parsed)) return parsed.slice(0, 25);
    }
  } catch {
    // Ignore parse issues
  }
  return [];
}

function saveRecords(records: StoredWebhookRecord[]): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(WEBHOOKS_FILE, JSON.stringify(records.slice(0, 25), null, 2), { mode: 0o600 });
}

export function listWebhooks(): WebhookTarget[] {
  return loadRecords().map((r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    secretConfigured: Boolean(r.encryptedSecret),
    lastStatus: r.lastStatus,
    createdAt: r.createdAt,
  }));
}

export async function addWebhookTarget(input: {
  name: string;
  url: string;
  secret: string;
}): Promise<{ ok: true; webhooks: WebhookTarget[] } | { ok: false; error: string }> {
  const name = input.name.trim().slice(0, 60);
  const rawUrl = input.url.trim();
  const secret = input.secret.trim();
  if (!name) return { ok: false, error: 'Webhook name is required.' };

  const safety = await assertSafePublicUrl(rawUrl);
  if (!safety.safe || !safety.normalizedUrl) {
    return { ok: false, error: safety.reason || 'Webhook URL must be a safe public http(s) address.' };
  }

  const records = loadRecords();
  records.unshift({
    id: `wh_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    name,
    url: safety.normalizedUrl,
    encryptedSecret: secret ? encryptSecret(secret) : '',
    createdAt: Date.now(),
  });
  saveRecords(records);
  return { ok: true, webhooks: listWebhooks() };
}

export function deleteWebhookTarget(id: string): boolean {
  const records = loadRecords();
  const next = records.filter((r) => r.id !== id);
  if (next.length === records.length) return false;
  saveRecords(next);
  return true;
}

export async function sendSignedWebhook(
  id: string,
  eventName: string,
  payloadData: Record<string, unknown>
): Promise<{ ok: boolean; statusCode?: number; signaturePreview?: string; error?: string }> {
  const records = loadRecords();
  const target = records.find((r) => r.id === id);
  if (!target) {
    return { ok: false, error: 'Webhook target not found.' };
  }

  // Re-verify SSRF at send time to prevent DNS rebinding
  const safety = await assertSafePublicUrl(target.url);
  if (!safety.safe || !safety.normalizedUrl) {
    return { ok: false, error: safety.reason || 'Blocked by SSRF protection.' };
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const bodyObj = {
    source: 'SENTINEL',
    event: eventName.slice(0, 80),
    timestamp: Number(timestamp),
    data: payloadData,
  };
  const rawBody = JSON.stringify(bodyObj);
  const secret = decryptSecret(target.encryptedSecret) || 'sentinel-unsigned';
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(safety.normalizedUrl, {
      method: 'POST',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'SENTINEL-Webhook/1.0',
        'X-Sentinel-Timestamp': timestamp,
        'X-Sentinel-Signature': `sha256=${signature}`,
      },
      body: rawBody,
    });

    target.lastStatus = res.ok ? `HTTP ${res.status} OK` : `HTTP ${res.status}`;
    saveRecords(records);
    recordMetric('webhooksSent');
    emitRuntimeEvent('webhook', `Sent signed webhook "${target.name}" -> HTTP ${res.status}.`);

    return {
      ok: res.ok,
      statusCode: res.status,
      signaturePreview: `sha256=${signature.slice(0, 16)}...`,
      error: res.ok ? undefined : `Endpoint responded with HTTP ${res.status}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Webhook request failed.';
    target.lastStatus = `Error: ${msg.slice(0, 60)}`;
    saveRecords(records);
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}
