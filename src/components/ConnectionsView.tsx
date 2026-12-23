import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  PlugZap,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react';
import type {
  IntegrationCommandPlan,
  IntegrationProviderId,
  IntegrationStatusDTO,
  ScheduledPostItem,
} from '../../shared/integrations';

interface ConnectionsViewProps {
  sessionToken: string;
  isOnline: boolean;
  onLogActivity: (title: string, details: string, status: 'ok' | 'approved' | 'error') => void;
}

const QUICK_COMMANDS = [
  'Show my YouTube channel analytics',
  'Check my latest YouTube comments',
  'Prepare an Instagram Reel for tomorrow',
  'Check my GitHub Actions runs for sentinel-android',
  'Show my upcoming Google Calendar events',
];

const QUICK_ACTIONS_BY_PROVIDER: Partial<
  Record<IntegrationProviderId, Array<{ label: string; action: string; params?: Record<string, unknown> }>>
> = {
  youtube: [
    { label: 'Channel Info', action: 'channel_info' },
    { label: 'Recent Videos', action: 'recent_videos' },
    { label: '28d Analytics', action: 'analytics', params: { days: 28 } },
    { label: 'Comments', action: 'comments' },
    { label: 'Playlists', action: 'playlists' },
  ],
  instagram: [
    { label: 'Insights', action: 'insights' },
    { label: 'Recent Media', action: 'recent_media' },
  ],
  discord: [{ label: 'Servers', action: 'guilds' }],
  github: [
    { label: 'Repos', action: 'repos' },
    { label: 'Mark-2 Actions', action: 'workflows', params: { repo: 'discoward-nitro/Mark-2' } },
  ],
  telegram: [
    { label: 'Bot Info', action: 'bot_info' },
    { label: 'Recent Updates', action: 'updates' },
  ],
  google: [
    { label: 'Calendar', action: 'calendar_events' },
    { label: 'Drive Files', action: 'drive_files' },
    { label: 'Gmail Unread', action: 'gmail_summary' },
  ],
};

