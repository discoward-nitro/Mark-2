/**
 * SENTINEL Modular Universal API Integration Hub.
 * Supports:
 *  - YouTube (via server/youtube.ts — preserves existing upload flow)
 *  - Instagram / Meta Graph API OAuth (profile, insights, media, comments, publish photo/Reel)
 *  - Discord OAuth + optional Bot Token (profile, guilds, channels, send message)
 *  - GitHub OAuth (user, repos, commits, issues, Actions workflow runs for sentinel-android)
 *  - Telegram Bot API (bot info, recent updates, send message)
 *  - Google Services OAuth (Calendar events, Drive recent files, Gmail unread summary)
 *  - Scheduled Content Queue (prepare & track Instagram/YouTube posts)
 *
 * Security:
 *  - All OAuth tokens encrypted in memory using AES-256-GCM (encryptSecret/decryptSecret).
 *  - Never exposes secrets or raw access tokens to the browser.
 *  - Automatic retry with short backoff on recoverable HTTP 429/503/network errors.
 */
import crypto from 'node:crypto';
import type { Request, Response as ExpressResponse } from 'express';
import {
  INTEGRATION_REGISTRY,
  type IntegrationProviderId,
  type IntegrationStatusDTO,
  type ScheduledPostItem,
} from '../../shared/integrations.ts';
import { decryptSecret, encryptSecret } from '../ai/customProviders.ts';
import {
  createYouTubePlaylist,
  disconnectYouTube,
  getYouTubeAnalyticsSummary,
  getYouTubeChannelOverview,
  getYouTubeComments,
  getYouTubePlaylists,
  getYouTubeRecentVideos,
  getYouTubeStatus,
  replyToYouTubeComment,
} from '../youtube.ts';
import {
  consumeBrowserBoundOAuthState,
  createBrowserBoundOAuthState,
  getCallbackUrl,
} from './oauthState.ts';

interface StoredIntegrationToken {
  accessToken: ReturnType<typeof encryptSecret>;
  refreshToken?: ReturnType<typeof encryptSecret> | null;
  expiresAt?: number;
  accountLabel: string;
  accountId?: string;
  extraId?: string; // e.g. Instagram business account ID
  grantedScopes: string[];
  connectedAt: number;
}

const g = globalThis as typeof globalThis & {
  __sentinelIntegrationTokens?: Map<string, StoredIntegrationToken>;
  __sentinelIntegrationErrors?: Map<string, string>;
  __sentinelScheduledPosts?: ScheduledPostItem[];
};

const tokenStore = (g.__sentinelIntegrationTokens ??= new Map());
const errorStore = (g.__sentinelIntegrationErrors ??= new Map());
const scheduledQueue = (g.__sentinelScheduledPosts ??= []);

/**
 * Recoverable fetch helper with bounded retries for transient 429/502/503/504 errors.
 */
async function fetchWithRetry(url: string, init: RequestInit, maxRetries = 2): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(url, { ...init, signal: controller.signal });
        if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        return res;
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Network request failed.');
}

function getMissingEnvVars(envVars: string[]): string[] {
  return envVars.filter((name) => !process.env[name]?.trim());
}

