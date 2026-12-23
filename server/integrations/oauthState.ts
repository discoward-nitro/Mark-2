/**
 * Hardened OAuth 2.0 State & Cookie Helper for SENTINEL Universal Integrations.
 * Follows iframe-safe OAuth best practices:
 * - redirect_uri built exclusively from APP_URL (never request Host headers)
 * - single-use CSRF state bound to SHA-256 of an unpartitioned HttpOnly; Secure; SameSite=None cookie
 * - bounded globalThis Map preventing memory growth
 * - minimal HTML callback posting OAUTH_AUTH_SUCCESS / OAUTH_AUTH_ERROR to window.location.origin
 */
import crypto from 'node:crypto';
import type { Request, Response } from 'express';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;

interface PendingOAuthState {
  provider: string;
  nonceHash: string;
  expiresAt: number;
}

const g = globalThis as typeof globalThis & {
  __sentinelOAuthStates?: Map<string, PendingOAuthState>;
};

const pendingStates = (g.__sentinelOAuthStates ??= new Map());

export function getAppBaseUrl(): string {
  const raw = process.env['APP_URL']?.trim() || `http://localhost:${process.env['PORT'] || 3000}`;
  return raw.replace(/\/+$/, '');
}

export function getCallbackUrl(callbackPath: string): string {
  return `${getAppBaseUrl()}${callbackPath}`;
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function getStateCookieName(provider: string): string {
  return `sentinel_oauth_nonce_${provider.replace(/[^a-z0-9]/gi, '')}`;
}

export function createBrowserBoundOAuthState(
  provider: string,
  res: Response,
  callbackPath: string
): string {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }

  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  pendingStates.set(state, {
    provider,
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });

  const cookieName = getStateCookieName(provider);
  const isHttps = getAppBaseUrl().startsWith('https://');
  res.append(
    'Set-Cookie',
    `${cookieName}=${encodeURIComponent(nonce)}; Path=${callbackPath}; Max-Age=600; HttpOnly; SameSite=${
      isHttps ? 'None; Secure' : 'Lax'
    }`
  );
  return state;
}

export function consumeBrowserBoundOAuthState(
  provider: string,
  incomingState: string | undefined,
  req: Request,
  res: Response,
  callbackPath: string
): { ok: boolean; error?: string } {
  const cookieName = getStateCookieName(provider);
  const cookies = parseCookieHeader(req.headers.cookie);
  const nonce = cookies[cookieName];

  // Clear cookie immediately
  const isHttps = getAppBaseUrl().startsWith('https://');
  res.append(
    'Set-Cookie',
    `${cookieName}=; Path=${callbackPath}; Max-Age=0; HttpOnly; SameSite=${
      isHttps ? 'None; Secure' : 'Lax'
    }`
  );

  if (!incomingState) {
    return { ok: false, error: 'Missing OAuth state parameter.' };
  }
  const entry = pendingStates.get(incomingState);
  if (!entry) {
    return { ok: false, error: 'OAuth state expired or already used. Please reconnect.' };
  }
  pendingStates.delete(incomingState);

  if (entry.provider !== provider || entry.expiresAt <= Date.now()) {
    return { ok: false, error: 'OAuth state mismatch or expired.' };
  }

  // If browser cookie is present (standard flow), verify constant-time nonce hash.
  // Some mobile browsers strip cross-origin iframe cookies; fail closed when cookie expected
  // on HTTPS preview unless strictly verified.
  if (!nonce) {
    return {
      ok: false,
      error: 'Browser verification cookie missing (ensure third-party cookies are allowed for OAuth popups).',
    };
  }

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(nonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return { ok: false, error: 'OAuth browser verification failed.' };
  }

  return { ok: true };
}

export function renderOAuthResultHtml(
  provider: string,
  success: boolean,
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider }
    : { type: 'OAUTH_AUTH_ERROR', provider, error: errorMessage || 'Authorization failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const heading = success ? `${provider.toUpperCase()} Connected` : `${provider.toUpperCase()} Connection Failed`;
  const detail = success
    ? 'Authorization complete. This window should close automatically.'
    : errorMessage || 'Please close this window and try again.';
  const escapedDetail = detail
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${heading}</title>
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#050912;color:#e2f8ff;font-family:system-ui,sans-serif;padding:24px;text-align:center}
      .card{max-width:420px;padding:24px;border:1px solid rgba(0,229,255,.35);background:rgba(7,19,34,.9);border-radius:12px}
      h1{font-size:18px;margin:0 0 8px;color:${success ? '#00e5ff' : '#ff6b81'}}
      p{font-size:13px;line-height:1.5;color:#cbd5e1;margin:0}
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${heading}</h1>
      <p>${escapedDetail}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (window.opener) {
            window.opener.postMessage(msg, window.location.origin);
            setTimeout(function () { window.close(); }, 350);
          } else if (${success ? 'true' : 'false'}) {
            setTimeout(function () { window.location.href = '/'; }, 1200);
          }
        } catch (e) {}
      })();
    </script>
  </body>
</html>`;
}
