import React, { useEffect, useState } from 'react';
import { History, RotateCcw, Save } from 'lucide-react';
import type { MoodState } from '../../shared/mood';
import {
  DEFAULT_SENTINEL_PERSONA_PROMPT,
  MODE_META,
  type AssistantMode,
  type PersonaConfig,
} from '../../shared/persona';
import type { PromptVersion } from '../../shared/policy';
import type { CharacterProfile } from '../../shared/characters';
import { CharacterStudioPanel } from './CharacterStudioPanel';
import { CoreLogo } from './CoreLogo';
import { ModeSwitcher } from './ModeSwitcher';
import { MoodReadout } from './MoodReadout';

interface PersonaViewProps {
  persona: PersonaConfig;
  mood: MoodState;
  promptVersions: PromptVersion[];
  onSavePersona: (next: PersonaConfig) => Promise<void> | void;
  onResetMood: () => Promise<void> | void;
  customCharacters?: CharacterProfile[];
  activeCharacterIds?: string[];
  onSaveCustomCharacters?: (next: CharacterProfile[]) => void;
  onChangeActiveCharacterIds?: (nextIds: string[]) => void;
  onPreviewCharacterVoice?: (character: CharacterProfile) => void;
}

export const PersonaView: React.FC<PersonaViewProps> = ({
  persona,
  mood,
  promptVersions,
  onSavePersona,
  onResetMood,
  customCharacters = [],
  activeCharacterIds = [],
  onSaveCustomCharacters,
  onChangeActiveCharacterIds,
  onPreviewCharacterVoice,
}) => {
  const [name, setName] = useState(persona.name);
  const [enabled, setEnabled] = useState(persona.enabled);
  const [matureMode, setMatureMode] = useState(Boolean(persona.matureMode));
  const [mode, setMode] = useState<AssistantMode>(persona.mode);
  const [systemPrompt, setSystemPrompt] = useState(persona.systemPrompt);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setName(persona.name);
    setEnabled(persona.enabled);
    setMatureMode(Boolean(persona.matureMode));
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
      matureMode,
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
          <CoreLogo mode={mode} state="idle" size={56} stressCalm={mood.stressSupportActive} />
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
              Style only—never alters permissions, approvals, memory protection, or kindness when you are stressed.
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

        {/* Safe Character Studio & Multi-Character Dialogue Roster */}
        {onSaveCustomCharacters && onChangeActiveCharacterIds && onPreviewCharacterVoice && (
          <CharacterStudioPanel
            customCharacters={customCharacters}
            activeCharacterIds={activeCharacterIds}
            onSaveCustomCharacters={onSaveCustomCharacters}
            onChangeActiveCharacterIds={onChangeActiveCharacterIds}
            onPreviewVoice={onPreviewCharacterVoice}
          />
        )}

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

        {/* Dedicated Mature Conversation Mode Toggle */}
        <div className="hud-glass rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-white">Mature Conversation Mode</div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Confident, witty, natural adult conversation. Understands sarcasm, dry humor, and nuance; discusses
              relationships, psychology, emotions, and complex topics objectively without robotic lectures. Still
              respects privacy, consent, and Kind Mode safety.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={matureMode}
            onClick={() => {
              const nextVal = !matureMode;
              setMatureMode(nextVal);
              void onSavePersona({ ...persona, matureMode: nextVal });
            }}
            className="relative min-h-[44px] min-w-[60px] flex items-center justify-center shrink-0"
          >
            <span
              className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                matureMode ? 'bg-[var(--hud-accent-strong)]' : 'bg-slate-700'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  matureMode ? 'translate-x-5' : 'translate-x-0'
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
              <span>Reset to default</span>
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

        {/* Prompt Version History (Wave C) */}
        {promptVersions.length > 0 && (
          <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 hud-accent-text" />
              <h2 className="text-sm font-semibold text-white">
                Saved prompt versions ({promptVersions.length})
              </h2>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {promptVersions.map((ver) => (
                <div
                  key={ver.id}
                  className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{ver.label}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {new Date(ver.createdAt).toLocaleString()} · {ver.systemPrompt.slice(0, 70)}...
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSystemPrompt(ver.systemPrompt);
                      void onSavePersona({ ...persona, systemPrompt: ver.systemPrompt });
                      setSavedNotice(`Restored prompt version "${ver.label}".`);
                      setTimeout(() => setSavedNotice(null), 3000);
                    }}
                    className="min-h-[34px] px-3 rounded-lg border border-sky-400/35 bg-sky-500/15 text-xs font-medium text-sky-200 shrink-0"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Built-in Safety Boundaries */}
        <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-2">
          <h2 className="text-sm font-semibold text-white">Kind Mode &amp; immutable safety rules</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Persona applies to every final answer (including after tools, skills, and agents). Attitude
            stays strictly theatrical words only: no real threats, no guilt-tripping, and never
            discouraging friends, family, or other apps. For ordinary tiredness or a bad day, SENTINEL
            stays in character but gentler. Kind Mode (plain, warm, calm, zero drama) activates only for
            real distress, crisis, panic, grief, or health/safety emergencies.
          </p>
        </div>
      </form>
    </div>
  );
};