export function listAllIntegrationStatuses(): IntegrationStatusDTO[] {
  const ytStatus = getYouTubeStatus();
  return INTEGRATION_REGISTRY.map((meta) => {
    const missingEnvVars = getMissingEnvVars(meta.envVars);
    const configured = missingEnvVars.length === 0;
    const redirectUri = meta.callbackPath ? getCallbackUrl(meta.callbackPath) : undefined;

    if (meta.id === 'youtube') {
      return {
        id: meta.id,
        name: meta.name,
        tagline: meta.tagline,
        authKind: meta.authKind,
        configured: ytStatus.configured,
        connected: ytStatus.connected,
        accountLabel: ytStatus.channelTitle,
        grantedScopes: ytStatus.grantedScopes,
        requiredScopes: meta.requiredScopes,
        redirectUri: ytStatus.redirectUri,
        envVars: meta.envVars,
        optionalEnvVars: meta.optionalEnvVars ?? [],
        missingEnvVars,
        registrationUrl: meta.registrationUrl,
        freeQuotaNote: meta.freeQuotaNote,
        capabilities: meta.capabilities,
        lastError: errorStore.get('youtube') ?? null,
        connectedAt: ytStatus.connectedAt,
      };
    }

    if (meta.id === 'telegram') {
      return {
        id: meta.id,
        name: meta.name,
        tagline: meta.tagline,
        authKind: meta.authKind,
        configured,
        connected: configured,
        accountLabel: configured ? 'Bot Token Configured' : undefined,
        grantedScopes: configured ? ['Telegram Bot API'] : [],
        requiredScopes: meta.requiredScopes,
        envVars: meta.envVars,
        optionalEnvVars: meta.optionalEnvVars ?? [],
        missingEnvVars,
        registrationUrl: meta.registrationUrl,
        freeQuotaNote: meta.freeQuotaNote,
        capabilities: meta.capabilities,
        lastError: errorStore.get('telegram') ?? null,
        connectedAt: null,
      };
    }

    const tok = tokenStore.get(meta.id);
    return {
      id: meta.id,
      name: meta.name,
      tagline: meta.tagline,
      authKind: meta.authKind,
      configured,
      connected: Boolean(tok),
      accountLabel: tok?.accountLabel,
      grantedScopes: tok?.grantedScopes ?? [],
      requiredScopes: meta.requiredScopes,
      redirectUri,
      envVars: meta.envVars,
      optionalEnvVars: meta.optionalEnvVars ?? [],
      missingEnvVars,
      registrationUrl: meta.registrationUrl,
      freeQuotaNote: meta.freeQuotaNote,
      capabilities: meta.capabilities,
      lastError: errorStore.get(meta.id) ?? null,
      connectedAt: tok?.connectedAt ?? null,
    };
  });
}

export function disconnectIntegration(provider: IntegrationProviderId): void {
  errorStore.delete(provider);
  if (provider === 'youtube') {
    disconnectYouTube();
    return;
  }
  tokenStore.delete(provider);
}

