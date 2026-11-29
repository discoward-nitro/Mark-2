import React, { useState } from 'react';
import {
  Bot,
  Check,
  MessageSquare,
  Network,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { CustomAgent } from '../../shared/agents';
import type { PersonaConfig } from '../../shared/persona';
import type { Skill } from '../../shared/skills';
import { ALL_TOOL_NAMES, TOOL_META, type ToolName } from '../../shared/tools';
import { makeSafeId } from '../lib/storage';
import { SafeMarkdown } from './SafeMarkdown';

interface MultiAgentReport {
  goal: string;
  depthUsed: number;
  delegations: Array<{
    agentName: string;
    subtask: string;
    contribution: string;
  }>;
  finalAnswer: string;
}

interface AgentsViewProps {
  agents: CustomAgent[];
  activeAgentId: string | null;
  skills: Skill[];
  persona: PersonaConfig;
  sessionToken: string;
  isOnline: boolean;
  onSaveAgent: (agent: CustomAgent) => void;
  onDeleteAgent: (id: string) => void;
  onChatWithAgent: (agent: CustomAgent) => void;
  onReturnToSentinel: () => void;
}

interface AgentFormState {
  id: string | null;
  name: string;
  tagline: string;
  personality: string;
  rules: string;
  allowedTools: ToolName[];
  skillIds: string[];
}

const EMPTY_AGENT_FORM: AgentFormState = {
  id: null,
  name: '',
  tagline: '',
  personality: '',
  rules: '',
  allowedTools: ['calculate', 'get_current_datetime', 'manage_notes', 'web_research'],
  skillIds: [],
};

export const AgentsView: React.FC<AgentsViewProps> = ({
  agents,
  activeAgentId,
  skills,
  persona,
  sessionToken,
  isOnline,
  onSaveAgent,
  onDeleteAgent,
  onChatWithAgent,
  onReturnToSentinel,
}) => {
  const [forgeOpen, setForgeOpen] = useState(false);
  const [describeText, setDescribeText] = useState('');
  const [forging, setForging] = useState(false);
  const [form, setForm] = useState<AgentFormState>(EMPTY_AGENT_FORM);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  // Wave C: Multi-Agent Supervisor state
  const [missionGoal, setMissionGoal] = useState('');
  const [orchestrating, setOrchestrating] = useState(false);
  const [multiReport, setMultiReport] = useState<MultiAgentReport | null>(null);

  const handleRunSupervisor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!missionGoal.trim() || orchestrating) return;
    if (!isOnline) {
      setFeedback({ tone: 'error', text: 'Multi-Agent Supervisor requires an internet connection.' });
      return;
    }
    setOrchestrating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/agents/orchestrate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          goal: missionGoal.trim(),
          agents: agents.slice(0, 3).map((a) => ({
            name: a.name,
            tagline: a.tagline,
            personality: a.personality,
            rules: a.rules,
          })),
          persona: {
            enabled: persona.enabled,
            mode: persona.mode,
            name: persona.name,
            systemPrompt: persona.systemPrompt,
          },
        }),
      });
      const data = (await res.json()) as { report?: MultiAgentReport; error?: string };
      if (!res.ok || !data.report) {
        setFeedback({ tone: 'error', text: data.error || 'Could not run Multi-Agent Supervisor.' });
      } else {
        setMultiReport(data.report);
      }
    } catch {
      setFeedback({ tone: 'error', text: 'Network error while running Multi-Agent Supervisor.' });
    } finally {
      setOrchestrating(false);
    }
  };

  const openNewForge = () => {
    setForm(EMPTY_AGENT_FORM);
    setDescribeText('');
    setFeedback(null);
    setForgeOpen(true);
  };

  const openEditAgent = (agent: CustomAgent) => {
    setForm({
      id: agent.id,
      name: agent.name,
      tagline: agent.tagline,
      personality: agent.personality,
      rules: agent.rules,
      allowedTools: [...agent.allowedTools],
      skillIds: [...agent.skillIds],
    });
    setDescribeText('');
    setFeedback(null);
    setForgeOpen(true);
  };

  const handleForgeDraft = async () => {
    if (!describeText.trim() || forging) return;
    if (!isOnline) {
      setFeedback({ tone: 'error', text: 'Forging an agent draft requires an internet connection.' });
      return;
    }
    setForging(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/agents/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          description: describeText.trim(),
          availableSkills: skills.map((s) => ({ id: s.id, name: s.name })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        draft?: {
          name: string;
          tagline: string;
          personality: string;
          rules: string;
          allowedTools: ToolName[];
          skillIds: string[];
        };
        error?: string;
      };
      if (!res.ok || !data.draft) {
        throw new Error(data.error || 'Could not forge assistant draft.');
      }
      setForm({
        id: form.id,
        name: data.draft.name,
        tagline: data.draft.tagline,
        personality: data.draft.personality,
        rules: data.draft.rules,
        allowedTools: data.draft.allowedTools,
        skillIds: data.draft.skillIds,
      });
      setFeedback({
        tone: 'info',
        text: 'Agent blueprint drafted! Edit anything below and tap Save agent.',
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to forge agent.',
      });
    } finally {
      setForging(false);
    }
  };

  const toggleTool = (tool: ToolName) => {
    setForm((prev) => ({
      ...prev,
      allowedTools: prev.allowedTools.includes(tool)
        ? prev.allowedTools.filter((t) => t !== tool)
        : [...prev.allowedTools, tool],
    }));
  };

  const toggleSkillId = (id: string) => {
    setForm((prev) => ({
      ...prev,
      skillIds: prev.skillIds.includes(id)
        ? prev.skillIds.filter((s) => s !== id)
        : [...prev.skillIds, id],
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    const personality = form.personality.trim();
    if (!name || !personality) {
      setFeedback({ tone: 'error', text: 'Agent name and personality are required.' });
      return;
    }
    const existing = form.id ? agents.find((a) => a.id === form.id) : null;
    const now = Date.now();
    const nextAgent: CustomAgent = {
      id: existing?.id ?? makeSafeId('agent'),
      name: name.slice(0, 60),
      tagline: (form.tagline.trim() || 'Custom forged assistant').slice(0, 140),
      personality: personality.slice(0, 2500),
      rules: form.rules.trim().slice(0, 2000),
      allowedTools: form.allowedTools,
      skillIds: form.skillIds,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    onSaveAgent(nextAgent);
    setForgeOpen(false);
    setFeedback({ tone: 'info', text: `Saved agent "${nextAgent.name}".` });
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-4xl mx-auto space-y-5 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-white">Agent Forge</h1>
            <p className="text-sm text-slate-400">
              Describe a specialist assistant in words. SENTINEL drafts its persona, rules, tools, and skills.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeAgentId && (
              <button
                type="button"
                onClick={onReturnToSentinel}
                className="min-h-[44px] px-3.5 rounded-xl hud-glass text-xs font-medium text-slate-200 hover:text-white"
              >
                Switch back to SENTINEL
              </button>
            )}
            <button
              type="button"
              onClick={openNewForge}
              className="min-h-[44px] px-4 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Forge agent</span>
            </button>
          </div>
        </div>

        <div className="hud-glass rounded-xl px-4 py-3 text-xs text-slate-300 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 hud-accent-text shrink-0" />
          <span>
            Custom agents run on SENTINEL&apos;s engine, act only when you message them, and can never exceed SENTINEL&apos;s permissions or skip approvals.
          </span>
        </div>

        {feedback && (
          <div
            className={`rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2 ${
              feedback.tone === 'error'
                ? 'bg-red-950/70 border border-red-500/35 text-red-200'
                : 'hud-glass-elevated text-slate-100'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-400 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Forge Editor */}
        {forgeOpen && (
          <div className="hud-glass-elevated rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white">
                {form.id ? `Edit ${form.name}` : 'Forge new assistant'}
              </h2>
              <button
                type="button"
                onClick={() => setForgeOpen(false)}
                aria-label="Close forge"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* AI Auto-Forge Prompt */}
            <div className="rounded-xl bg-black/40 border border-white/10 p-3.5 space-y-2.5">
              <label className="text-xs font-semibold hud-accent-text block">
                Describe the assistant in plain words (optional)
              </label>
              <textarea
                rows={2}
                value={describeText}
                onChange={(e) => setDescribeText(e.target.value)}
                maxLength={1200}
                placeholder="Example: A strict YouTube Shorts strategist who tears down my hooks, gives blunt retention advice, and researches trending topics."
                className="w-full rounded-xl bg-black/50 border border-white/12 p-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
              />
              <button
                type="button"
                disabled={forging || !describeText.trim()}
                onClick={() => void handleForgeDraft()}
                className="min-h-[42px] px-4 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-2 disabled:opacity-40"
              >
                <Sparkles className="w-4 h-4" />
                <span>{forging ? 'Forging blueprint...' : 'Draft with SENTINEL'}</span>
              </button>
            </div>

            {/* Editable Fields */}
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Agent name</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    maxLength={60}
                    placeholder="e.g. Hook Architect"
                    className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Tagline</label>
                  <input
                    type="text"
                    value={form.tagline}
                    onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                    maxLength={140}
                    placeholder="Short-form video & retention specialist"
                    className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Personality &amp; role</label>
                <textarea
                  rows={3}
                  value={form.personality}
                  onChange={(e) => setForm({ ...form, personality: e.target.value })}
                  maxLength={2500}
                  placeholder="How this assistant speaks, thinks, and approaches problems..."
                  className="w-full rounded-xl bg-black/50 border border-white/12 p-3 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Rules &amp; boundaries</label>
                <textarea
                  rows={3}
                  value={form.rules}
                  onChange={(e) => setForm({ ...form, rules: e.target.value })}
                  maxLength={2000}
                  placeholder="Specific rules this agent should follow (SENTINEL's safety & approval gates always remain enforced)"
                  className="w-full rounded-xl bg-black/50 border border-white/12 p-3 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                />
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-slate-300 block">Allowed tools</span>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_TOOL_NAMES.map((tool) => {
                    const selected = form.allowedTools.includes(tool);
                    return (
                      <button
                        key={tool}
                        type="button"
                        onClick={() => toggleTool(tool)}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                          selected
                            ? 'border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white'
                            : 'border-white/10 bg-black/30 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {TOOL_META[tool].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {skills.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-medium text-slate-300 block">Linked skills</span>
                  <div className="flex flex-wrap gap-1.5">
                    {skills.map((skill) => {
                      const selected = form.skillIds.includes(skill.id);
                      return (
                        <button
                          key={skill.id}
                          type="button"
                          onClick={() => toggleSkillId(skill.id)}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                            selected
                              ? 'border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white'
                              : 'border-white/10 bg-black/30 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {skill.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setForgeOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl bg-white/8 hover:bg-white/12 text-sm text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>Save agent</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Agents List */}
        {agents.length === 0 ? (
          <div className="hud-glass rounded-2xl p-8 text-center space-y-3">
            <Bot className="w-8 h-8 hud-accent-text mx-auto" />
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-white">No forged agents yet</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Tap &ldquo;Forge agent&rdquo; to create a dedicated coach, researcher, script doctor, or study partner in seconds.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {agents.map((agent) => {
              const isActive = activeAgentId === agent.id;
              const linkedSkillNames = agent.skillIds
                .map((id) => skills.find((s) => s.id === id)?.name)
                .filter(Boolean);

              return (
                <div
                  key={agent.id}
                  className={`hud-glass rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                    isActive ? 'border-[var(--hud-border-strong)]' : ''
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <Bot className="w-4 h-4 hud-accent-text shrink-0" />
                          <h3 className="text-base font-semibold text-white truncate">{agent.name}</h3>
                        </div>
                        <p className="text-xs hud-accent-text">{agent.tagline}</p>
                      </div>
                      {isActive && (
                        <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--hud-accent-soft)] hud-accent-text shrink-0">
                          Active
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-300 line-clamp-3 leading-relaxed">
                      {agent.personality}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Wrench className="w-3 h-3 text-slate-500" />
                      {agent.allowedTools.length === 0 ? (
                        <span className="text-[10px] text-slate-500">Chat only (no tools)</span>
                      ) : (
                        agent.allowedTools.map((t) => (
                          <span
                            key={t}
                            className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/45 border border-white/10 text-slate-300"
                          >
                            {TOOL_META[t]?.label || t}
                          </span>
                        ))
                      )}
                    </div>

                    {linkedSkillNames.length > 0 && (
                      <div className="text-[11px] text-slate-400">
                        Skills: <span className="text-slate-200">{linkedSkillNames.join(', ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/8">
                    <button
                      type="button"
                      onClick={() => onChatWithAgent(agent)}
                      className="min-h-[42px] px-4 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Chat</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditAgent(agent)}
                        className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/8"
                        aria-label={`Edit ${agent.name}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAgent(agent.id)}
                        className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-red-300 hover:bg-red-950/40"
                        aria-label={`Delete ${agent.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Wave C: Multi-Agent Supervisor Panel (Bounded Depth <= 2) */}
        <section className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Network className="w-4 h-4 hud-accent-text" />
                <span>Multi-Agent Supervisor (Max Depth 2)</span>
              </h2>
              <span className="text-[11px] font-mono text-slate-400">
                {agents.length > 0 ? `${Math.min(agents.length, 3)} forged agents ready` : 'Built-in Strategist + Critic'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Give SENTINEL a complex goal: she delegates bounded subtasks to your forged specialist
              agents and delivers the final synthesis in her active persona voice.
            </p>
          </div>

          <form onSubmit={(e) => void handleRunSupervisor(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={missionGoal}
              onChange={(e) => setMissionGoal(e.target.value)}
              placeholder="e.g., Plan a 7-day launch roadmap for my free YouTube channel with risks & script hooks"
              className="flex-1 min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
            />
            <button
              type="submit"
              disabled={orchestrating || !missionGoal.trim() || !isOnline}
              className="min-h-[44px] px-4 rounded-xl hud-accent-btn text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{orchestrating ? 'Coordinating...' : 'Run Supervisor'}</span>
            </button>
          </form>

          {multiReport && (
            <div className="space-y-3 pt-2 border-t border-white/8">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {multiReport.delegations.map((d, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-1 text-xs"
                  >
                    <div className="font-semibold hud-accent-text">{d.agentName}</div>
                    <div className="text-[11px] text-slate-400">Subtask: {d.subtask}</div>
                    <p className="text-slate-200 leading-relaxed">{d.contribution}</p>
                  </div>
                ))}
              </div>
              <div className="rounded-xl bg-black/55 border border-[var(--hud-border-strong)] p-3.5 space-y-1.5">
                <div className="text-[11px] font-semibold hud-accent-text uppercase tracking-wider">
                  {persona.name} Final Synthesis (Depth {multiReport.depthUsed}/2)
                </div>
                <SafeMarkdown content={multiReport.finalAnswer} />
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
