import React, { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import {
  DEFAULT_SENTINEL_PERSONA_PROMPT,
  type PersonaConfig,
} from '../../shared/persona';
import { SentinelAvatar } from './SentinelAvatar';

interface PersonaViewProps {
  persona: PersonaConfig;
  onSavePersona: (next: PersonaConfig) => Promise<void> | void;
}

export const PersonaView: React.FC<PersonaViewProps> = ({ persona, onSavePersona }) => {
  const [name, setName] = useState(persona.name);
  const [enabled, setEnabled] = useState(persona.enabled);
  const [systemPrompt, setSystemPrompt] = useState(persona.systemPrompt);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setName(persona.name);
    setEnabled(persona.enabled);
    setSystemPrompt(persona.systemPrompt);
  }, [persona]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSavePersona({
      ...persona,
      name: name.trim().slice(0, 60) || 'SENTINEL',
      enabled,
      systemPrompt: systemPrompt.trim().slice(0, 4000) || DEFAULT_SENTINEL_PERSONA_PROMPT,
    });
    setSavedNotice('Personality changes saved.');
    setTimeout(() => setSavedNotice(null), 3000);
  };

  const handleReset = async () => {
    setName('SENTINEL');
    setEnabled(true);
    setSystemPrompt(DEFAULT_SENTINEL_PERSONA_PROMPT);
    await onSavePersona({
      ...persona,
      name: 'SENTINEL',
      enabled: true,
      systemPrompt: DEFAULT_SENTINEL_PERSONA_PROMPT,
    });
    setSavedNotice('Restored default SENTINEL persona.');
    setTimeout(() => setSavedNotice(null), 3000);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <form onSubmit={handleSave} className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <SentinelAvatar size="md" className="w-14 h-14" />
          <div className="space-y-0.5">
            <h1 className="text-2xl font-bold text-white">Personality</h1>
            <p className="text-sm text-zinc-400">
              Stored separately from core logic so you can customize or toggle it anytime.
            </p>
          </div>
        </div>

        {/* Persona On / Off Toggle */}
        <div className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-white">Character persona</div>
            <p className="text-xs text-zinc-400">
              {enabled
                ? 'Active: playful, dramatic Japanese yandere voice with honest feedback.'
                : 'Off: plain, direct assistant mode without character banter.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={() => setEnabled((prev) => !prev)}
            className={`relative min-h-[44px] min-w-[60px] flex items-center justify-center shrink-0`}
          >
            <span
              className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                enabled ? 'bg-rose-600' : 'bg-zinc-700'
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
        <div className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 space-y-4">
          <div className="space-y-2">
            <label htmlFor="persona-name" className="block text-sm font-medium text-zinc-200">
              Assistant name
            </label>
            <input
              id="persona-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              className="w-full min-h-[46px] rounded-xl bg-[#0A0A0E] border border-white/10 px-4 text-base text-white focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="persona-prompt" className="block text-sm font-medium text-zinc-200">
                Personality instructions
              </label>
              <span className="text-xs text-zinc-500 tabular-nums">
                {systemPrompt.length} / 4000
              </span>
            </div>
            <textarea
              id="persona-prompt"
              rows={13}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              maxLength={4000}
              className="w-full rounded-xl bg-[#0A0A0E] border border-white/10 p-4 text-sm text-zinc-100 leading-relaxed focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleReset()}
              className="min-h-[44px] px-4 rounded-xl border border-white/12 bg-white/4 hover:bg-white/8 text-sm font-medium text-zinc-200 flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reset default</span>
            </button>

            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Save changes</span>
            </button>
          </div>

          {savedNotice && <p className="text-xs text-zinc-300">{savedNotice}</p>}
        </div>

        {/* Built-in Safety Boundaries */}
        <div className="rounded-2xl bg-[#13131A] border border-white/8 p-4 sm:p-5 space-y-2">
          <h2 className="text-sm font-semibold text-white">Built-in safety boundaries</h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Playful possessiveness stays strictly in character: no real threats, no guilt-tripping,
            no isolating you from friends, family, or other apps, and SENTINEL drops the act to
            speak plainly and kindly whenever you are stressed or discussing a serious topic.
          </p>
        </div>
      </form>
    </div>
  );
};
