/**
 * SENTINEL Universal API Integrations — Shared Registry & Contracts.
 * Covers official free-tier APIs: YouTube, Instagram (Meta Graph API), Discord,
 * GitHub, Telegram, and Google Services.
 *
 * Security:
 * - Zero secrets ever enter this file or browser code.
 * - Sensitive/write/publish/schedule actions always require explicit user confirmation.
 */

export type IntegrationProviderId =
  | 'youtube'
  | 'instagram'
  | 'discord'
  | 'github'
  | 'telegram'
  | 'google';

export interface IntegrationProviderMeta {
  id: IntegrationProviderId;
  name: string;
  tagline: string;
  authKind: 'oauth2' | 'bot_token';
  callbackPath?: string;
  envVars: string[];
  optionalEnvVars?: string[];
  registrationUrl: string;
  requiredScopes: string[];
  freeQuotaNote: string;
  capabilities: string[];
}

export const INTEGRATION_REGISTRY: IntegrationProviderMeta[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    tagline: 'Videos, Shorts, analytics, comments & playlists',
    authKind: 'oauth2',
    callbackPath: '/api/youtube/callback',
    envVars: ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
    registrationUrl: 'https://console.cloud.google.com/apis/credentials',
    requiredScopes: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/youtube.force-ssl',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ],
    freeQuotaNote: 'Free default quota: 10,000 units/day (video upload ≈ 1,600 units, reads ≈ 1–5 units).',
    capabilities: [
      'Upload videos & Shorts (confirmation required)',
      'Channel info & subscriber statistics',
      'Video statistics & authorized analytics',
      'Read comments & post replies (confirmation required)',
      'List & create playlists (confirmation required)',
    ],
  },
  {
    id: 'instagram',
    name: 'Instagram (Meta)',
    tagline: 'Photos, Reels, insights, comments & scheduling',
    authKind: 'oauth2',
    callbackPath: '/api/integrations/instagram/callback',
    envVars: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'],
    registrationUrl: 'https://developers.facebook.com/apps/',
    requiredScopes: [
      'instagram_basic',
      'instagram_content_publish',
      'instagram_manage_insights',
      'instagram_manage_comments',
      'pages_show_list',
      'pages_read_engagement',
    ],
    freeQuotaNote: 'Free Meta Graph API; requires Instagram Business/Creator account linked to a Facebook Page. Publish limit: 50 posts/24h.',
    capabilities: [
      'Publish photos, videos & Reels via public HTTPS media URL (confirmation required)',
      'Account profile & insights (reach, impressions, followers)',
      'Read & reply to media comments (confirmation required)',
      'Prepare & schedule content queue',
    ],
  },
  {
    id: 'discord',
    name: 'Discord',
    tagline: 'Servers, channels & approved bot messages',
    authKind: 'oauth2',
    callbackPath: '/api/integrations/discord/callback',
    envVars: ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET'],
    optionalEnvVars: ['DISCORD_BOT_TOKEN'],
    registrationUrl: 'https://discord.com/developers/applications',
    requiredScopes: ['identify', 'guilds'],
    freeQuotaNote: '100% free official API with per-route rate limits (50 req/sec global).',
    capabilities: [
      'Read authorized user profile & guild list',
      'List server channels (with optional DISCORD_BOT_TOKEN)',
      'Send approved bot messages (confirmation required)',
    ],
  },
  {
    id: 'github',
    name: 'GitHub',
    tagline: 'Repos, issues, Mark-2 commits & Android Actions',
    authKind: 'oauth2',
    callbackPath: '/api/integrations/github/callback',
    envVars: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
    registrationUrl: 'https://github.com/settings/developers',
    requiredScopes: ['read:user', 'repo'],
    freeQuotaNote: 'Free tier: 5,000 authenticated API requests/hour.',
    capabilities: [
      'List repositories & recent commits',
      'Inspect GitHub Actions workflow runs (e.g. sentinel-android)',
      'Read open issues & create issues (confirmation required)',
    ],
  },
  {
    id: 'telegram',
    name: 'Telegram',
    tagline: 'Bot status, recent updates & approved messages',
    authKind: 'bot_token',
    envVars: ['TELEGRAM_BOT_TOKEN'],
    optionalEnvVars: ['TELEGRAM_DEFAULT_CHAT_ID'],
    registrationUrl: 'https://t.me/BotFather',
    requiredScopes: ['Bot token created via @BotFather (free, no OAuth redirect needed)'],
    freeQuotaNote: '100% free official Bot API (≈ 30 messages/sec broadcast limit).',
    capabilities: [
      'Verify bot identity & connectivity',
      'Read recent incoming bot messages',
      'Send message to authorized chat ID (confirmation required)',
    ],
  },
  {
    id: 'google',
    name: 'Google Services',
    tagline: 'Calendar events, Drive files & Gmail summary',
    authKind: 'oauth2',
    callbackPath: '/api/integrations/google/callback',
    envVars: ['GOOGLE_SERVICES_CLIENT_ID', 'GOOGLE_SERVICES_CLIENT_SECRET'],
    registrationUrl: 'https://console.cloud.google.com/apis/credentials',
    requiredScopes: [
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
      'https://www.googleapis.com/auth/gmail.readonly',
    ],
    freeQuotaNote: 'Free standard quotas (Calendar: 1M/day, Drive: generous free quota, Gmail: 250 quota units/sec). Requires enabling APIs in Cloud Console.',
    capabilities: [
      'List upcoming Google Calendar events',
      'List recent Google Drive files',
      'Read Gmail unread count & recent message subjects',
    ],
  },
];

export interface IntegrationStatusDTO {
  id: IntegrationProviderId;
  name: string;
  tagline: string;
  authKind: 'oauth2' | 'bot_token';
  configured: boolean;
  connected: boolean;
  accountLabel?: string;
  grantedScopes: string[];
  requiredScopes: string[];
  redirectUri?: string;
  envVars: string[];
  optionalEnvVars: string[];
  missingEnvVars: string[];
  registrationUrl: string;
  freeQuotaNote: string;
  capabilities: string[];
  lastError?: string | null;
  connectedAt?: number | null;
}

export interface ScheduledPostItem {
  id: string;
  provider: 'youtube' | 'instagram';
  contentType: 'video' | 'short' | 'reel' | 'photo';
  title: string;
  caption: string;
  mediaUrl?: string;
  scheduledFor: string; // ISO string or readable timestamp
  status: 'scheduled' | 'draft' | 'published' | 'failed';
  createdAt: number;
  note?: string;
}

export interface IntegrationCommandPlan {
  understood: boolean;
  provider: IntegrationProviderId | 'schedule' | 'none';
  action: string;
  summary: string;
  params: Record<string, string | number | boolean>;
  requiresConfirmation: boolean;
  confirmationReason?: string;
  canExecuteNow: boolean;
  missingRequirement?: string;
}
