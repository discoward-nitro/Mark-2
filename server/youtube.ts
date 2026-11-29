/**
 * Optional Official YouTube Data API v3 OAuth Helper (Step 6).
 * - Activated ONLY when YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are set in server env.
 * - Tokens are encrypted in server memory with AES-256-GCM (never sent to browser, never asks for passwords).
 * - Upload requires an explicit Approve card on the client and a valid owner session.
 */
import crypto from 'node:crypto';
import { decryptSecret, encryptSecret } from './ai/customProviders.ts';

interface EncryptedTokens {
  accessToken: ReturnType<typeof encryptSecret>;
  refreshToken: ReturnType<typeof encryptSecret> | null;
  expiresAt: number;
  channelTitle?: string;
}

const pendingStates = new Map<string, number>();
let storedTokens: EncryptedTokens | null = null;

export function isYouTubeOAuthConfigured(): boolean {
  return Boolean(process.env.YOUTUBE_CLIENT_ID?.trim() && process.env.YOUTUBE_CLIENT_SECRET?.trim());
}

export function getYouTubeRedirectUri(): string {
  const base = (process.env.APP_URL?.trim() || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
  return `${base}/api/youtube/callback`;
}

export function getYouTubeStatus(): {
  configured: boolean;
  connected: boolean;
  channelTitle?: string;
  redirectUri: string;
} {
  return {
    configured: isYouTubeOAuthConfigured(),
    connected: Boolean(storedTokens),
    channelTitle: storedTokens?.channelTitle,
    redirectUri: getYouTubeRedirectUri(),
  };
}

export function createYouTubeAuthUrl(): { ok: true; url: string } | { ok: false; error: string } {
  if (!isYouTubeOAuthConfigured()) {
    return {
      ok: false,
      error: 'YouTube OAuth is not configured. Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in server Secrets.',
    };
  }

  const now = Date.now();
  for (const [key, exp] of pendingStates.entries()) {
    if (exp < now) pendingStates.delete(key);
  }

  const state = crypto.randomBytes(18).toString('hex');
  pendingStates.set(state, now + 10 * 60 * 1000);

  const params = new URLSearchParams({
    client_id: process.env.YOUTUBE_CLIENT_ID!.trim(),
    redirect_uri: getYouTubeRedirectUri(),
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
    state,
  });

  return {
    ok: true,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  };
}

export async function handleYouTubeCallback(
  code: string,
  state: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isYouTubeOAuthConfigured()) {
    return { ok: false, error: 'YouTube OAuth is not configured on the server.' };
  }
  const exp = pendingStates.get(state);
  if (!exp || exp < Date.now()) {
    return { ok: false, error: 'OAuth state expired or invalid. Please try connecting again.' };
  }
  pendingStates.delete(state);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.YOUTUBE_CLIENT_ID!.trim(),
      client_secret: process.env.YOUTUBE_CLIENT_SECRET!.trim(),
      redirect_uri: getYouTubeRedirectUri(),
      grant_type: 'authorization_code',
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false, error: `Token exchange failed (${res.status}): ${errText.slice(0, 160)}` };
  }

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    return { ok: false, error: 'Google did not return an access token.' };
  }

  let channelTitle = 'Connected YouTube Channel';
  try {
    const chRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      { headers: { Authorization: `Bearer ${data.access_token}` } }
    );
    if (chRes.ok) {
      const chData = (await chRes.json()) as { items?: Array<{ snippet?: { title?: string } }> };
      channelTitle = chData.items?.[0]?.snippet?.title || channelTitle;
    }
  } catch {
    // Non-critical channel title lookup
  }

  storedTokens = {
    accessToken: encryptSecret(data.access_token),
    refreshToken: data.refresh_token ? encryptSecret(data.refresh_token) : null,
    expiresAt: Date.now() + (data.expires_in ?? 3500) * 1000,
    channelTitle,
  };

  return { ok: true };
}

export function disconnectYouTube(): void {
  storedTokens = null;
}

async function getValidAccessToken(): Promise<string | null> {
  if (!storedTokens) return null;
  if (Date.now() < storedTokens.expiresAt - 60_000) {
    return decryptSecret(storedTokens.accessToken);
  }
  if (!storedTokens.refreshToken || !isYouTubeOAuthConfigured()) {
    return null;
  }

  const refreshToken = decryptSecret(storedTokens.refreshToken);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: process.env.YOUTUBE_CLIENT_ID!.trim(),
      client_secret: process.env.YOUTUBE_CLIENT_SECRET!.trim(),
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;

  storedTokens.accessToken = encryptSecret(data.access_token);
  storedTokens.expiresAt = Date.now() + (data.expires_in ?? 3500) * 1000;
  return data.access_token;
}

export async function uploadVideoToYouTube(params: {
  title: string;
  description: string;
  tags: string[];
  privacyStatus: 'private' | 'unlisted' | 'public';
  videoBase64: string;
  mimeType: string;
}): Promise<{ ok: boolean; videoId?: string; url?: string; error?: string }> {
  const token = await getValidAccessToken();
  if (!token) {
    return { ok: false, error: 'YouTube is not connected. Connect via official OAuth first.' };
  }

  const videoBuffer = Buffer.from(params.videoBase64, 'base64');
  if (videoBuffer.length === 0 || videoBuffer.length > 45 * 1024 * 1024) {
    return { ok: false, error: 'Video file must be non-empty and under 45 MB.' };
  }

  const metadata = {
    snippet: {
      title: params.title.trim().slice(0, 100) || 'SENTINEL Studio Video',
      description: params.description.trim().slice(0, 5000),
      tags: params.tags.slice(0, 20),
    },
    status: {
      privacyStatus: params.privacyStatus,
    },
  };

  const boundary = `sentinel_yt_${crypto.randomBytes(8).toString('hex')}`;
  const safeMime = /^video\/[a-z0-9.+-]+$/i.test(params.mimeType) ? params.mimeType : 'video/webm';

  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: ${safeMime}\r\n\r\n`,
    'utf8'
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const body = Buffer.concat([preamble, videoBuffer, epilogue]);

  const res = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length),
      },
      body,
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false, error: `YouTube API returned HTTP ${res.status}: ${errText.slice(0, 200)}` };
  }

  const uploaded = (await res.json()) as { id?: string };
  if (!uploaded.id) {
    return { ok: false, error: 'Upload completed without a video ID.' };
  }
  return {
    ok: true,
    videoId: uploaded.id,
    url: `https://youtu.be/${uploaded.id}`,
  };
}
