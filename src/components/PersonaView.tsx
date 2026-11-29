import React, { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import type { MoodState } from '../../shared/mood';
import {
  DEFAULT_SENTINEL_PERSONA_PROMPT,
  MODE_META,
  type AssistantMode,
  type PersonaConfig,
} from '../../shared/persona';
import { ModeSwitcher } from './ModeSwitcher';
import { MoodReadout } from './MoodReadout';
import { SentinelAvatar } from './SentinelAvatar';

interface PersonaViewProps {
  persona: PersonaConfig;
  mood: MoodState;
  onSavePersona: (next: PersonaConfig) => Promise<void> | void;
  onResetMood: () => Promise<void> | void;
}

export const PersonaView: React.FC<PersonaViewProps> = ({
  persona,
  mood,
  onSavePersona,
  onResetMood,
}) => {
  const [name, setName] = useState(persona.name);
  const [enabled, setEnabled] = useState(persona.enabled);
  const [mode, setMode] = useState<AssistantMode>(persona.mode);
  const [systemPrompt, setSystemPrompt] = useState(persona.systemPrompt);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setName(persona.name);
    setEnabled(persona.enabled);
    setMode(persona.mode);
    setSystemPrompt(persona.systemPrompt);
  }, [persona]);

  const handleModeQuickChange = async (nextMode: AssistantMode) => {
    setMode(nextMode);
    await onSavePersona({ ...persona, mode: nextMode });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSavePersona({
      ...persona,
      name: name.trim().slice(0, 60) || 'SENTINEL',
      enabled,
      mode,
      systemPrompt: systemPrompt.trim().slice(0, 4000) || DEFAULT_SENTINEL_PERSONA_PROMPT,
    });
    setSavedNotice('Personality changes saved.');
    setTimeout(() => setSavedNotice(null), 3000);
  };

  const handleReset = async () => {
    setName('SENTINEL');
    setEnabled(true);
    setMode('mix');
    setSystemPrompt(DEFAULT_SENTINEL_PERSONA_PROMPT);
    await onSavePersona({
      ...persona,
      name: 'SENTINEL',
      enabled: true,
      mode: 'mix',
      systemPrompt: DEFAULT_SENTINEL_PERSONA_PROMPT,
    });
    setSavedNotice('Restored default SENTINEL persona.');
    setTimeout(() => setSavedNotice(null), 3000);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <form onSubmit={handleSave} className="max-w-3xl mx-auto space-y-6 pb-8">
        <div className="flex items-center gap-4">
          <div className="p-0.5 rounded-full border border-[var(--hud-border-strong)] shadow-[0_0_16px_var(--hud-accent-glow)]">
            <SentinelAvatar size="md" className="w-14 h-14" />
          </div>
          <div className="space-y-0.5">
            <h1 className="text-2xl font-bold text-white">Personality &amp; Mood</h1>
            <p className="text-sm text-slate-400">
              Style modes and simulated feelings stay completely separate from permissions and safety rules.
            </p>
          </div>
        </div>

        {/* 3-Mode Style Switcher */}
        <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-white">Style mode</h2>
            <p className="text-xs text-slate-400">
              Style only—never alters permissions, memory protection, or kindness when you are stressed.
            </p>
          </div>
          <ModeSwitcher mode={mode} onChange={(next) => void handleModeQuickChange(next)} />
          <p className="text-xs text-slate-300 leading-relaxed">
            <span className="font-semibold hud-accent-text">{MODE_META[mode].label}:</span>{' '}
            {MODE_META[mode].shortDesc}.
          </p>
        </section>

        {/* Full Simulated Mood Readout */}
        <MoodReadout mood={mood} mode={mode} onResetMood={() => void onResetMood()} />

        {/* Persona On / Off Toggle */}
        <div className="hud-glass rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-white">Character persona</div>
            <p className="text-xs text-slate-400">
              {enabled
                ? 'Active: applies your selected style mode and mood nuances.'
                : 'Off: plain, direct assistant mode without character banter.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={() => setEnabled((prev) => !prev)}
            className="relative min-h-[44px] min-w-[60px] flex items-center justify-center shrink-0"
          >
            <span
              className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                enabled ? 'bg-[var(--hud-accent-strong)]' : 'bg-slate-700'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>

        {/* Name & Prompt Editor */}
        <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="space-y-2">
            <label htmlFor="persona-name" className="block text-sm font-medium text-slate-200">
              Assistant name
            </label>
            <input
              id="persona-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              className="w-full min-h-[46px] rounded-xl bg-black/45 border border-white/12 px-4 text-base text-white focus:outline-none focus:border-[var(--hud-accent)]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="persona-prompt" className="block text-sm font-medium text-slate-200">
                Base personality instructions
              </label>
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {systemPrompt.length} / 4000
              </span>
            </div>
            <textarea
              id="persona-prompt"
              rows={11}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              maxLength={4000}
              className="w-full rounded-xl bg-black/45 border border-white/12 p-4 text-sm text-slate-100 leading-relaxed focus:outline-none focus:border-[var(--hud-accent)]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleReset()}
              className="min-h-[44px] px-4 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-sm font-medium text-slate-200 flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset default</span>
            </button>

            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>Save changes</span>
            </button>
          </div>

          {savedNotice && <p className="text-xs text-slate-300">{savedNotice}</p>}
        </div>

        {/* Built-in Safety Boundaries */}
        <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-2">
          <h2 className="text-sm font-semibold text-white">Immutable safety boundaries</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Whether in JARVIS, MIX, or ULTRON mode, attitude stays strictly theatrical words only:
            no real threats, no guilt-tripping, no isolating you from friends or apps, and SENTINEL
            immediately drops the act and speaks calmly and kindly whenever you are stressed or
            dealing with a serious topic.
          </p>
        </div>
      </form>
    </div>
  );
};