export const ConnectionsView: React.FC<ConnectionsViewProps> = ({
  sessionToken,
  isOnline,
  onLogActivity,
}) => {
  const [integrations, setIntegrations] = useState<IntegrationStatusDTO[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPostItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionOutput, setActionOutput] = useState<{ title: string; data: unknown } | null>(null);

  // Natural Language Command state
  const [commandInput, setCommandInput] = useState('');
  const [commandLoading, setCommandLoading] = useState(false);
  const [pendingPlan, setPendingPlan] = useState<IntegrationCommandPlan | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Schedule post draft form
  const [draftProvider, setDraftProvider] = useState<'instagram' | 'youtube'>('instagram');
  const [draftType, setDraftType] = useState<'reel' | 'photo' | 'short' | 'video'>('reel');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCaption, setDraftCaption] = useState('');
  const [draftWhen, setDraftWhen] = useState(() =>
    new Date(Date.now() + 86400_000).toISOString().slice(0, 16)
  );

  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<number | null>(null);

  const fetchStatuses = useCallback(async () => {
    if (!sessionToken || !isOnline) return;
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/integrations', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const json = (await res.json()) as {
        integrations?: IntegrationStatusDTO[];
        scheduledPosts?: ScheduledPostItem[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Failed to load integrations.');
      setIntegrations(json.integrations ?? []);
      setScheduledPosts(json.scheduledPosts ?? []);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to fetch integrations.');
    } finally {
      setLoading(false);
    }
  }, [sessionToken, isOnline]);

  useEffect(() => {
    void fetchStatuses();
  }, [fetchStatuses]);

  // Strict same-origin OAuth popup listener
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source && event.source !== popupRef.current) return;
      const data = event.data as { type?: string; provider?: string; error?: string } | null;
      if (!data?.type) return;

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        setConnectingId(null);
        setErrorBanner(null);
        if (pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        onLogActivity('Integration Connected', `Connected ${data.provider || 'account'} via OAuth.`, 'approved');
        void fetchStatuses();
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        setConnectingId(null);
        if (pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        setErrorBanner(data.error || 'OAuth authorization failed.');
        onLogActivity('Integration Error', data.error || 'OAuth failed.', 'error');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [fetchStatuses, onLogActivity]);

  const handleConnect = async (provider: IntegrationProviderId) => {
    setErrorBanner(null);
    setConnectingId(provider);
    try {
      const res = await fetch(`/api/integrations/${provider}/auth-url`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
        credentials: 'include',
      });
      const json = (await res.json()) as { ok?: boolean; url?: string; error?: string };
      if (!res.ok || !json.url) {
        setConnectingId(null);
        setErrorBanner(json.error || `Cannot start ${provider} OAuth.`);
        return;
      }
      const win = window.open(json.url, 'sentinel_oauth_popup', 'width=600,height=720');
      if (!win) {
        setConnectingId(null);
        setErrorBanner('Popup blocked. Please allow popups for this site and click Connect again.');
        return;
      }
      popupRef.current = win;
      if (pollRef.current) window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(() => {
        if (win.closed) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          pollRef.current = null;
          setConnectingId(null);
          void fetchStatuses();
        }
      }, 600);
    } catch (err) {
      setConnectingId(null);
      setErrorBanner(err instanceof Error ? err.message : 'Connection failed.');
    }
  };

  const handleDisconnect = async (provider: IntegrationProviderId) => {
    try {
      const res = await fetch(`/api/integrations/${provider}/disconnect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const json = (await res.json()) as { integrations?: IntegrationStatusDTO[] };
      if (json.integrations) setIntegrations(json.integrations);
      onLogActivity('Integration Disconnected', `Disconnected ${provider}.`, 'ok');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Disconnect failed.');
    }
  };

  const runQuickAction = async (
    provider: IntegrationProviderId,
    action: string,
    params: Record<string, unknown> = {},
    approved = false
  ) => {
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/integrations/${provider}/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ action, params, approved }),
      });
      const json = (await res.json()) as { ok?: boolean; data?: unknown; error?: string; channel?: unknown; videos?: unknown; metrics?: unknown; comments?: unknown; playlists?: unknown };
      if (!res.ok || json.ok === false) {
        setErrorBanner(json.error || 'Action failed.');
        return;
      }
      setActionOutput({ title: `${provider.toUpperCase()} · ${action}`, data: json.data ?? json });
      onLogActivity('Integration Action', `${provider}:${action}`, approved ? 'approved' : 'ok');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleRunCommand = async (raw?: string) => {
    const text = (raw ?? commandInput).trim();
    if (!text) return;
    setCommandInput(text);
    setCommandLoading(true);
    setErrorBanner(null);
    setPendingPlan(null);
    try {
      const res = await fetch('/api/integrations/command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ command: text }),
      });
      const json = (await res.json()) as {
        plan?: IntegrationCommandPlan;
        autoResult?: unknown;
        autoError?: string | null;
        error?: string;
      };
      if (!res.ok || !json.plan) {
        setErrorBanner(json.error || 'Could not interpret command.');
        return;
      }
      if (json.autoResult) {
        setActionOutput({
          title: `${json.plan.provider.toUpperCase()} · ${json.plan.action}`,
          data: json.autoResult,
        });
      }
      if (json.autoError) setErrorBanner(json.autoError);
      setPendingPlan(json.plan);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Command failed.');
    } finally {
      setCommandLoading(false);
    }
  };

  const handleConfirmPlan = async () => {
    if (!pendingPlan) return;
    setConfirmBusy(true);
    setErrorBanner(null);
    try {
      if (pendingPlan.provider === 'schedule') {
        const res = await fetch('/api/integrations/schedule', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            provider: pendingPlan.params.provider === 'youtube' ? 'youtube' : 'instagram',
            contentType: pendingPlan.params.contentType || 'reel',
            title: String(pendingPlan.params.title || 'Scheduled Content'),
            caption: String(pendingPlan.params.caption || ''),
            scheduledFor: String(
              pendingPlan.params.scheduledFor || new Date(Date.now() + 86400_000).toISOString().slice(0, 16)
            ),
          }),
        });
        const json = (await res.json()) as { scheduledPosts?: ScheduledPostItem[]; error?: string };
        if (!res.ok) throw new Error(json.error || 'Failed to schedule post.');
        if (json.scheduledPosts) setScheduledPosts(json.scheduledPosts);
        onLogActivity('Content Scheduled', pendingPlan.summary, 'approved');
        setPendingPlan(null);
        return;
      }
      if (pendingPlan.provider !== 'none') {
        await runQuickAction(pendingPlan.provider, pendingPlan.action, pendingPlan.params, true);
      }
      setPendingPlan(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Execution failed.');
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleAddScheduledPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    try {
      const res = await fetch('/api/integrations/schedule', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          provider: draftProvider,
          contentType: draftType,
          title: draftTitle.trim(),
          caption: draftCaption.trim(),
          scheduledFor: draftWhen,
        }),
      });
      const json = (await res.json()) as { scheduledPosts?: ScheduledPostItem[]; error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not schedule post.');
      setScheduledPosts(json.scheduledPosts ?? []);
      setDraftTitle('');
      setDraftCaption('');
      onLogActivity('Post Queued', `${draftProvider} ${draftType}: ${draftTitle.trim()}`, 'ok');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to queue post.');
    }
  };

  const handleDeleteScheduled = async (id: string) => {
    const res = await fetch(`/api/integrations/schedule/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    const json = (await res.json()) as { scheduledPosts?: ScheduledPostItem[] };
    if (json.scheduledPosts) setScheduledPosts(json.scheduledPosts);
  };

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4">
      <div className="max-w-5xl mx-auto space-y-5 pb-12">
        {/* Header */}
        <div className="holo-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] hud-accent-text">
              <PlugZap className="w-4 h-4" />
              Universal App Control Hub
            </div>
            <h1 className="holo-heading text-lg sm:text-xl font-bold text-white">Connections Manager</h1>
            <p className="text-xs text-slate-300">
              Official free-tier APIs only. Credentials live strictly in server environment variables — never in frontend code or APK files.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchStatuses()}
            disabled={loading || !isOnline}
            className="min-h-[40px] px-3.5 border border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white text-xs font-mono uppercase tracking-wider flex items-center gap-2 disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {errorBanner && (
          <div className="holo-panel p-3 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
            <span>{errorBanner}</span>
          </div>
        )}

        {/* Natural Language Command Bar */}
        <div className="holo-panel p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 hud-accent-text" />
            <h2 className="holo-heading text-xs uppercase tracking-widest text-white">
              Natural Language Control
            </h2>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleRunCommand();
              }}
              placeholder='Try: "Show my YouTube channel analytics" or "Prepare an Instagram Reel"'
              className="flex-1 min-h-[42px] px-3 bg-black/45 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
            />
            <button
              type="button"
              onClick={() => void handleRunCommand()}
              disabled={commandLoading || !isOnline}
              className="min-h-[42px] px-4 bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] text-white text-xs font-mono uppercase tracking-wider disabled:opacity-50"
            >
              {commandLoading ? 'Planning…' : 'Execute'}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => void handleRunCommand(cmd)}
                className="px-2.5 py-1 text-[11px] border border-white/10 bg-black/30 text-slate-300 hover:text-white hover:border-[var(--hud-border)]"
              >
                {cmd}
              </button>
            ))}
          </div>

          {pendingPlan && (
            <div className="p-3 bg-black/45 border border-[var(--hud-border-strong)] space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono uppercase hud-accent-text">
                  Plan · {pendingPlan.provider} → {pendingPlan.action}
                </span>
                {pendingPlan.requiresConfirmation && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase border border-amber-500/40 text-amber-200 bg-amber-500/15">
                    Approval Needed
                  </span>
                )}
              </div>
              <p className="text-slate-200">{pendingPlan.summary}</p>
              {pendingPlan.missingRequirement && (
                <p className="text-rose-300">{pendingPlan.missingRequirement}</p>
              )}
              {pendingPlan.requiresConfirmation && pendingPlan.canExecuteNow && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleConfirmPlan()}
                    disabled={confirmBusy}
                    className="min-h-[36px] px-3 bg-emerald-500/20 border border-emerald-500/45 text-emerald-200 font-mono uppercase text-[11px]"
                  >
                    {confirmBusy ? 'Running…' : 'Approve & Run'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingPlan(null)}
                    className="min-h-[36px] px-3 border border-white/15 text-slate-300 font-mono uppercase text-[11px]"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          {actionOutput && (
            <div className="p-3 bg-black/55 border border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase hud-accent-text">{actionOutput.title}</span>
                <button
                  type="button"
                  onClick={() => setActionOutput(null)}
                  className="text-[11px] text-slate-400 hover:text-white"
                >
                  Clear
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-200 max-h-56 overflow-auto whitespace-pre-wrap break-words">
                {JSON.stringify(actionOutput.data, null, 2)}
              </pre>
            </div>
          )}
        </div>

        {/* Provider Cards */}
        <div className="grid md:grid-cols-2 gap-3.5">
          {integrations.map((item) => {
            const quickActions = QUICK_ACTIONS_BY_PROVIDER[item.id] ?? [];
            const callbackDisplay = item.redirectUri
              ? `${window.location.origin}${new URL(item.redirectUri, window.location.origin).pathname}`
              : null;

            return (
              <div key={item.id} className="holo-panel p-4 space-y-3 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-white">{item.name}</h3>
                      {item.connected ? (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Connected
                        </span>
                      ) : item.configured ? (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase bg-sky-500/15 border border-sky-500/35 text-sky-300">
                          Ready
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase bg-rose-500/15 border border-rose-500/35 text-rose-300">
                          Missing Env
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">{item.tagline}</p>
                    {item.accountLabel && (
                      <div className="text-[11px] font-mono text-emerald-300 mt-1">{item.accountLabel}</div>
                    )}
                  </div>
                  <a
                    href={item.registrationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-mono text-slate-400 hover:text-white flex items-center gap-1 shrink-0"
                  >
                    Docs <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <ul className="text-[11px] text-slate-300 space-y-0.5 list-disc list-inside">
                  {item.capabilities.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>

                <div className="p-2.5 bg-black/35 border border-white/10 text-[11px] space-y-1.5">
                  <div className="font-mono text-slate-400">
                    Env vars:{' '}
                    <span className={item.missingEnvVars.length === 0 ? 'text-emerald-300' : 'text-amber-300'}>
                      {item.envVars.join(', ')}
                    </span>
                  </div>
                  {item.optionalEnvVars.length > 0 && (
                    <div className="font-mono text-slate-500">
                      Optional: {item.optionalEnvVars.join(', ')}
                    </div>
                  )}
                  {callbackDisplay && (
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-slate-400 truncate flex-1">
                        Callback: {callbackDisplay}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(item.id, callbackDisplay)}
                        className="text-[10px] font-mono hud-accent-text flex items-center gap-1 shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedKey === item.id ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}
                  <div className="text-[10px] text-slate-400">{item.freeQuotaNote}</div>
                </div>

                {item.lastError && (
                  <div className="text-[11px] text-rose-300 font-mono">Error: {item.lastError}</div>
                )}

                {item.grantedScopes.length > 0 && (
                  <div className="flex items-start gap-1.5 text-[10px] text-slate-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                    <span className="truncate">Granted: {item.grantedScopes.join(', ')}</span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 mt-auto pt-1">
                  {item.authKind === 'oauth2' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleConnect(item.id)}
                        disabled={connectingId === item.id || !item.configured}
                        className="min-h-[36px] px-3 bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] text-white text-xs font-mono uppercase flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        {connectingId === item.id
                          ? 'Connecting…'
                          : item.connected
                            ? 'Reconnect'
                            : 'Connect'}
                      </button>
                      {item.connected && (
                        <button
                          type="button"
                          onClick={() => void handleDisconnect(item.id)}
                          className="min-h-[36px] px-3 border border-rose-500/40 text-rose-200 text-xs font-mono uppercase flex items-center gap-1.5"
                        >
                          <Unplug className="w-3.5 h-3.5" />
                          Disconnect
                        </button>
                      )}
                    </>
                  )}

                  {item.connected &&
                    quickActions.map((qa) => (
                      <button
                        key={qa.action}
                        type="button"
                        onClick={() => void runQuickAction(item.id, qa.action, qa.params ?? {})}
                        className="min-h-[32px] px-2.5 border border-white/15 bg-black/35 text-[11px] font-mono text-slate-200 hover:border-[var(--hud-border-strong)]"
                      >
                        {qa.label}
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Scheduled Content Queue (YouTube / Instagram) */}
        <div className="holo-panel p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 hud-accent-text" />
            <h2 className="holo-heading text-xs uppercase tracking-widest text-white">
              Scheduled Posts &amp; Reels Queue
            </h2>
          </div>
          <form onSubmit={handleAddScheduledPost} className="grid sm:grid-cols-2 gap-2.5 text-xs">
            <select
              value={draftProvider}
              onChange={(e) => setDraftProvider(e.target.value as 'instagram' | 'youtube')}
              className="min-h-[40px] px-3 bg-black/45 border border-white/15 text-white"
            >
              <option value="instagram">Instagram</option>
              <option value="youtube">YouTube</option>
            </select>
            <select
              value={draftType}
              onChange={(e) => setDraftType(e.target.value as 'reel' | 'photo' | 'short' | 'video')}
              className="min-h-[40px] px-3 bg-black/45 border border-white/15 text-white"
            >
              <option value="reel">Reel</option>
              <option value="photo">Photo</option>
              <option value="short">Short</option>
              <option value="video">Video</option>
            </select>
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="Post title"
              className="min-h-[40px] px-3 bg-black/45 border border-white/15 text-white placeholder:text-slate-500"
            />
            <input
              type="datetime-local"
              value={draftWhen}
              onChange={(e) => setDraftWhen(e.target.value)}
              className="min-h-[40px] px-3 bg-black/45 border border-white/15 text-white"
            />
            <textarea
              rows={2}
              value={draftCaption}
              onChange={(e) => setDraftCaption(e.target.value)}
              placeholder="Caption, hashtags, or description..."
              className="sm:col-span-2 p-2.5 bg-black/45 border border-white/15 text-white placeholder:text-slate-500"
            />
            <button
              type="submit"
              className="sm:col-span-2 min-h-[40px] bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] text-white font-mono uppercase tracking-wider"
            >
              Save to Schedule Queue
            </button>
          </form>

          {scheduledPosts.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {scheduledPosts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 p-2.5 bg-black/35 border border-white/10 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">
                      [{p.provider.toUpperCase()} {p.contentType.toUpperCase()}] {p.title}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      {p.scheduledFor} · {p.status}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteScheduled(p.id)}
                    aria-label="Remove scheduled post"
                    className="p-1.5 text-slate-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
