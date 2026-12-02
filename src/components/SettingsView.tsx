import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Check,
  Cloud,
  CloudOff,
  Cpu,
  Download,
  Film,
  LogOut,
  Mic,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ActivityKind, ActivityLogEntry } from '../../shared/activityLog';
import { PHASE_FEATURE_FLAGS } from '../../shared/featureFlags';
import {
  MODE_META,
  type AssistantMode,
  type MemoryAutoSaveMode,
  type PersonaConfig,
} from '../../shared/persona';
import type {
  AvailableModelOption,
  ProviderDiagnostic,
  ProviderErrorCode,
  VideoProviderStatus,
} from '../../shared/phases';
import type { CustomTtsStatus, VoicePackClipMeta } from '../../shared/workflows';
import type { VoiceOption } from '../hooks/useSpeech';
import { CoreLogo } from './CoreLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { VoiceStudioPanel } from './VoiceStudioPanel';

export type SettingsSubTab = 'general' | 'modes' | 'voice' | 'models' | 'video' | 'activity';

interface SettingsViewProps {
  initialSubTab?: SettingsSubTab;
  persona: PersonaConfig;
  models: AvailableModelOption[];
  providerDiagnostics: ProviderDiagnostic[];
  recommendedDefaultModelId: string;
  lastDiscoveryAt: number;
  modelsLoading: boolean;
  videoProvider: VideoProviderStatus;
  ttsProvider: CustomTtsStatus;
  voiceClips: VoicePackClipMeta[];
  activityLog: ActivityLogEntry[];
  sessionToken: string;
  availableVoices: VoiceOption[];
  ttsSupported: boolean;
  isSpeaking: boolean;
  speakingMessageId: string | null;
  firebaseConfigured: boolean;
  firebaseUserEmail: string | null;
  firebaseSyncStatus: string;
  onUpdatePersona: (next: PersonaConfig) => Promise<void> | void;
  onModelsUpdated: (models: AvailableModelOption[]) => void;
  onVideoProviderUpdated: (status: VideoProviderStatus) => void;
  onTtsProviderUpdated: (status: CustomTtsStatus) => void;
  onVoiceClipsChanged: (clips: VoicePackClipMeta[]) => void;
  onRefreshModels: (forceRefresh?: boolean) => Promise<void>;
  onClearActivityLog: () => void;
  onTestVoice: () => void;
  onPreviewModeVoice?: (mode: AssistantMode) => void;
  onTestCustomTts: () => void;
  onPlayClip: (clipId: string) => Promise<boolean>;
  onStopSpeaking: () => void;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onClearMemory: () => Promise<void>;
  onClearChats: () => Promise<void>;
  onExportData: () => void;
  onImportData: (jsonText: string) => Promise<string>;
  onLockApp: () => Promise<void>;
  onRevokeAllSessions: () => Promise<void>;
}

const MEMORY_AUTO_SAVE_OPTIONS: Array<{
  id: MemoryAutoSaveMode;
  label: string;
  desc: string;
}> = [
  { id: 'ask', label: 'Ask first', desc: 'Shows a "Save this?" card before saving facts.' },
  { id: 'auto', label: 'Auto', desc: 'Saves safe facts and preferences automatically.' },
  { id: 'off', label: 'Off', desc: 'Only saves memories you add manually.' },
];

const SPEECH_SPEEDS = [0.75, 0.9, 1.0, 1.15, 1.3, 1.5];

function formatErrorCodeBadge(code?: ProviderErrorCode | 'ok' | null): {
  text: string;
  toneClass: string;
} {
  switch (code) {
    case 'ok':
      return { text: 'Working', toneClass: 'hud-accent-text' };
    case 'missing_key':
      return { text: 'Missing key', toneClass: 'text-slate-400' };
    case 'invalid_key':
      return { text: 'Invalid key', toneClass: 'text-red-300' };
    case 'model_not_found':
      return { text: 'Model not found', toneClass: 'text-rose-300' };
    case 'quota':
      return { text: 'Quota exceeded', toneClass: 'text-rose-300' };
    case 'region_not_supported':
      return { text: 'Region not supported', toneClass: 'text-red-300' };
    case 'overloaded':
      return { text: 'Overloaded (503)', toneClass: 'text-rose-300' };
    case 'network_error':
      return { text: 'Connection error', toneClass: 'text-rose-300' };
    case 'error':
      return { text: 'Provider error', toneClass: 'text-red-300' };
    default:
      return { text: 'Not checked', toneClass: 'text-slate-400' };
  }
}

