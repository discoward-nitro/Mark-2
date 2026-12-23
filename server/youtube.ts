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
  channelId?: string;
  grantedScopes?: string[];
  connectedAt?: number;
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
  grantedScopes: string[];
  connectedAt: number | null;
  redirectUri: string;
} {
  return {
    configured: isYouTubeOAuthConfigured(),
    connected: Boolean(storedTokens),
    channelTitle: storedTokens?.channelTitle,
    grantedScopes: storedTokens?.grantedScopes ?? [],
    connectedAt: storedTokens?.connectedAt ?? null,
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
    scope: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/youtube.force-ssl',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ].join(' '),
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
  let channelId: string | undefined;
  try {
    const chRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      { headers: { Authorization: `Bearer ${data.access_token}` } }
    );
    if (chRes.ok) {
      const chData = (await chRes.json()) as {
        items?: Array<{ id?: string; snippet?: { title?: string } }>;
      };
      channelTitle = chData.items?.[0]?.snippet?.title || channelTitle;
      channelId = chData.items?.[0]?.id;
    }
  } catch {
    // Non-critical channel title lookup
  }

  const scopeList = typeof (data as { scope?: string }).scope === 'string'
    ? (data as { scope?: string }).scope!.split(/\s+/).filter(Boolean)
    : [];

  storedTokens = {
    accessToken: encryptSecret(data.access_token),
    refreshToken: data.refresh_token ? encryptSecret(data.refresh_token) : null,
    expiresAt: Date.now() + (data.expires_in ?? 3500) * 1000,
    channelTitle,
    channelId,
    grantedScopes: scopeList,
    connectedAt: Date.now(),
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

// --- Extended Official YouTube Data & Analytics APIs ---
async function ytJsonGet<T>(url: string): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const token = await getValidAccessToken();
  if (!token) return { ok: false, error: 'YouTube is not connected. Connect via OAuth first.' };
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return { ok: false, error: `YouTube API HTTP ${res.status}: ${text.slice(0, 180)}` };
  }
  return { ok: true, data: (await res.json()) as T };
}

export async function getYouTubeChannelOverview() {
  const resp = await ytJsonGet<{
    items?: Array<{
      id?: string;
      snippet?: { title?: string; description?: string; customUrl?: string; publishedAt?: string };
      statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string };
      contentDetails?: { relatedPlaylists?: { uploads?: string } };
    }>;
  }>('https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true');
  if (!resp.ok) return resp;
  const ch = resp.data.items?.[0];
  if (!ch) return { ok: false as const, error: 'No YouTube channel found on this account.' };
  return {
    ok: true as const,
    channel: {
      id: ch.id || '',
      title: ch.snippet?.title || '',
      handle: ch.snippet?.customUrl || '',
      subscribers: Number(ch.statistics?.subscriberCount || 0),
      views: Number(ch.statistics?.viewCount || 0),
      videoCount: Number(ch.statistics?.videoCount || 0),
      uploadsPlaylistId: ch.contentDetails?.relatedPlaylists?.uploads || '',
    },
  };
}

export async function getYouTubeRecentVideos(maxResults = 10) {
  const ch = await getYouTubeChannelOverview();
  if (!ch.ok) return ch;
  if (!ch.channel.uploadsPlaylistId) {
    return { ok: true as const, videos: [] };
  }
  const limit = Math.min(20, Math.max(1, maxResults));
  const pl = await ytJsonGet<{
    items?: Array<{ snippet?: { resourceId?: { videoId?: string }; title?: string; publishedAt?: string } }>;
  }>(
    `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=${limit}&playlistId=${encodeURIComponent(
      ch.channel.uploadsPlaylistId
    )}`
  );
  if (!pl.ok) return pl;
  const ids = (pl.data.items ?? [])
    .map((i) => i.snippet?.resourceId?.videoId)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return { ok: true as const, videos: [] };

  const statsRes = await ytJsonGet<{
    items?: Array<{
      id?: string;
      snippet?: { title?: string; publishedAt?: string };
      statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
      status?: { privacyStatus?: string };
    }>;
  }>(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,status&id=${encodeURIComponent(
      ids.join(',')
    )}`
  );
  if (!statsRes.ok) return statsRes;
  return {
    ok: true as const,
    videos: (statsRes.data.items ?? []).map((v) => ({
      id: v.id || '',
      title: v.snippet?.title || '',
      publishedAt: v.snippet?.publishedAt || '',
      views: Number(v.statistics?.viewCount || 0),
      likes: Number(v.statistics?.likeCount || 0),
      comments: Number(v.statistics?.commentCount || 0),
      privacyStatus: v.status?.privacyStatus || 'unknown',
      url: `https://youtu.be/${v.id || ''}`,
    })),
  };
}