export function buildProviderAuthUrl(
  provider: IntegrationProviderId,
  res: ExpressResponse
): { ok: true; url: string } | { ok: false; error: string } {
  const meta = INTEGRATION_REGISTRY.find((m) => m.id === provider);
  if (!meta) return { ok: false, error: 'Unknown provider.' };
  const missing = getMissingEnvVars(meta.envVars);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Missing server environment variable(s): ${missing.join(', ')}. Add them in Render Environment or AI Studio Secrets.`,
    };
  }
  if (!meta.callbackPath) {
    return { ok: false, error: `${meta.name} uses a bot token instead of OAuth.` };
  }

  const state = createBrowserBoundOAuthState(provider, res, meta.callbackPath);
  const redirectUri = getCallbackUrl(meta.callbackPath);

  if (provider === 'instagram') {
    const params = new URLSearchParams({
      client_id: process.env['INSTAGRAM_APP_ID']!.trim(),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: meta.requiredScopes.join(','),
      state,
    });
    return { ok: true, url: `https://www.facebook.com/v20.0/dialog/oauth?${params.toString()}` };
  }

  if (provider === 'discord') {
    const params = new URLSearchParams({
      client_id: process.env['DISCORD_CLIENT_ID']!.trim(),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: meta.requiredScopes.join(' '),
      state,
    });
    return { ok: true, url: `https://discord.com/api/oauth2/authorize?${params.toString()}` };
  }

  if (provider === 'github') {
    const params = new URLSearchParams({
      client_id: process.env['GITHUB_CLIENT_ID']!.trim(),
      redirect_uri: redirectUri,
      scope: meta.requiredScopes.join(' '),
      state,
    });
    return { ok: true, url: `https://github.com/login/oauth/authorize?${params.toString()}` };
  }

  if (provider === 'google') {
    const params = new URLSearchParams({
      client_id: process.env['GOOGLE_SERVICES_CLIENT_ID']!.trim(),
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      scope: meta.requiredScopes.join(' '),
      state,
    });
    return { ok: true, url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` };
  }

  return { ok: false, error: 'Unsupported OAuth provider.' };
}

export async function completeProviderOAuthCallback(
  provider: Exclude<IntegrationProviderId, 'youtube' | 'telegram'>,
  req: Request,
  res: ExpressResponse
): Promise<{ ok: boolean; error?: string }> {
  const meta = INTEGRATION_REGISTRY.find((m) => m.id === provider);
  if (!meta?.callbackPath) return { ok: false, error: 'Invalid provider.' };

  const oauthErr = typeof req.query.error_description === 'string'
    ? req.query.error_description
    : typeof req.query.error === 'string'
      ? req.query.error
      : '';
  if (oauthErr) {
    errorStore.set(provider, oauthErr);
    return { ok: false, error: oauthErr };
  }

  const state = typeof req.query.state === 'string' ? req.query.state : undefined;
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const stateCheck = consumeBrowserBoundOAuthState(provider, state, req, res, meta.callbackPath);
  if (!stateCheck.ok) {
    errorStore.set(provider, stateCheck.error || 'State check failed.');
    return stateCheck;
  }
  if (!code) {
    return { ok: false, error: 'Missing authorization code.' };
  }

  const redirectUri = getCallbackUrl(meta.callbackPath);

  try {
    if (provider === 'instagram') {
      const tokenRes = await fetchWithRetry(
        `https://graph.facebook.com/v20.0/oauth/access_token?${new URLSearchParams({
          client_id: process.env['INSTAGRAM_APP_ID']!.trim(),
          client_secret: process.env['INSTAGRAM_APP_SECRET']!.trim(),
          redirect_uri: redirectUri,
          code,
        }).toString()}`,
        { method: 'GET' }
      );
      const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: { message?: string } };
      if (!tokenRes.ok || !tokenJson.access_token) {
        const msg = tokenJson.error?.message || `Meta token exchange failed (${tokenRes.status})`;
        errorStore.set('instagram', msg);
        return { ok: false, error: msg };
      }

      // Look up linked Facebook Page -> Instagram Business Account ID
      let igId: string | undefined;
      let label = 'Instagram Connected';
      try {
        const pagesRes = await fetchWithRetry(
          `https://graph.facebook.com/v20.0/me/accounts?fields=name,instagram_business_account{id,username}&access_token=${encodeURIComponent(
            tokenJson.access_token
          )}`,
          { method: 'GET' }
        );
        const pagesData = (await pagesRes.json()) as {
          data?: Array<{ name?: string; instagram_business_account?: { id?: string; username?: string } }>;
        };
        const found = (pagesData.data ?? []).find((p) => p.instagram_business_account?.id);
        if (found?.instagram_business_account?.id) {
          igId = found.instagram_business_account.id;
          label = found.instagram_business_account.username
            ? `@${found.instagram_business_account.username}`
            : found.name || label;
        } else {
          label = 'Meta Connected (link IG Business Account to a Page)';
        }
      } catch {
        // Non-fatal
      }

      tokenStore.set('instagram', {
        accessToken: encryptSecret(tokenJson.access_token),
        accountLabel: label,
        extraId: igId,
        grantedScopes: meta.requiredScopes,
        connectedAt: Date.now(),
      });
      errorStore.delete('instagram');
      return { ok: true };
    }

    if (provider === 'discord') {
      const tokenRes = await fetchWithRetry('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: process.env['DISCORD_CLIENT_ID']!.trim(),
          client_secret: process.env['DISCORD_CLIENT_SECRET']!.trim(),
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
      });
      const data = (await tokenRes.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error_description?: string };
      if (!tokenRes.ok || !data.access_token) {
        const msg = data.error_description || `Discord token exchange failed (${tokenRes.status})`;
        errorStore.set('discord', msg);
        return { ok: false, error: msg };
      }
      let label = 'Discord Connected';
      try {
        const meRes = await fetchWithRetry('https://discord.com/api/users/@me', {
          headers: { Authorization: `Bearer ${data.access_token}` },
        });
        if (meRes.ok) {
          const me = (await meRes.json()) as { username?: string; global_name?: string };
          label = me.global_name || me.username || label;
        }
      } catch {
        // Non-fatal
      }
      tokenStore.set('discord', {
        accessToken: encryptSecret(data.access_token),
        refreshToken: data.refresh_token ? encryptSecret(data.refresh_token) : null,
        expiresAt: Date.now() + (data.expires_in ?? 604800) * 1000,
        accountLabel: label,
        grantedScopes: (data.scope || '').split(/\s+/).filter(Boolean),
        connectedAt: Date.now(),
      });
      errorStore.delete('discord');
      return { ok: true };
    }

    if (provider === 'github') {
      const tokenRes = await fetchWithRetry('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: process.env['GITHUB_CLIENT_ID']!.trim(),
          client_secret: process.env['GITHUB_CLIENT_SECRET']!.trim(),
          code,
          redirect_uri: redirectUri,
        }),
      });
      const data = (await tokenRes.json()) as { access_token?: string; scope?: string; error_description?: string };
      if (!tokenRes.ok || !data.access_token) {
        const msg = data.error_description || `GitHub token exchange failed (${tokenRes.status})`;
        errorStore.set('github', msg);
        return { ok: false, error: msg };
      }
      let label = 'GitHub Connected';
      try {
        const meRes = await fetchWithRetry('https://api.github.com/user', {
          headers: {
            Authorization: `Bearer ${data.access_token}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'SENTINEL-Mark2',
          },
        });
        if (meRes.ok) {
          const me = (await meRes.json()) as { login?: string };
          label = me.login ? `@${me.login}` : label;
        }
      } catch {
        // Non-fatal
      }
      tokenStore.set('github', {
        accessToken: encryptSecret(data.access_token),
        accountLabel: label,
        grantedScopes: (data.scope || '').split(/[,\s]+/).filter(Boolean),
        connectedAt: Date.now(),
      });
      errorStore.delete('github');
      return { ok: true };
    }

    if (provider === 'google') {
      const tokenRes = await fetchWithRetry('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: process.env['GOOGLE_SERVICES_CLIENT_ID']!.trim(),
          client_secret: process.env['GOOGLE_SERVICES_CLIENT_SECRET']!.trim(),
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      const data = (await tokenRes.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error_description?: string };
      if (!tokenRes.ok || !data.access_token) {
        const msg = data.error_description || `Google token exchange failed (${tokenRes.status})`;
        errorStore.set('google', msg);
        return { ok: false, error: msg };
      }
      tokenStore.set('google', {
        accessToken: encryptSecret(data.access_token),
        refreshToken: data.refresh_token ? encryptSecret(data.refresh_token) : null,
        expiresAt: Date.now() + (data.expires_in ?? 3500) * 1000,
        accountLabel: 'Google Services Connected',
        grantedScopes: (data.scope || '').split(/\s+/).filter(Boolean),
        connectedAt: Date.now(),
      });
      errorStore.delete('google');
      return { ok: true };
    }

    return { ok: false, error: 'Unsupported provider.' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OAuth callback failed.';
    errorStore.set(provider, msg);
    return { ok: false, error: msg };
  }
}