function healthLabel(model: AvailableModelOption): { text: string; toneClass: string } {
  const errCode = model.health?.errorCode;
  if (errCode) {
    return formatErrorCodeBadge(errCode);
  }
  const status = model.health?.status;
  if (!model.available || status === 'unconfigured') {
    return { text: 'Missing key', toneClass: 'text-slate-400' };
  }
  if (status === 'cooldown') {
    return { text: 'Quota exceeded', toneClass: 'text-rose-300' };
  }
  if (status === 'degraded') {
    return { text: 'Degraded', toneClass: 'text-red-300' };
  }
  if (model.verifiedWithKey) {
    const ms = model.health?.lastLatencyMs;
    return {
      text: ms ? `Works with key (${ms}ms)` : 'Works with key',
      toneClass: 'hud-accent-text',
    };
  }
  if (status === 'healthy') {
    const ms = model.health?.lastLatencyMs;
    return {
      text: ms ? `Healthy (${ms}ms)` : 'Healthy',
      toneClass: 'hud-accent-text',
    };
  }
  return { text: 'Ready', toneClass: 'text-slate-300' };
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  initialSubTab = 'general',
  persona,
  models,
  providerDiagnostics,
  recommendedDefaultModelId,
  lastDiscoveryAt,
  modelsLoading,
  videoProvider,
  ttsProvider,
  voiceClips,
  activityLog,
  sessionToken,
  availableVoices,
  ttsSupported,
  isSpeaking,
  speakingMessageId,
  firebaseConfigured,
  firebaseUserEmail,
  firebaseSyncStatus,
  onUpdatePersona,
  onModelsUpdated,
  onVideoProviderUpdated,
  onTtsProviderUpdated,
  onVoiceClipsChanged,
  onRefreshModels,
  onClearActivityLog,
  onTestVoice,
  onPreviewModeVoice,
  onTestCustomTts,
  onPlayClip,
  onStopSpeaking,
  onGoogleSignIn,
  onGoogleSignOut,
  onClearMemory,
  onClearChats,
  onExportData,
  onImportData,
  onLockApp,
  onRevokeAllSessions,
}) => {
  const [subTab, setSubTab] = useState<SettingsSubTab>(initialSubTab);
  const [confirmClearMem, setConfirmClearMem] = useState(false);
  const [confirmClearChats, setConfirmClearChats] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Step 9: Custom OpenAI-compatible provider form
  const [provName, setProvName] = useState('');
  const [provBaseUrl, setProvBaseUrl] = useState('');
  const [provModel, setProvModel] = useState('');
  const [provApiKey, setProvApiKey] = useState('');
  const [provBusy, setProvBusy] = useState(false);

  // Step 5c: External Video Provider form
  const [vidName, setVidName] = useState(videoProvider.name || '');
  const [vidBaseUrl, setVidBaseUrl] = useState(videoProvider.baseUrl || '');
  const [vidModel, setVidModel] = useState(videoProvider.model || '');
  const [vidApiKey, setVidApiKey] = useState('');
  const [vidBusy, setVidBusy] = useState(false);

  // Step 10: Activity filter
  const [activityFilter, setActivityFilter] = useState<'all' | ActivityKind>('all');

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Automatically call each provider's list-models endpoint when opening Settings > Models
  useEffect(() => {
    if (subTab === 'models') {
      void onRefreshModels(true);
    }
  }, [subTab, onRefreshModels]);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const summary = await onImportData(text);
    setFeedback(summary);
  };

  // --- Step 9: Provider Management ---
  const handleAddCustomProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (provBusy) return;
    setProvBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/providers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          name: provName.trim(),
          baseUrl: provBaseUrl.trim(),
          model: provModel.trim(),
          apiKey: provApiKey.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        models?: AvailableModelOption[];
        error?: string;
      };
      if (!res.ok || !data.models) {
        throw new Error(data.error || 'Could not add custom provider.');
      }
      onModelsUpdated(data.models);
      void onRefreshModels(false);
      setProvName('');
      setProvBaseUrl('');
      setProvModel('');
      setProvApiKey('');
      setFeedback('Custom provider added and verified via list-models.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to add provider.');
    } finally {
      setProvBusy(false);
    }
  };

  const handleDeleteCustomProvider = async (id: string) => {
    setProvBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/providers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        models?: AvailableModelOption[];
        error?: string;
      };
      if (res.ok && data.models) {
        onModelsUpdated(data.models);
        void onRefreshModels(false);
        setFeedback('Custom provider removed.');
      }
    } finally {
      setProvBusy(false);
    }
  };

  const handleMoveProvider = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= models.length) return;
    const reordered = [...models];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    onModelsUpdated(reordered);

    try {
      const res = await fetch('/api/providers/order', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ order: reordered.map((m) => m.id) }),
      });
      const data = (await res.json().catch(() => ({}))) as { models?: AvailableModelOption[] };
      if (res.ok && data.models) {
        onModelsUpdated(data.models);
      }
    } catch {
      // Keep local order until online
    }
  };

  // --- Step 5c: Optional External Video Provider ---
  const handleSaveVideoProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (vidBusy) return;
    setVidBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/providers/video', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          name: vidName.trim(),
          baseUrl: vidBaseUrl.trim(),
          model: vidModel.trim(),
          apiKey: vidApiKey.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        videoProvider?: VideoProviderStatus;
        error?: string;
      };
      if (!res.ok || !data.videoProvider) {
        throw new Error(data.error || 'Could not configure video provider.');
      }
      onVideoProviderUpdated(data.videoProvider);
      setVidApiKey('');
      setFeedback('External video provider saved securely on the server.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save video provider.');
    } finally {
      setVidBusy(false);
    }
  };

  const handleDisableVideoProvider = async () => {
    setVidBusy(true);
    try {
      const res = await fetch('/api/providers/video', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as { videoProvider?: VideoProviderStatus };
      if (res.ok && data.videoProvider) {
        onVideoProviderUpdated(data.videoProvider);
        setFeedback('External video provider disabled.');
      }
    } finally {
      setVidBusy(false);
    }
  };

  const filteredActivity =
    activityFilter === 'all'
      ? activityLog
      : activityLog.filter((entry) => entry.kind === activityFilter);

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-3xl mx-auto space-y-5 pb-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-white">Settings</h1>
          <p className="text-sm text-slate-400">
            HUD modes, voice, models &amp; fallback priority, optional video API, security, and activity log.
          </p>
        </div>

        {/* 6 Inner Settings Sub-Tabs (General, Modes, Voice Studio, Models, Video, Activity) */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 holo-panel">
          {(
            [
              { id: 'general', label: 'General', icon: SettingsIcon },
              { id: 'modes', label: 'Modes', icon: Sparkles },
              { id: 'voice', label: 'Voice', icon: Mic },
              { id: 'models', label: 'Models', icon: Cpu },
              { id: 'video', label: 'Video', icon: Film },
              { id: 'activity', label: 'Activity', icon: Activity },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[42px] px-1.5 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-all ${
                  active ? 'hud-accent-btn' : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>

        {feedback && (
          <div className="holo-panel-elevated px-4 py-3 text-xs sm:text-sm text-slate-100 flex items-center justify-between gap-3">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs text-slate-400 hover:text-white shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ===================== SUB-TAB 1: GENERAL ===================== */}
        {subTab === 'general' && (
          <div className="space-y-5">
            {/* Character Persona Toggle + Shortcut to Modes */}
            <section className="holo-panel p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <h2 className="holo-heading text-sm font-bold text-white uppercase">
                    Character persona
                  </h2>
                  <p className="text-xs text-slate-400">
                    Style only. Permissions and safety rules never change between modes.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={persona.enabled}
                  aria-label="Toggle character persona"
                  onClick={() => void onUpdatePersona({ ...persona, enabled: !persona.enabled })}
                  className="min-h-[44px] min-w-[56px] flex items-center justify-end shrink-0"
                >
                  <span
                    className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                      persona.enabled ? 'bg-[var(--hud-accent-strong)]' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full bg-white transition-transform ${
                        persona.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
                <span className="text-slate-300">
                  Switch orbs, themes, voices &amp; alignments in{' '}
                  <strong className="text-white">Modes</strong>, by long-pressing the orb, or by
                  saying &ldquo;switch to ULTRON&rdquo;.
                </span>
                <button
                  type="button"
                  onClick={() => setSubTab('modes')}
                  className="min-h-[36px] px-3 hud-accent-btn text-xs uppercase font-display tracking-wider shrink-0"
                >
                  Open Modes
                </button>
              </div>
            </section>

            {/* Memory Auto-Save */}
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="space-y-0.5">
                <h2 className="text-base font-semibold text-white">Memory auto-save</h2>
                <p className="text-xs text-slate-400">
                  Choose how SENTINEL saves useful facts from your chats. Passwords, API keys, cards,
                  and IDs are always blocked.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/40 border border-white/10">
                {MEMORY_AUTO_SAVE_OPTIONS.map((opt) => {
                  const active = persona.memoryAutoSave === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        void onUpdatePersona({
                          ...persona,
                          memoryAutoSave: opt.id,
                          autoMemory: opt.id === 'auto',
                        })
                      }
                      className={`min-h-[44px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                        active
                          ? 'hud-accent-btn'
                          : 'text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-slate-300">
                {MEMORY_AUTO_SAVE_OPTIONS.find((o) => o.id === persona.memoryAutoSave)?.desc}
              </p>
            </section>

            {/* Voice & Speech Controls */}
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <h2 className="text-base font-semibold text-white">Voice &amp; speech</h2>
                  <p className="text-xs text-slate-400">
                    Auto-speak replies aloud using your phone or browser speech engine (100% free).
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={persona.voiceEnabled}
                  aria-label="Auto-speak replies"
                  onClick={() =>
                    void onUpdatePersona({ ...persona, voiceEnabled: !persona.voiceEnabled })
                  }
                  className="min-h-[44px] min-w-[56px] flex items-center justify-end shrink-0"
                >
                  <span
                    className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                      persona.voiceEnabled ? 'bg-[var(--hud-accent-strong)]' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full bg-white transition-transform ${
                        persona.voiceEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              </div>

              <div className="space-y-2">
                <label htmlFor="voice-picker" className="block text-xs font-medium text-slate-300">
                  Voice
                </label>
                <select
                  id="voice-picker"
                  value={persona.voiceName}
                  disabled={!ttsSupported}
                  onChange={(e) =>
                    void onUpdatePersona({ ...persona, voiceName: e.target.value })
                  }
                  className="w-full min-h-[46px] rounded-xl bg-black/45 border border-white/12 px-3.5 text-sm text-slate-100 focus:outline-none focus:border-[var(--hud-accent)] disabled:opacity-50"
                >
                  <option value="">Auto (best available voice)</option>
                  {availableVoices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">Playback speed</span>
                  <span className="font-mono tabular-nums hud-accent-text">
                    {persona.speechRate.toFixed(2)}x
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {SPEECH_SPEEDS.map((speed) => {
                    const active = Math.abs(persona.speechRate - speed) < 0.01;
                    return (
                      <button
                        key={speed}
                        type="button"
                        disabled={!ttsSupported}
                        onClick={() => void onUpdatePersona({ ...persona, speechRate: speed })}
                        className={`min-h-[40px] rounded-xl text-xs font-mono tabular-nums transition-colors ${
                          active
                            ? 'hud-accent-btn font-semibold'
                            : 'bg-black/35 border border-white/10 text-slate-300 hover:text-white'
                        }`}
                      >
                        {speed}x
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setSubTab('voice')}
                  className="min-h-[44px] px-4 hud-accent-btn text-xs font-display font-bold uppercase tracking-wider flex items-center gap-2"
                >
                  <Mic className="w-4 h-4" />
                  <span>Open Voice Studio ({voiceClips.length} clips)</span>
                </button>
                <button
                  type="button"
                  disabled={!ttsSupported}
                  onClick={onTestVoice}
                  className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/6 hover:bg-white/12 text-sm font-medium text-white flex items-center gap-2 disabled:opacity-40"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Test voice</span>
                </button>
                {isSpeaking && (
                  <button
                    type="button"
                    onClick={onStopSpeaking}
                    className="min-h-[44px] px-4 rounded-xl border border-red-400/40 bg-red-500/20 hover:bg-red-500/30 text-sm font-medium text-red-200 flex items-center gap-2"
                  >
                    <VolumeX className="w-4 h-4" />
                    <span>Stop speaking</span>
                  </button>
                )}
              </div>
            </section>

            {/* Cloud Sync */}
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-white">Cloud memory &amp; mood sync</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {firebaseUserEmail
                      ? `Synced privately to Firebase Firestore free tier (${firebaseSyncStatus}).`
                      : firebaseConfigured
                        ? 'Currently saving locally on this device. Connect Google to sync memories, chats, mode, and mood to Firebase Firestore free tier.'
                        : 'Saving locally on this device (offline-first storage).'}
                  </p>
                </div>
                {firebaseUserEmail ? (
                  <Cloud className="w-5 h-5 hud-accent-text shrink-0 mt-0.5" />
                ) : (
                  <CloudOff className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                )}
              </div>

              {firebaseConfigured && (
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {firebaseUserEmail ? (
                    <button
                      type="button"
                      onClick={() => void onGoogleSignOut()}
                      className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-sm font-medium text-slate-200 transition-colors"
                    >
                      Disconnect cloud sync
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onGoogleSignIn()}
                      className="min-h-[44px] px-4 rounded-xl bg-white text-slate-950 hover:bg-slate-200 text-sm font-semibold transition-colors"
                    >
                      Connect Google (Firestore free tier)
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* Install PWA */}
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-white">Install on Android or desktop</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Install SENTINEL to your home screen for full-screen standalone HUD mode and offline
                  access to saved history, memories, notes, skills, and the Canvas Video Maker.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <PWAInstallButton />
                <p className="text-xs text-slate-500">
                  On Android Chrome, you can also open the menu (⋮) and tap Install app.
                </p>
              </div>
            </section>

            {/* Data Backup & Clear */}
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
              <h2 className="text-base font-semibold text-white">Data and backup</h2>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={onExportData}
                  className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-sm font-medium text-slate-100 flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Export JSON backup</span>
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-sm font-medium text-slate-100 flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  <span>Import JSON backup</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImport}
                  className="hidden"
                />
              </div>

              <div className="pt-3 border-t border-white/10 flex flex-wrap gap-2.5">
                {!confirmClearMem ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearMem(true)}
                    className="min-h-[44px] px-4 rounded-xl border border-red-500/35 text-red-300 hover:bg-red-950/40 text-sm font-medium flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Clear all memories</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await onClearMemory();
                        setConfirmClearMem(false);
                        setFeedback('All memories cleared.');
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium"
                    >
                      Confirm clear memories
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearMem(false)}
                      className="min-h-[44px] px-3 rounded-xl bg-white/10 text-slate-200 text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {!confirmClearChats ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearChats(true)}
                    className="min-h-[44px] px-4 rounded-xl border border-white/15 text-slate-300 hover:bg-white/8 text-sm font-medium flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Clear chat history</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await onClearChats();
                        setConfirmClearChats(false);
                        setFeedback('Chat history cleared.');
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium"
                    >
                      Confirm clear chats
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearChats(false)}
                      className="min-h-[44px] px-3 rounded-xl bg-white/10 text-slate-200 text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Owner Session Security */}
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 hud-accent-text" />
                <h2 className="text-base font-semibold text-white">Session security</h2>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Signing out immediately revokes your signed session token on the server so it cannot be
                reused.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void onLockApp()}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-medium flex items-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign out and lock</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onRevokeAllSessions()}
                  className="min-h-[44px] px-4 rounded-xl border border-white/15 hover:bg-white/8 text-slate-300 text-sm font-medium"
                >
                  Revoke all sessions
                </button>
              </div>
            </section>

            {/* Roadmap & Safety Locks */}
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-white">Capabilities &amp; safety locks</h2>
                <p className="text-xs text-slate-400">
                  High-risk capabilities stay OFF by default. Approvals never depend on mode, mood, persona, or skills.
                </p>
              </div>

              <div className="divide-y divide-white/8">
                {Object.values(PHASE_FEATURE_FLAGS).map((flag) => (
                  <div
                    key={flag.id}
                    className="py-3 first:pt-1 last:pb-0 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-sm font-medium text-slate-100">{flag.label}</div>
                      <div className="text-xs text-slate-400">
                        {flag.phase} · {flag.description}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-mono font-semibold shrink-0 ${
                        flag.enabled ? 'hud-accent-text' : 'text-slate-500'
                      }`}
                    >
                      {flag.enabled ? 'ON' : 'OFF (Locked)'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* ===================== SUB-TAB 2: MODES (3 BIG LIVE ORB PREVIEW CARDS) ===================== */}
        {subTab === 'modes' && (
          <div className="space-y-4">
            <div className="holo-panel p-4 space-y-1">
              <h2 className="holo-heading text-sm font-bold text-white uppercase">
                Neural Core Modes
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Each mode shifts the live 3D particle orb, holographic color theme, voice preset, and
                personality. Permissions, approval gates, and Kind Mode safety never change. You can
                also long-press the orb or say &ldquo;switch to ULTRON&rdquo;, &ldquo;JARVIS&rdquo;, or
                &ldquo;MIX&rdquo;.
              </p>
            </div>

            <div className="grid gap-4">
              {(['jarvis', 'mix', 'ultron'] as AssistantMode[]).map((modeKey) => {
                const meta = MODE_META[modeKey];
                const active = persona.mode === modeKey;
                return (
                  <section
                    key={modeKey}
                    className="holo-panel-elevated p-4 sm:p-5 transition-all"
                    style={{
                      borderColor: active ? meta.accentHex : 'rgba(255,255,255,0.14)',
                      boxShadow: active
                        ? `inset 0 0 32px -14px ${meta.accentHex}70, 0 0 28px -12px ${meta.accentHex}85`
                        : undefined,
                    }}
                  >
                    <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
                      {/* Live Frameless Animated 3D Orb Preview */}
                      <div className="shrink-0 flex items-center justify-center">
                        <CoreLogo
                          mode={modeKey}
                          state={active ? 'thinking' : 'idle'}
                          size={112}
                          label={`${meta.label} live orb preview`}
                        />
                      </div>

                      <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                        <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-start">
                            <h3
                              className="font-display text-lg font-bold tracking-wider"
                              style={{
                                color: meta.accentHex,
                                textShadow: `0 0 14px ${meta.accentHex}66`,
                              }}
                            >
                              {meta.label}
                            </h3>
                            <span
                              className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 border"
                              style={{
                                borderColor: `${meta.accentHex}66`,
                                backgroundColor: `${meta.accentHex}1A`,
                                color: meta.accentHex,
                              }}
                            >
                              {meta.alignment}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-400">
                            {meta.themeLabel}
                          </span>
                        </div>

                        <p className="text-sm text-slate-200 leading-relaxed">{meta.shortDesc}</p>

                        <div className="text-[11px] font-mono text-slate-400">
                          Voice preset: {meta.voiceSummary}
                        </div>

                        <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                navigator.vibrate?.(12);
                              } catch {
                                // Ignore
                              }
                              void onUpdatePersona({ ...persona, mode: modeKey });
                              setFeedback(`Shifted core to ${meta.label} (${meta.alignment}).`);
                            }}
                            className="min-h-[42px] px-5 text-xs font-display font-bold uppercase tracking-wider flex items-center gap-2 transition-all"
                            style={
                              active
                                ? {
                                    backgroundColor: `${meta.accentHex}28`,
                                    border: `1px solid ${meta.accentHex}`,
                                    color: meta.accentHex,
                                  }
                                : {
                                    backgroundColor: meta.accentHex,
                                    color: modeKey === 'ultron' ? '#FFFFFF' : '#05080F',
                                    boxShadow: `0 0 18px -4px ${meta.accentHex}99`,
                                  }
                            }
                          >
                            {active ? (
                              <>
                                <Check className="w-4 h-4" />
                                <span>Active Mode</span>
                              </>
                            ) : (
                              <span>Activate {meta.label}</span>
                            )}
                          </button>

                          {ttsSupported && onPreviewModeVoice && (
                            <button
                              type="button"
                              onClick={() => onPreviewModeVoice(modeKey)}
                              className="min-h-[42px] px-3.5 border border-white/15 bg-white/5 hover:bg-white/12 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                            >
                              <Volume2 className="w-4 h-4" />
                              <span>Preview voice</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {/* ===================== SUB-TAB 3: VOICE STUDIO (PART 2A) ===================== */}
        {subTab === 'voice' && (
          <VoiceStudioPanel
            persona={persona}
            sessionToken={sessionToken}
            availableVoices={availableVoices}
            ttsSupported={ttsSupported}
            isSpeaking={isSpeaking}
            speakingMessageId={speakingMessageId}
            voiceClips={voiceClips}
            ttsProvider={ttsProvider}
            onUpdatePersona={onUpdatePersona}
            onVoiceClipsChanged={onVoiceClipsChanged}
            onTtsProviderUpdated={onTtsProviderUpdated}
            onPreviewModeVoice={(modeKey) => onPreviewModeVoice?.(modeKey)}
            onTestCustomTts={onTestCustomTts}
            onPlayClip={onPlayClip}
            onStopSpeaking={onStopSpeaking}
          />
        )}

        {/* ===================== SUB-TAB 4: MODELS & FALLBACK (STEP 9) ===================== */}
        {subTab === 'models' && (
          <div className="space-y-5">
            {/* Live Provider Key & List-Models Discovery */}
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-white">
                    Provider key check &amp; working models
                  </h2>
                  <p className="text-xs text-slate-400">
                    Calls each provider&apos;s <span className="font-mono text-slate-300">list-models</span>{' '}
                    endpoint to verify what works with your API key and pick working defaults automatically.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono">
                    <span className="text-slate-400">
                      Auto-picked default:{' '}
                      <span className="hud-accent-text">{recommendedDefaultModelId}</span>
                    </span>
                    {lastDiscoveryAt > 0 && (
                      <span className="text-slate-500">
                        · Checked {new Date(lastDiscoveryAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={modelsLoading}
                  onClick={() => void onRefreshModels(true)}
                  aria-label="Check provider models"
                  className="min-h-[40px] px-3 rounded-xl hud-glass flex items-center gap-1.5 text-xs font-semibold text-slate-200 hover:text-white shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${modelsLoading ? 'animate-spin' : ''}`} />
                  <span>{modelsLoading ? 'Checking…' : 'Check models'}</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {providerDiagnostics.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Checking provider list-models endpoints…
                  </p>
                ) : (
                  providerDiagnostics.map((diag) => {
                    const badge = formatErrorCodeBadge(diag.status);
                    return (
                      <div
                        key={diag.providerId}
                        className="rounded-xl border border-white/10 bg-black/35 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-white">{diag.label}</span>
                            <span
                              className={`text-[11px] font-mono px-2 py-0.5 rounded bg-black/50 border border-white/10 ${badge.toneClass}`}
                            >
                              {badge.text}
                            </span>
                          </div>
                          {typeof diag.latencyMs === 'number' && (
                            <span className="text-[11px] font-mono text-slate-500">
                              {diag.latencyMs}ms
                            </span>
                          )}
                        </div>

                        {diag.errorMessage && (
                          <p className="text-[11px] text-rose-200 bg-red-950/40 border border-red-500/25 rounded-lg px-2.5 py-1.5 leading-relaxed">
                            {diag.errorMessage}
                          </p>
                        )}

                        {diag.workingDefaultModels.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[11px] text-slate-400">
                              Working default models verified for your key:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {diag.workingDefaultModels.map((id) => (
                                <span
                                  key={id}
                                  className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] hud-accent-text"
                                >
                                  {id}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {diag.discoveredModels.length > 0 && (
                          <details className="text-[11px] text-slate-400">
                            <summary className="cursor-pointer hover:text-slate-200 select-none">
                              All {diag.discoveredModels.length} model(s) returned by list-models
                            </summary>
                            <div className="mt-1.5 flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                              {diag.discoveredModels.map((id) => (
                                <span
                                  key={id}
                                  className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/5 text-slate-300"
                                >
                                  {id}
                                </span>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-white">Model fallback priority &amp; health</h2>
                  <p className="text-xs text-slate-400">
                    Tap a working model to set it as primary. Reorder rows to control automatic fallback order when a provider returns 429, 404, or 503. Gemini API keys stay server-side in Secrets.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={modelsLoading}
                  onClick={() => void onRefreshModels(true)}
                  aria-label="Refresh provider status"
                  className="min-h-[40px] min-w-[40px] rounded-xl hud-glass flex items-center justify-center text-slate-300 hover:text-white shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${modelsLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="space-y-2.5">
                {models.map((model, idx) => {
                  const selected = persona.preferredModel === model.id;
                  const health = healthLabel(model);
                  return (
                    <div
                      key={model.id}
                      className={`rounded-xl border p-3.5 transition-colors space-y-2 ${
                        selected
                          ? 'border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)]'
                          : 'border-white/10 bg-black/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          disabled={!model.available}
                          onClick={() =>
                            void onUpdatePersona({ ...persona, preferredModel: model.id })
                          }
                          className="text-left min-w-0 flex-1 disabled:cursor-not-allowed"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-mono text-slate-400">#{idx + 1}</span>
                            <span className="text-sm font-semibold text-white">{model.label}</span>
                            {model.modelName && (
                              <span className="text-[10px] font-mono text-slate-400">
                                ({model.modelName})
                              </span>
                            )}
                            {selected && (
                              <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-black/45 hud-accent-text">
                                Primary
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">{model.description}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] font-mono">
                            <span className={health.toneClass}>{health.text}</span>
                            {model.maskedKey && (
                              <span className="text-slate-500">· Key {model.maskedKey}</span>
                            )}
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void handleMoveProvider(idx, -1)}
                            aria-label="Move up"
                            className="min-h-[38px] min-w-[38px] rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === models.length - 1}
                            onClick={() => void handleMoveProvider(idx, 1)}
                            aria-label="Move down"
                            className="min-h-[38px] min-w-[38px] rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          {model.isCustom && (
                            <button
                              type="button"
                              disabled={provBusy}
                              onClick={() => void handleDeleteCustomProvider(model.id)}
                              aria-label="Remove custom provider"
                              className="min-h-[38px] min-w-[38px] rounded-lg bg-red-950/40 hover:bg-red-950/70 flex items-center justify-center text-red-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {model.health?.lastError && (
                        <p className="text-[11px] text-rose-200 bg-red-950/40 border border-red-500/25 rounded-lg px-2.5 py-1.5 leading-relaxed">
                          {model.health.lastError}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Add Custom OpenAI-Compatible Provider */}
            <form onSubmit={handleAddCustomProvider} className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="space-y-0.5">
                <h2 className="text-base font-semibold text-white">Add OpenAI-compatible provider</h2>
                <p className="text-xs text-slate-400">
                  Add free-tier endpoints (e.g. Groq, OpenRouter, Together, Mistral, or local Ollama). Keys are encrypted on the server and never sent back to the browser.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={provName}
                  onChange={(e) => setProvName(e.target.value)}
                  placeholder="Provider name (e.g. Groq Free)"
                  className="min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white"
                />
                <input
                  type="text"
                  required
                  value={provModel}
                  onChange={(e) => setProvModel(e.target.value)}
                  placeholder="Model ID (e.g. llama-3.3-70b-versatile)"
                  className="min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white font-mono"
                />
              </div>

              <input
                type="url"
                required
                value={provBaseUrl}
                onChange={(e) => setProvBaseUrl(e.target.value)}
                placeholder="Base URL (e.g. https://api.groq.com/openai/v1)"
                className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white font-mono"
              />

              <input
                type="password"
                value={provApiKey}
                onChange={(e) => setProvApiKey(e.target.value)}
                placeholder="Provider API key (optional for local Ollama)"
                autoComplete="off"
                className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white"
              />

              <button
                type="submit"
                disabled={provBusy}
                className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
                <span>{provBusy ? 'Adding...' : 'Add provider'}</span>
              </button>
            </form>
          </div>
        )}

        {/* ===================== SUB-TAB 3: EXTERNAL VIDEO API (STEP 5c) ===================== */}
        {subTab === 'video' && (
          <div className="space-y-5">
            <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-white">Optional external AI video provider</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Disabled by default. SENTINEL&apos;s built-in Canvas Video Maker is 100% free and offline. Only configure this if you have your own free-tier or self-hosted text-to-video API endpoint.
                  </p>
                </div>
                <span
                  className={`text-xs font-mono font-semibold shrink-0 ${
                    videoProvider.configured ? 'hud-accent-text' : 'text-slate-500'
                  }`}
                >
                  {videoProvider.configured ? 'ENABLED' : 'DISABLED'}
                </span>
              </div>

              {videoProvider.configured && (
                <div className="rounded-xl bg-black/45 border border-[var(--hud-border-strong)] p-3.5 space-y-1.5 text-xs">
                  <div className="text-white font-semibold">{videoProvider.name}</div>
                  <div className="font-mono text-slate-300 break-all">{videoProvider.baseUrl}</div>
                  <div className="text-slate-400">
                    Model: <span className="text-slate-200 font-mono">{videoProvider.model}</span>
                    {videoProvider.maskedKey && ` · Key ${videoProvider.maskedKey}`}
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      disabled={vidBusy}
                      onClick={() => void handleDisableVideoProvider()}
                      className="min-h-[40px] px-3.5 rounded-lg border border-red-500/35 text-red-300 hover:bg-red-950/40 text-xs font-semibold"
                    >
                      Disable external video API
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleSaveVideoProvider} className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={vidName}
                    onChange={(e) => setVidName(e.target.value)}
                    placeholder="Provider label (e.g. Custom Video Endpoint)"
                    className="min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white"
                  />
                  <input
                    type="text"
                    required
                    value={vidModel}
                    onChange={(e) => setVidModel(e.target.value)}
                    placeholder="Model ID"
                    className="min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white font-mono"
                  />
                </div>

                <input
                  type="url"
                  required
                  value={vidBaseUrl}
                  onChange={(e) => setVidBaseUrl(e.target.value)}
                  placeholder="Public https:// video generation endpoint URL"
                  className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white font-mono"
                />

                <input
                  type="password"
                  value={vidApiKey}
                  onChange={(e) => setVidApiKey(e.target.value)}
                  placeholder="API key (stored encrypted server-side)"
                  autoComplete="off"
                  className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white"
                />

                <button
                  type="submit"
                  disabled={vidBusy}
                  className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  <Check className="w-4 h-4" />
                  <span>{vidBusy ? 'Saving...' : 'Save video provider'}</span>
                </button>
              </form>
            </section>
          </div>
        )}

        {/* ===================== SUB-TAB 4: ACTIVITY LOG (STEP 10) ===================== */}
        {subTab === 'activity' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'tool_call', label: 'Tools' },
                    { id: 'action_approved', label: 'Approved' },
                    { id: 'action_rejected', label: 'Rejected' },
                    { id: 'publish_approved', label: 'Publish' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActivityFilter(f.id)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-medium whitespace-nowrap ${
                      activityFilter === f.id
                        ? 'hud-accent-btn'
                        : 'hud-glass text-slate-300 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {activityLog.length > 0 && (
                <button
                  type="button"
                  onClick={onClearActivityLog}
                  className="min-h-[38px] px-3 rounded-xl border border-white/15 text-xs text-slate-300 hover:text-red-300"
                >
                  Clear log
                </button>
              )}
            </div>

            <div className="hud-glass divide-y divide-white/8 rounded-2xl overflow-hidden">
              {filteredActivity.length === 0 ? (
                <div className="p-8 text-center space-y-1">
                  <p className="text-sm font-medium text-slate-200">No activity recorded yet</p>
                  <p className="text-xs text-slate-400">
                    Every tool call, phone action proposal, and Approve/Reject decision appears here with a timestamp.
                  </p>
                </div>
              ) : (
                filteredActivity.map((entry) => (
                  <div key={entry.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-white">{entry.title}</span>
                        <span
                          className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                            entry.status === 'approved' || entry.status === 'ok'
                              ? 'bg-[var(--hud-accent-soft)] hud-accent-text'
                              : entry.status === 'rejected' || entry.status === 'error'
                                ? 'bg-red-950/60 text-red-300'
                                : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {entry.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 break-words">{entry.details}</p>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                      {new Date(entry.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
