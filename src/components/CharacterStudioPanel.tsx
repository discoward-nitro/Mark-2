import React, { useState } from 'react';
import { Check, Plus, Sparkles, Trash2, Users, Volume2 } from 'lucide-react';
import {
  BUILTIN_CHARACTERS,
  EXPRESSION_META,
  type BanterLevel,
  type CharacterProfile,
  type ExpressionState,
} from '../../shared/characters';

interface CharacterStudioPanelProps {
  customCharacters: CharacterProfile[];
  activeCharacterIds: string[];
  onSaveCustomCharacters: (next: CharacterProfile[]) => void;
  onChangeActiveCharacterIds: (nextIds: string[]) => void;
  onPreviewVoice: (character: CharacterProfile) => void;
}

const ACCENT_PRESETS = ['#f472b6', '#a78bfa', '#38bdf8', '#f59e0b', '#2dd4bf', '#fb7185'];

export const CharacterStudioPanel: React.FC<CharacterStudioPanelProps> = ({
  customCharacters,
  activeCharacterIds,
  onSaveCustomCharacters,
  onChangeActiveCharacterIds,
  onPreviewVoice,
}) => {
  const allCharacters = [...BUILTIN_CHARACTERS, ...customCharacters];

  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftArchetype, setDraftArchetype] = useState('');
  const [draftTagline, setDraftTagline] = useState('');
  const [draftPersonality, setDraftPersonality] = useState('');
  const [draftStyle, setDraftStyle] = useState('');
  const [draftBanter, setDraftBanter] = useState<BanterLevel>('playful');
  const [draftAccent, setDraftAccent] = useState('#38bdf8');
  const [draftPitch, setDraftPitch] = useState(1.06);
  const [draftRate, setDraftRate] = useState(1.02);
  const [formError, setFormError] = useState<string | null>(null);
  const [previewExpr, setPreviewExpr] = useState<ExpressionState>('playful');

  const toggleCharacter = (id: string) => {
    if (activeCharacterIds.includes(id)) {
      onChangeActiveCharacterIds(activeCharacterIds.filter((x) => x !== id));
    } else if (activeCharacterIds.length < 3) {
      onChangeActiveCharacterIds([...activeCharacterIds, id]);
    } else {
      // Replace oldest selection so multi-character stays capped at 3 crisp voices
      onChangeActiveCharacterIds([...activeCharacterIds.slice(1), id]);
    }
  };

  const handleCreate = () => {
    const name = draftName.trim();
    const personality = draftPersonality.trim();
    if (!name || !personality) {
      setFormError('Give your character a name and personality description.');
      return;
    }
    const created: CharacterProfile = {
      id: `char_${Date.now()}`,
      name: name.slice(0, 40),
      archetype: draftArchetype.trim().slice(0, 60) || 'Custom Character',
      tagline: draftTagline.trim().slice(0, 140) || 'Custom AI roleplay persona.',
      personality: personality.slice(0, 1200),
      speechStyle:
        draftStyle.trim().slice(0, 600) || 'Expressive, witty, natural conversational cadence.',
      accentHex: draftAccent,
      banterLevel: draftBanter,
      voicePreset: {
        pitch: draftPitch,
        rate: draftRate,
        voiceHint: '',
      },
      isBuiltin: false,
    };
    const nextList = [created, ...customCharacters].slice(0, 20);
    onSaveCustomCharacters(nextList);
    onChangeActiveCharacterIds([created.id]);
    setDraftName('');
    setDraftArchetype('');
    setDraftTagline('');
    setDraftPersonality('');
    setDraftStyle('');
    setFormError(null);
    setCreating(false);
  };

  const handleDeleteCustom = (id: string) => {
    onSaveCustomCharacters(customCharacters.filter((c) => c.id !== id));
    if (activeCharacterIds.includes(id)) {
      onChangeActiveCharacterIds(activeCharacterIds.filter((x) => x !== id));
    }
  };

  const activeNames = allCharacters
    .filter((c) => activeCharacterIds.includes(c.id))
    .map((c) => c.name);

  return (
    <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 hud-accent-text" />
            <h2 className="text-sm font-semibold text-white">Character Studio &amp; Multi-Character Dialogue</h2>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Pick 1 character for solo banter or up to 3 for multi-character dialogue in Chat. Each character keeps a
            distinct voice pitch/speed and style. Tasteful, playful teasing only (strictly non-explicit).
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeCharacterIds.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeActiveCharacterIds([])}
              className="min-h-[34px] px-3 rounded-lg border border-white/15 bg-white/5 text-[11px] text-slate-200 hover:bg-white/10"
            >
              Use Default SENTINEL
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="min-h-[34px] px-3 rounded-lg hud-accent-btn text-[11px] font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{creating ? 'Cancel' : 'New Character'}</span>
          </button>
        </div>
      </div>

      {/* Active Roster Indicator */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
        <span className="text-slate-400 uppercase tracking-wider">Active in Chat:</span>
        {activeNames.length === 0 ? (
          <span className="text-slate-300">Default SENTINEL Mode</span>
        ) : (
          <span className="hud-accent-text">
            {activeNames.join(' + ')}
            {activeNames.length > 1 ? ' (Multi-Character Dialogue)' : ''}
          </span>
        )}
      </div>

      {/* Custom Character Builder Form */}
      {creating && (
        <div className="rounded-xl bg-black/45 border border-white/12 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="Character name (e.g. Sora)"
              maxLength={40}
              className="min-h-[40px] rounded-lg bg-black/60 border border-white/15 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
            />
            <input
              type="text"
              value={draftArchetype}
              onChange={(e) => setDraftArchetype(e.target.value)}
              placeholder="Archetype (e.g. Cheeky Hacker)"
              maxLength={60}
              className="min-h-[40px] rounded-lg bg-black/60 border border-white/15 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
            />
          </div>
          <input
            type="text"
            value={draftTagline}
            onChange={(e) => setDraftTagline(e.target.value)}
            placeholder="Short tagline"
            maxLength={140}
            className="w-full min-h-[38px] rounded-lg bg-black/60 border border-white/15 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
          />
          <textarea
            rows={2}
            value={draftPersonality}
            onChange={(e) => setDraftPersonality(e.target.value)}
            placeholder="Personality (e.g. Witty, confident, teasing rival who loves clever puzzles...)"
            maxLength={1200}
            className="w-full rounded-lg bg-black/60 border border-white/15 p-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
          />
          <input
            type="text"
            value={draftStyle}
            onChange={(e) => setDraftStyle(e.target.value)}
            placeholder="Speech style (e.g. Short punchy lines, dry comebacks, warm laughs)"
            maxLength={600}
            className="w-full min-h-[38px] rounded-lg bg-black/60 border border-white/15 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
          />

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <label className="flex items-center gap-1.5">
              <span>Banter:</span>
              <select
                value={draftBanter}
                onChange={(e) => setDraftBanter(e.target.value as BanterLevel)}
                className="rounded bg-black/70 border border-white/15 px-2 py-1 text-xs text-white"
              >
                <option value="off">Minimal / Dry</option>
                <option value="light">Light Charm</option>
                <option value="playful">Playful Teasing</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 font-mono">
              <span>Pitch {draftPitch.toFixed(2)}</span>
              <input
                type="range"
                min={0.65}
                max={1.45}
                step={0.02}
                value={draftPitch}
                onChange={(e) => setDraftPitch(Number(e.target.value))}
                className="w-20 accent-sky-400"
              />
            </label>

            <label className="flex items-center gap-1.5 font-mono">
              <span>Rate {draftRate.toFixed(2)}</span>
              <input
                type="range"
                min={0.78}
                max={1.25}
                step={0.02}
                value={draftRate}
                onChange={(e) => setDraftRate(Number(e.target.value))}
                className="w-20 accent-amber-400"
              />
            </label>

            <div className="flex items-center gap-1.5">
              {ACCENT_PRESETS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setDraftAccent(hex)}
                  aria-label={`Accent ${hex}`}
                  className={`w-5 h-5 rounded-full border-2 ${
                    draftAccent === hex ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          {formError && <p className="text-xs text-rose-300">{formError}</p>}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleCreate}
              className="min-h-[38px] px-4 rounded-lg hud-accent-btn text-xs font-semibold"
            >
              Create &amp; Select
            </button>
          </div>
        </div>
      )}

      {/* Character Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {allCharacters.map((c) => {
          const selected = activeCharacterIds.includes(c.id);
          return (
            <div
              key={c.id}
              className={`rounded-xl p-3.5 border transition-colors flex flex-col gap-2 ${
                selected
                  ? 'bg-white/[0.08] border-[var(--hud-accent)]'
                  : 'bg-black/35 border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => toggleCharacter(c.id)}
                  className="text-left flex-1 min-w-0"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: c.accentHex }}
                    />
                    <span className="text-sm font-semibold text-white truncate">{c.name}</span>
                    {selected && <Check className="w-3.5 h-3.5 hud-accent-text shrink-0" />}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                    {c.archetype} · Banter: {c.banterLevel}
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPreviewVoice(c)}
                    title={`Preview ${c.name}'s voice`}
                    className="p-1.5 rounded-lg border border-white/10 bg-black/40 text-slate-200 hover:border-sky-400/50"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  {!c.isBuiltin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCustom(c.id)}
                      title={`Delete ${c.name}`}
                      className="p-1.5 rounded-lg border border-white/10 bg-black/40 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{c.tagline}</p>
              <div className="text-[10px] font-mono text-slate-400">
                Voice: pitch {c.voicePreset.pitch.toFixed(2)} · rate {c.voicePreset.rate.toFixed(2)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Emotional Expression State Preview */}
      <div className="pt-2 border-t border-white/10 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-400">
          <Sparkles className="w-3.5 h-3.5 hud-accent-text" />
          <span>Expression States (auto-detected on chat replies)</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(EXPRESSION_META) as ExpressionState[]).map((stateKey) => {
            const meta = EXPRESSION_META[stateKey];
            const isActive = previewExpr === stateKey;
            return (
              <button
                key={stateKey}
                type="button"
                onClick={() => setPreviewExpr(stateKey)}
                className={`px-2.5 py-1 rounded-md border text-[10px] font-mono uppercase tracking-wider transition-transform ${
                  isActive ? 'scale-105 bg-white/10 text-white' : 'bg-black/30 text-slate-300 border-white/10'
                }`}
                style={{ borderColor: isActive ? meta.colorHex : undefined, color: isActive ? meta.colorHex : undefined }}
              >
                {meta.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
