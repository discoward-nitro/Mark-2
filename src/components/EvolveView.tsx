import React, { useState } from 'react';
import { Check, Copy, Lock, Sparkles } from 'lucide-react';

export interface EvolveProposal {
  id: string;
  title: string;
  category: string;
  impact: string;
  rationale: string;
  aiStudioPrompt: string;
}

interface EvolveViewProps {
  sessionToken: string;
  isOnline: boolean;
}

const DEFAULT_OFFLINE_PROPOSALS: EvolveProposal[] = [
  {
    id: 'evo_default_1',
    title: 'Voice Push-to-Talk Gesture on Chat',
    category: 'Mobile UX',
    impact: 'Faster one-handed voice chats on Android',
    rationale: 'Holding the mic button to record and releasing to auto-send feels like a walkie-talkie when walking or driving.',
    aiStudioPrompt:
      'Upgrade SENTINEL chat voice input to support press-and-hold push-to-talk on mobile while keeping tap-to-toggle as an option. Keep all existing security, memory, and free browser Web Speech API logic intact.',
  },
  {
    id: 'evo_default_2',
    title: 'Creator Studio Preset Templates',
    category: 'Creator Studio',
    impact: 'Start Shorts and Reels in one tap',
    rationale: 'Pre-built scene templates (Top 3 List, Myth vs Fact, Quick Tutorial) speed up offline Canvas Video Maker workflows.',
    aiStudioPrompt:
      'Add a Template Picker to SENTINEL Studio > Video Maker with 4 free offline presets (Top 3 List, Myth vs Fact, Storytime, Product Breakdown) that pre-populate timed scenes and transitions. Keep zero yellow/orange colors.',
  },
  {
    id: 'evo_default_3',
    title: 'Scheduled Daily Briefing Card',
    category: 'Productivity',
    impact: 'Morning overview of open reminders and notes',
    rationale: 'A clean one-tap Morning Briefing button in Chat summarizes due reminders, recent notes, and current date/time without running autonomously.',
    aiStudioPrompt:
      'Add a manual "Morning Briefing" quick-action button on SENTINEL Chat that asks SENTINEL to summarize my open reminders, latest notes, and today\'s date in my selected HUD mode. Never run actions automatically without my tap.',
  },
  {
    id: 'evo_default_4',
    title: 'Offline Prompt Snippets Library',
    category: 'Workflow',
    impact: 'Reuse your favorite prompts in one tap',
    rationale: 'Saving frequently used prompts locally lets you trigger complex research or writing tasks on mobile without retyping.',
    aiStudioPrompt:
      'Add a saved Prompt Snippets drawer accessible from SENTINEL Chat composer so I can create, edit, delete, and insert favorite prompts in one tap. Store offline in LocalStorage and include them in JSON export/import backups.',
  },
];

export const EvolveView: React.FC<EvolveViewProps> = ({ sessionToken, isOnline }) => {
  const [focus, setFocus] = useState('');
  const [proposals, setProposals] = useState<EvolveProposal[]>(DEFAULT_OFFLINE_PROPOSALS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!isOnline) {
      setError('Generating fresh AI suggestions requires an internet connection. Offline proposals are shown below.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/evolve/suggest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ focus: focus.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        proposals?: EvolveProposal[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.proposals) || data.proposals.length === 0) {
        throw new Error(data.error || 'Could not generate new suggestions.');
      }
      setProposals(data.proposals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate suggestions.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPrompt = async (proposal: EvolveProposal) => {
    try {
      await navigator.clipboard.writeText(proposal.aiStudioPrompt);
      setCopiedId(proposal.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-4xl mx-auto space-y-5 pb-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-white">Evolve</h1>
          <p className="text-sm text-slate-400">
            SENTINEL suggests safe, free upgrades for herself. Copy any idea as a ready-to-paste AI Studio prompt.
          </p>
        </div>

        {/* Strict No-Auto-Upgrade Banner */}
        <div className="hud-glass-elevated rounded-2xl p-4 border-[var(--hud-border-strong)] flex items-start gap-3">
          <Lock className="w-5 h-5 hud-accent-text shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <h2 className="text-sm font-bold text-white">Nothing changes automatically</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Self-upgrade execution stays OFF. SENTINEL only drafts proposals here — you decide what to build by copying a prompt into AI Studio yourself.
            </p>
          </div>
        </div>

        {/* Brainstorm Form */}
        <form onSubmit={handleGenerate} className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
          <label htmlFor="evolve-focus" className="text-xs font-medium text-slate-300 block">
            Optional focus area (leave blank for general improvements)
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="evolve-focus"
              type="text"
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              maxLength={300}
              placeholder="e.g. Android offline study tools, faster Shorts workflow, voice shortcuts"
              className="flex-1 min-h-[46px] rounded-xl bg-black/50 border border-white/12 px-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
            />
            <button
              type="submit"
              disabled={loading}
              className="min-h-[46px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40"
            >
              <Sparkles className="w-4 h-4" />
              <span>{loading ? 'Thinking...' : 'Generate ideas'}</span>
            </button>
          </div>
          {error && (
            <p className="text-xs text-red-300">{error}</p>
          )}
        </form>

        {/* Proposals Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {proposals.map((item) => {
            const copied = copiedId === item.id;
            return (
              <div key={item.id} className="hud-glass rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--hud-accent-soft)] hud-accent-text">
                      {item.category}
                    </span>
                    <span className="text-[11px] text-slate-400 truncate">{item.impact}</span>
                  </div>
                  <h3 className="text-base font-bold text-white">{item.title}</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">{item.rationale}</p>

                  <details className="rounded-xl bg-black/40 border border-white/8 p-3">
                    <summary className="text-[11px] font-medium text-slate-300 cursor-pointer">
                      Preview AI Studio prompt
                    </summary>
                    <p className="mt-2 text-xs font-mono text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {item.aiStudioPrompt}
                    </p>
                  </details>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyPrompt(item)}
                  className="min-h-[44px] w-full rounded-xl hud-accent-btn text-xs font-semibold flex items-center justify-center gap-2"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Copied for AI Studio!' : 'Copy as AI Studio prompt'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
