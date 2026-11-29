import React, { useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Download,
  LogOut,
  Shield,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PHASE_FEATURE_FLAGS } from '../../shared/featureFlags';
import type { MemoryAutoSaveMode, PersonaConfig } from '../../shared/persona';
import type { AvailableModelOption } from '../../shared/phases';
import type { VoiceOption } from '../hooks/useSpeech';
import { ModeSwitcher } from './ModeSwitcher';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  persona: PersonaConfig;
  models: AvailableModelOption[];
  availableVoices: VoiceOption[];
  ttsSupported: boolean;
  isSpeaking: boolean;
  firebaseConfigured: boolean;
  firebaseUserEmail: string | null;
  firebaseSyncStatus: string;
  onUpdatePersona: (next: PersonaConfig) => Promise<void> | void;
  onTestVoice: () => void;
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

export const SettingsView: React.FC<SettingsViewProps> = ({
  persona,
  models,
  availableVoices,
  ttsSupported,
  isSpeaking,
  firebaseConfigured,
  firebaseUserEmail,
  firebaseSyncStatus,
  onUpdatePersona,
  onTestVoice,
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
  const [confirmClearMem, setConfirmClearMem] = useState(false);
  const [confirmClearChats, setConfirmClearChats] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const summary = await onImportData(text);
    setFeedback(summary);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-3xl mx-auto space-y-6 pb-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-white">Settings</h1>
          <p className="text-sm text-slate-400">
            Style modes, voice playback, memory auto-save, models, cloud sync, and security.
          </p>
        </div>

        {feedback && (
          <div className="hud-glass-elevated rounded-xl px-4 py-3 text-sm text-slate-100 flex items-center justify-between gap-3">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Style Mode Quick Control */}
        <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <h2 className="text-base font-semibold text-white">HUD mode &amp; persona</h2>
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
          <ModeSwitcher
            mode={persona.mode}
            onChange={(mode) => void onUpdatePersona({ ...persona, mode })}
          />
        </section>

        {/* Memory Auto-Save (3 Options: Ask first, Auto, Off) */}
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

        {/* Model Picker & Fallback Chain */}
        <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white">AI model and fallback chain</h2>
            <p className="text-xs text-slate-400">
              Free-tier models only. If your selected model returns 429 or 503, the server
              automatically switches to the next available provider.
            </p>
          </div>

          <div className="space-y-2">
            {models.map((model) => {
              const selected = persona.preferredModel === model.id;
              return (
                <button
                  key={model.id}
                  type="button"
                  disabled={!model.available}
                  onClick={() =>
                    void onUpdatePersona({ ...persona, preferredModel: model.id })
                  }
                  className={`w-full min-h-[56px] text-left rounded-xl border px-4 py-3 transition-colors flex items-center justify-between gap-3 ${
                    selected
                      ? 'border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white'
                      : model.available
                        ? 'border-white/10 bg-black/35 text-slate-200 hover:border-white/25'
                        : 'border-white/6 bg-black/20 text-slate-500 opacity-60 cursor-not-allowed'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-medium truncate">{model.label}</div>
                    <div className="text-xs text-slate-400">{model.description}</div>
                  </div>
                  <span className="text-xs font-medium shrink-0 text-slate-300">
                    {selected ? 'Selected' : model.available ? 'Ready' : 'Add env key'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Cloud Sync (Firebase Firestore Free Tier) */}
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
              access to saved history and memories.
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

        {/* Future Phases & Risky Capabilities (OFF by default) */}
        <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white">Roadmap and safety locks</h2>
            <p className="text-xs text-slate-400">
              High-risk capabilities and future phases stay off by default until built and explicitly
              enabled by you.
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
                  className={`text-xs font-medium shrink-0 ${
                    flag.enabled ? 'hud-accent-text' : 'text-slate-500'
                  }`}
                >
                  {flag.enabled ? 'On' : 'Off'}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
