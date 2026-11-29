import React, { useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Download,
  LogOut,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { PHASE_FEATURE_FLAGS } from '../../shared/featureFlags';
import type { PersonaConfig } from '../../shared/persona';
import type { AvailableModelOption } from '../../shared/phases';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  persona: PersonaConfig;
  models: AvailableModelOption[];
  firebaseConfigured: boolean;
  firebaseUserEmail: string | null;
  firebaseSyncStatus: string;
  onUpdatePersona: (next: PersonaConfig) => Promise<void> | void;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onClearMemory: () => Promise<void>;
  onClearChats: () => Promise<void>;
  onExportData: () => void;
  onImportData: (jsonText: string) => Promise<string>;
  onLockApp: () => Promise<void>;
  onRevokeAllSessions: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  persona,
  models,
  firebaseConfigured,
  firebaseUserEmail,
  firebaseSyncStatus,
  onUpdatePersona,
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
          <p className="text-sm text-zinc-400">
            Models, voice, cloud sync, backups, and security controls.
          </p>
        </div>

        {feedback && (
          <div className="rounded-xl bg-[#15151E] border border-white/10 px-4 py-3 text-sm text-zinc-200 flex items-center justify-between gap-3">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Model Picker & Fallback Chain */}
        <section className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white">AI model and fallback chain</h2>
            <p className="text-xs text-zinc-400">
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
                      ? 'border-rose-500 bg-rose-500/10 text-white'
                      : model.available
                        ? 'border-white/8 bg-[#0A0A0E] text-zinc-200 hover:border-white/20'
                        : 'border-white/6 bg-[#0A0A0E]/50 text-zinc-500 opacity-60 cursor-not-allowed'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-medium truncate">{model.label}</div>
                    <div className="text-xs text-zinc-400">{model.description}</div>
                  </div>
                  <span className="text-xs font-medium shrink-0 text-zinc-400">
                    {selected ? 'Selected' : model.available ? 'Ready' : 'Add env key'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Assistant Switches */}
        <section className="rounded-2xl bg-[#13131A] border border-white/8 divide-y divide-white/8">
          <div className="p-4 sm:px-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-medium text-white">SENTINEL persona</div>
              <p className="text-xs text-zinc-400">
                Toggle between Japanese yandere persona and plain assistant mode.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={persona.enabled}
              onClick={() => void onUpdatePersona({ ...persona, enabled: !persona.enabled })}
              className="min-h-[44px] min-w-[56px] flex items-center justify-end shrink-0"
            >
              <span
                className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                  persona.enabled ? 'bg-rose-600' : 'bg-zinc-700'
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

          <div className="p-4 sm:px-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-medium text-white">Auto-save memories</div>
              <p className="text-xs text-zinc-400">
                Learn useful facts and preferences from your messages (secrets are always blocked).
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={persona.autoMemory}
              onClick={() =>
                void onUpdatePersona({ ...persona, autoMemory: !persona.autoMemory })
              }
              className="min-h-[44px] min-w-[56px] flex items-center justify-end shrink-0"
            >
              <span
                className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                  persona.autoMemory ? 'bg-rose-600' : 'bg-zinc-700'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    persona.autoMemory ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>
          </div>

          <div className="p-4 sm:px-5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-sm font-medium text-white">Read replies aloud</div>
              <p className="text-xs text-zinc-400">
                Automatically speak finished replies using your phone or browser voice.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={persona.voiceEnabled}
              onClick={() =>
                void onUpdatePersona({ ...persona, voiceEnabled: !persona.voiceEnabled })
              }
              className="min-h-[44px] min-w-[56px] flex items-center justify-end shrink-0"
            >
              <span
                className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                  persona.voiceEnabled ? 'bg-rose-600' : 'bg-zinc-700'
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
        </section>

        {/* Cloud Sync (Firebase Firestore Free Tier) */}
        <section className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">Cloud memory sync</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {firebaseUserEmail
                  ? `Synced privately to Firebase Firestore free tier (${firebaseSyncStatus}).`
                  : firebaseConfigured
                    ? 'Currently saving locally on this device. Connect Google to sync memories and chats to Firebase Firestore free tier.'
                    : 'Saving locally on this device (offline-first storage).'}
              </p>
            </div>
            {firebaseUserEmail ? (
              <Cloud className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <CloudOff className="w-5 h-5 text-zinc-500 shrink-0 mt-0.5" />
            )}
          </div>

          {firebaseConfigured && (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {firebaseUserEmail ? (
                <button
                  type="button"
                  onClick={() => void onGoogleSignOut()}
                  className="min-h-[44px] px-4 rounded-xl border border-white/12 bg-white/4 hover:bg-white/10 text-sm font-medium text-zinc-200 transition-colors"
                >
                  Disconnect cloud sync
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onGoogleSignIn()}
                  className="min-h-[44px] px-4 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-sm font-semibold transition-colors"
                >
                  Connect Google (Firestore free tier)
                </button>
              )}
            </div>
          )}
        </section>

        {/* Install PWA */}
        <section className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 space-y-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white">Install on Android or desktop</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Install SENTINEL to your home screen for full-screen standalone mode and offline access
              to saved history and memories.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <PWAInstallButton />
            <p className="text-xs text-zinc-500">
              On Android Chrome, you can also open the menu (⋮) and tap Install app.
            </p>
          </div>
        </section>

        {/* Data Backup & Clear */}
        <section className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">Data and backup</h2>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onExportData}
              className="min-h-[44px] px-4 rounded-xl border border-white/12 bg-white/4 hover:bg-white/10 text-sm font-medium text-zinc-100 flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Export JSON backup</span>
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="min-h-[44px] px-4 rounded-xl border border-white/12 bg-white/4 hover:bg-white/10 text-sm font-medium text-zinc-100 flex items-center gap-2"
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

          <div className="pt-3 border-t border-white/8 flex flex-wrap gap-2.5">
            {!confirmClearMem ? (
              <button
                type="button"
                onClick={() => setConfirmClearMem(true)}
                className="min-h-[44px] px-4 rounded-xl border border-rose-500/30 text-rose-300 hover:bg-rose-950/40 text-sm font-medium flex items-center gap-2"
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
                  className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium"
                >
                  Confirm clear memories
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearMem(false)}
                  className="min-h-[44px] px-3 rounded-xl bg-white/8 text-zinc-200 text-sm"
                >
                  Cancel
                </button>
              </div>
            )}

            {!confirmClearChats ? (
              <button
                type="button"
                onClick={() => setConfirmClearChats(true)}
                className="min-h-[44px] px-4 rounded-xl border border-white/12 text-zinc-300 hover:bg-white/8 text-sm font-medium flex items-center gap-2"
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
                  className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium"
                >
                  Confirm clear chats
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearChats(false)}
                  className="min-h-[44px] px-3 rounded-xl bg-white/8 text-zinc-200 text-sm"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Owner Session Security */}
        <section className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-rose-400" />
            <h2 className="text-base font-semibold text-white">Session security</h2>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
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
              className="min-h-[44px] px-4 rounded-xl border border-white/12 hover:bg-white/8 text-zinc-300 text-sm font-medium"
            >
              Revoke all sessions
            </button>
          </div>
        </section>

        {/* Future Phases & Risky Capabilities (OFF by default) */}
        <section className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 space-y-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white">Roadmap and safety locks</h2>
            <p className="text-xs text-zinc-400">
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
                  <div className="text-sm font-medium text-zinc-100">
                    {flag.label}
                  </div>
                  <div className="text-xs text-zinc-500">
                    {flag.phase} · {flag.description}
                  </div>
                </div>
                <span
                  className={`text-xs font-medium shrink-0 ${
                    flag.enabled ? 'text-rose-400' : 'text-zinc-500'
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