export async function getYouTubeAnalyticsSummary(days = 28) {
  const safeDays = Math.min(90, Math.max(7, days));
  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - safeDays * 86400_000).toISOString().slice(0, 10);
  const url = `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${startDate}&endDate=${endDate}&metrics=views,estimatedMinutesWatched,averageViewDuration,likes,subscribersGained,subscribersLost`;
  const resp = await ytJsonGet<{
    columnHeaders?: Array<{ name: string }>;
    rows?: Array<Array<number | string>>;
  }>(url);
  if (!resp.ok) return resp;
  const row = resp.data.rows?.[0] ?? [];
  return {
    ok: true as const,
    period: `${startDate} to ${endDate}`,
    metrics: {
      views: Number(row[0] ?? 0),
      minutesWatched: Number(row[1] ?? 0),
      avgViewDurationSec: Number(row[2] ?? 0),
      likes: Number(row[3] ?? 0),
      subscribersGained: Number(row[4] ?? 0),
      subscribersLost: Number(row[5] ?? 0),
    },
  };
}

export async function getYouTubeComments(maxResults = 15) {
  const ch = await getYouTubeChannelOverview();
  if (!ch.ok) return ch;
  const limit = Math.min(30, Math.max(1, maxResults));
  const resp = await ytJsonGet<{
    items?: Array<{
      id?: string;
      snippet?: {
        videoId?: string;
        topLevelComment?: {
          id?: string;
          snippet?: { authorDisplayName?: string; textDisplay?: string; publishedAt?: string; likeCount?: number };
        };
      };
    }>;
  }>(
    `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&allThreadsRelatedToChannelId=${encodeURIComponent(
      ch.channel.id
    )}&maxResults=${limit}&order=time`
  );
  if (!resp.ok) return resp;
  return {
    ok: true as const,
    comments: (resp.data.items ?? []).map((item) => {
      const top = item.snippet?.topLevelComment;
      return {
        threadId: item.id || '',
        commentId: top?.id || '',
        videoId: item.snippet?.videoId || '',
        author: top?.snippet?.authorDisplayName || 'Viewer',
        text: (top?.snippet?.textDisplay || '').replace(/<[^>]+>/g, ''),
        publishedAt: top?.snippet?.publishedAt || '',
        likes: Number(top?.snippet?.likeCount || 0),
      };
    }),
  };
}

export async function replyToYouTubeComment(parentId: string, textOriginal: string) {
  const token = await getValidAccessToken();
  if (!token) return { ok: false as const, error: 'YouTube is not connected.' };
  const res = await fetch('https://www.googleapis.com/youtube/v3/comments?part=snippet', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      snippet: {
        parentId: parentId.trim(),
        textOriginal: textOriginal.trim().slice(0, 1000),
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false as const, error: `Reply failed (HTTP ${res.status}): ${errText.slice(0, 160)}` };
  }
  const data = (await res.json()) as { id?: string };
  return { ok: true as const, replyId: data.id || '' };
}

export async function getYouTubePlaylists(maxResults = 20) {
  const resp = await ytJsonGet<{
    items?: Array<{
      id?: string;
      snippet?: { title?: string; description?: string };
      contentDetails?: { itemCount?: number };
      status?: { privacyStatus?: string };
    }>;
  }>(`https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails,status&mine=true&maxResults=${Math.min(50, maxResults)}`);
  if (!resp.ok) return resp;
  return {
    ok: true as const,
    playlists: (resp.data.items ?? []).map((p) => ({
      id: p.id || '',
      title: p.snippet?.title || '',
      description: p.snippet?.description || '',
      itemCount: Number(p.contentDetails?.itemCount || 0),
      privacyStatus: p.status?.privacyStatus || 'private',
    })),
  };
}

export async function createYouTubePlaylist(params: {
  title: string;
  description: string;
  privacyStatus: 'private' | 'unlisted' | 'public';
}) {
  const token = await getValidAccessToken();
  if (!token) return { ok: false as const, error: 'YouTube is not connected.' };
  const res = await fetch('https://www.googleapis.com/youtube/v3/playlists?part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      snippet: {
        title: params.title.trim().slice(0, 120),
        description: params.description.trim().slice(0, 1000),
      },
      status: { privacyStatus: params.privacyStatus },
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false as const, error: `Playlist creation failed (HTTP ${res.status}): ${errText.slice(0, 160)}` };
  }
  const created = (await res.json()) as { id?: string; snippet?: { title?: string } };
  return { ok: true as const, id: created.id || '', title: created.snippet?.title || params.title };
}