// --- Scheduled Content Queue ---
export function listScheduledPosts(): ScheduledPostItem[] {
  return [...scheduledQueue].sort((a, b) => b.createdAt - a.createdAt);
}

export function createScheduledPost(input: {
  provider: 'youtube' | 'instagram';
  contentType: 'video' | 'short' | 'reel' | 'photo';
  title: string;
  caption: string;
  mediaUrl?: string;
  scheduledFor: string;
  note?: string;
}): ScheduledPostItem {
  const item: ScheduledPostItem = {
    id: `post_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    provider: input.provider,
    contentType: input.contentType,
    title: input.title.trim().slice(0, 120) || 'Untitled Post',
    caption: input.caption.trim().slice(0, 2200),
    mediaUrl: input.mediaUrl?.trim().slice(0, 500) || undefined,
    scheduledFor: input.scheduledFor.trim().slice(0, 80) || new Date(Date.now() + 86400_000).toISOString(),
    status: 'scheduled',
    createdAt: Date.now(),
    note: input.note?.trim().slice(0, 240) || undefined,
  };
  scheduledQueue.unshift(item);
  if (scheduledQueue.length > 50) scheduledQueue.length = 50;
  return item;
}

export function deleteScheduledPost(id: string): boolean {
  const idx = scheduledQueue.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  scheduledQueue.splice(idx, 1);
  return true;
}

// --- Unified Action Executor (Safe Reads Free, Writes Require approved === true) ---
export async function executeIntegrationAction(
  provider: IntegrationProviderId,
  action: string,
  params: Record<string, unknown>,
  approved: boolean
): Promise<{ ok: boolean; data?: unknown; error?: string; requiresConfirmation?: boolean }> {
  const writeActions = new Set([
    'reply_comment',
    'create_playlist',
    'publish_photo',
    'publish_reel',
    'send_message',
    'create_issue',
  ]);
  if (writeActions.has(action) && !approved) {
    return {
      ok: false,
      requiresConfirmation: true,
      error: `Explicit confirmation is required before executing "${action}" on ${provider}.`,
    };
  }

  try {
    // --- YOUTUBE ---
    if (provider === 'youtube') {
      if (action === 'channel_info') return await getYouTubeChannelOverview();
      if (action === 'recent_videos') return await getYouTubeRecentVideos(Number(params.maxResults) || 10);
      if (action === 'analytics') return await getYouTubeAnalyticsSummary(Number(params.days) || 28);
      if (action === 'comments') return await getYouTubeComments(Number(params.maxResults) || 15);
      if (action === 'playlists') return await getYouTubePlaylists(Number(params.maxResults) || 20);
      if (action === 'reply_comment') {
        const parentId = String(params.parentId || '');
        const text = String(params.text || '');
        if (!parentId || !text) return { ok: false, error: 'Comment ID and reply text are required.' };
        return await replyToYouTubeComment(parentId, text);
      }
      if (action === 'create_playlist') {
        const title = String(params.title || '').trim();
        if (!title) return { ok: false, error: 'Playlist title is required.' };
        const privacy =
          params.privacyStatus === 'public' || params.privacyStatus === 'unlisted'
            ? params.privacyStatus
            : 'private';
        return await createYouTubePlaylist({
          title,
          description: String(params.description || ''),
          privacyStatus: privacy,
        });
      }
    }

    // --- INSTAGRAM (Meta Graph API) ---
    if (provider === 'instagram') {
      const tok = tokenStore.get('instagram');
      if (!tok) return { ok: false, error: 'Instagram is not connected. Connect via Meta OAuth first.' };
      const accessToken = decryptSecret(tok.accessToken);
      const igId = tok.extraId;
      if (!igId) {
        return {
          ok: false,
          error: 'No Instagram Business/Creator account linked to a Facebook Page was found on this Meta login.',
        };
      }
      if (action === 'insights') {
        const res = await fetchWithRetry(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(
            igId
          )}?fields=username,followers_count,follows_count,media_count&access_token=${encodeURIComponent(accessToken)}`,
          { method: 'GET' }
        );
        const profile = (await res.json()) as Record<string, unknown>;
        if (!res.ok) return { ok: false, error: `Instagram API error (${res.status}).` };
        return { ok: true, data: profile };
      }
      if (action === 'recent_media') {
        const res = await fetchWithRetry(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(
            igId
          )}/media?fields=id,caption,media_type,permalink,timestamp,like_count,comments_count&limit=12&access_token=${encodeURIComponent(
            accessToken
          )}`,
          { method: 'GET' }
        );
        const media = await res.json();
        if (!res.ok) return { ok: false, error: `Instagram media error (${res.status}).` };
        return { ok: true, data: media };
      }
      if (action === 'publish_photo' || action === 'publish_reel') {
        const mediaUrl = String(params.mediaUrl || '').trim();
        const caption = String(params.caption || '').trim().slice(0, 2200);
        if (!mediaUrl.startsWith('https://')) {
          return { ok: false, error: 'Meta Graph API requires a publicly reachable https:// media URL.' };
        }
        const payload =
          action === 'publish_reel'
            ? new URLSearchParams({
                media_type: 'REELS',
                video_url: mediaUrl,
                caption,
                access_token: accessToken,
              })
            : new URLSearchParams({
                image_url: mediaUrl,
                caption,
                access_token: accessToken,
              });
        const createRes = await fetchWithRetry(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(igId)}/media`,
          { method: 'POST', body: payload }
        );
        const created = (await createRes.json()) as { id?: string; error?: { message?: string } };
        if (!createRes.ok || !created.id) {
          return { ok: false, error: created.error?.message || `Media container error (${createRes.status})` };
        }
        const pubRes = await fetchWithRetry(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(igId)}/media_publish`,
          {
            method: 'POST',
            body: new URLSearchParams({ creation_id: created.id, access_token: accessToken }),
          }
        );
        const pub = (await pubRes.json()) as { id?: string; error?: { message?: string } };
        if (!pubRes.ok || !pub.id) {
          return { ok: false, error: pub.error?.message || `Publish error (${pubRes.status})` };
        }
        return { ok: true, data: { publishedId: pub.id } };
      }
      if (action === 'reply_comment') {
        const commentId = String(params.commentId || '').trim();
        const message = String(params.message || '').trim().slice(0, 800);
        if (!commentId || !message) return { ok: false, error: 'Comment ID and reply message required.' };
        const res = await fetchWithRetry(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(commentId)}/replies`,
          { method: 'POST', body: new URLSearchParams({ message, access_token: accessToken }) }
        );
        const json = await res.json();
        return res.ok ? { ok: true, data: json } : { ok: false, error: `Reply failed (${res.status})` };
      }
    }

    // --- DISCORD ---
    if (provider === 'discord') {
      const tok = tokenStore.get('discord');
      if (action === 'guilds') {
        if (!tok) return { ok: false, error: 'Discord is not connected.' };
        const res = await fetchWithRetry('https://discord.com/api/users/@me/guilds', {
          headers: { Authorization: `Bearer ${decryptSecret(tok.accessToken)}` },
        });
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `Discord API error (${res.status}).` };
      }
      if (action === 'send_message') {
        const botToken = process.env['DISCORD_BOT_TOKEN']?.trim();
        const channelId = String(params.channelId || '').trim();
        const content = String(params.content || '').trim().slice(0, 2000);
        if (!botToken) return { ok: false, error: 'DISCORD_BOT_TOKEN is not set in server environment variables.' };
        if (!channelId || !content) return { ok: false, error: 'Channel ID and message content are required.' };
        const res = await fetchWithRetry(`https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bot ${botToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ content }),
        });
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `Discord send failed (${res.status}).` };
      }
    }

    // --- GITHUB ---
    if (provider === 'github') {
      const tok = tokenStore.get('github');
      if (!tok) return { ok: false, error: 'GitHub is not connected.' };
      const headers = {
        Authorization: `Bearer ${decryptSecret(tok.accessToken)}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SENTINEL-Mark2',
      };
      if (action === 'repos') {
        const res = await fetchWithRetry('https://api.github.com/user/repos?sort=updated&per_page=15', { headers });
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `GitHub API error (${res.status}).` };
      }
      if (action === 'workflows') {
        const repo = String(params.repo || 'discoward-nitro/Mark-2').trim();
        if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
          return { ok: false, error: 'Invalid repository format (expected owner/repo).' };
        }
        const res = await fetchWithRetry(`https://api.github.com/repos/${repo}/actions/runs?per_page=10`, { headers });
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `GitHub Actions error (${res.status}).` };
      }
      if (action === 'create_issue') {
        const repo = String(params.repo || '').trim();
        const title = String(params.title || '').trim().slice(0, 140);
        const body = String(params.body || '').trim().slice(0, 2000);
        if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo) || !title) {
          return { ok: false, error: 'Valid owner/repo and issue title are required.' };
        }
        const res = await fetchWithRetry(`https://api.github.com/repos/${repo}/issues`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, body }),
        });
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `GitHub issue failed (${res.status}).` };
      }
    }

    // --- TELEGRAM ---
    if (provider === 'telegram') {
      const botToken = process.env['TELEGRAM_BOT_TOKEN']?.trim();
      if (!botToken) return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not set in server environment variables.' };
      if (action === 'bot_info') {
        const res = await fetchWithRetry(`https://api.telegram.org/bot${botToken}/getMe`, { method: 'GET' });
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `Telegram API error (${res.status}).` };
      }
      if (action === 'updates') {
        const res = await fetchWithRetry(`https://api.telegram.org/bot${botToken}/getUpdates?limit=10`, { method: 'GET' });
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `Telegram updates error (${res.status}).` };
      }
      if (action === 'send_message') {
        const chatId = String(params.chatId || process.env['TELEGRAM_DEFAULT_CHAT_ID'] || '').trim();
        const text = String(params.text || '').trim().slice(0, 4000);
        if (!chatId || !text) return { ok: false, error: 'Telegram chat ID and message text are required.' };
        const res = await fetchWithRetry(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text }),
        });
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `Telegram send failed (${res.status}).` };
      }
    }

    // --- GOOGLE SERVICES ---
    if (provider === 'google') {
      const tok = tokenStore.get('google');
      if (!tok) return { ok: false, error: 'Google Services is not connected. Connect via OAuth first.' };
      const headers = { Authorization: `Bearer ${decryptSecret(tok.accessToken)}` };
      if (action === 'calendar_events') {
        const timeMin = new Date().toISOString();
        const res = await fetchWithRetry(
          `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=10&singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(
            timeMin
          )}`,
          { headers }
        );
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `Calendar API error (${res.status}).` };
      }
      if (action === 'drive_files') {
        const res = await fetchWithRetry(
          'https://www.googleapis.com/drive/v3/files?pageSize=12&orderBy=modifiedTime desc&fields=files(id,name,mimeType,modifiedTime,webViewLink)',
          { headers }
        );
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `Drive API error (${res.status}).` };
      }
      if (action === 'gmail_summary') {
        const res = await fetchWithRetry(
          'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=is:unread&maxResults=10',
          { headers }
        );
        const data = await res.json();
        return res.ok ? { ok: true, data } : { ok: false, error: `Gmail API error (${res.status}).` };
      }
    }

    return { ok: false, error: `Unsupported action "${action}" on ${provider}.` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Integration request failed.';
    errorStore.set(provider, msg);
    return { ok: false, error: msg };
  }
}
