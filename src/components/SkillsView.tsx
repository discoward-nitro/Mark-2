import React, { useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Download,
  FileJson,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { sanitizeSkill, type Skill } from '../../shared/skills';
import { ALL_TOOL_NAMES, TOOL_META, type ToolName } from '../../shared/tools';
import { makeSafeId } from '../lib/storage';

interface SkillsViewProps {
  skills: Skill[];
  recentUserMessages?: string[];
  sessionToken: string;
  isOnline: boolean;
  onSaveSkill: (skill: Skill) => void;
  onToggleSkill: (id: string) => void;
  onDeleteSkill: (id: string) => void;
  onImportSkills: (imported: Skill[]) => void;
}

type CreatorMode = 'write' | 'describe' | 'paste';

interface SkillDraftForm {
  id: string | null;
  name: string;
  description: string;
  instructions: string;
  allowedTools: ToolName[];
  triggerPhrasesRaw: string;
  enabled: boolean;
}

const EMPTY_FORM: SkillDraftForm = {
  id: null,
  name: '',
  description: '',
  instructions: '',
  allowedTools: ['web_research', 'manage_notes'],
  triggerPhrasesRaw: '',
  enabled: true,
};

export const SkillsView: React.FC<SkillsViewProps> = ({
  skills,
  recentUserMessages = [],
  sessionToken,
  isOnline,
  onSaveSkill,
  onToggleSkill,
  onDeleteSkill,
  onImportSkills,
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const [creatorMode, setCreatorMode] = useState<CreatorMode>('write');
  const [form, setForm] = useState<SkillDraftForm>(EMPTY_FORM);
  const [describePrompt, setDescribePrompt] = useState('');
  const [pasteInput, setPasteInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const openNewEditor = (mode: CreatorMode) => {
    setForm(EMPTY_FORM);
    setCreatorMode(mode);
    setDescribePrompt('');
    setPasteInput('');
    setFeedback(null);
    setEditorOpen(true);
  };

  const openEditSkill = (skill: Skill) => {
    setForm({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      allowedTools: [...skill.allowedTools],
      triggerPhrasesRaw: skill.triggerPhrases.join(', '),
      enabled: skill.enabled,
    });
    setCreatorMode('write');
    setFeedback(null);
    setEditorOpen(true);
  };

  const toggleAllowedTool = (tool: ToolName) => {
    setForm((prev) => ({
      ...prev,
      allowedTools: prev.allowedTools.includes(tool)
        ? prev.allowedTools.filter((t) => t !== tool)
        : [...prev.allowedTools, tool],
    }));
  };

  const handleGenerateFromDescription = async () => {
    if (!describePrompt.trim() || generating) return;
    if (!isOnline) {
      setFeedback({ tone: 'error', text: 'AI skill drafting requires an internet connection.' });
      return;
    }
    setGenerating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/skills/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ description: describePrompt.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        draft?: {
          name: string;
          description: string;
          instructions: string;
          allowedTools: ToolName[];
          triggerPhrases: string[];
        };
        error?: string;
      };
      if (!res.ok || !data.draft) {
        throw new Error(data.error || 'Could not draft skill.');
      }
      setForm({
        id: null,
        name: data.draft.name,
        description: data.draft.description,
        instructions: data.draft.instructions,
        allowedTools: data.draft.allowedTools,
        triggerPhrasesRaw: data.draft.triggerPhrases.join(', '),
        enabled: true,
      });
      setCreatorMode('write');
      setFeedback({ tone: 'info', text: 'Draft ready! Review or edit anything below, then tap Save skill.' });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate skill draft.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleSuggestFromChats = async () => {
    if (suggesting) return;
    if (!isOnline) {
      setFeedback({ tone: 'error', text: 'Pattern-based skill suggestions require an internet connection.' });
      return;
    }
    setSuggesting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/skills/suggest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          recentMessages: recentUserMessages.slice(0, 15),
          existingSkills: skills.map((s) => s.name),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        suggestion?: {
          name: string;
          description: string;
          instructions: string;
          triggerPhrases: string[];
          detectedPattern: string;
        };
        error?: string;
      };
      if (!res.ok || !data.suggestion) {
        throw new Error(data.error || 'Could not analyze recent chat patterns.');
      }
      setForm({
        id: null,
        name: data.suggestion.name,
        description: data.suggestion.description,
        instructions: data.suggestion.instructions,
        allowedTools: ['web_research', 'manage_notes'],
        triggerPhrasesRaw: (data.suggestion.triggerPhrases || []).join(', '),
        enabled: true,
      });
      setCreatorMode('write');
      setEditorOpen(true);
      setFeedback({
        tone: 'info',
        text: `Pattern spotted: ${data.suggestion.detectedPattern}. Review and tap Save skill only if you want it.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to suggest skill from chat history.',
      });
    } finally {
      setSuggesting(false);
    }
  };

  const handleParsePasted = () => {
    const raw = pasteInput.trim();
    if (!raw) return;
    setFeedback(null);

    // 1. Try JSON first (single skill or array of skills)
    if (raw.startsWith('{') || raw.startsWith('[')) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed
            .map((item) => sanitizeSkill(item, makeSafeId('skill')))
            .filter((s): s is Skill => Boolean(s));
          if (valid.length === 0) {
            setFeedback({ tone: 'error', text: 'No valid skill objects found in pasted JSON.' });
            return;
          }
          onImportSkills(valid);
          setEditorOpen(false);
          setFeedback({ tone: 'info', text: `Imported ${valid.length} skill(s) from pasted JSON.` });
          return;
        }
        const single = sanitizeSkill(parsed, makeSafeId('skill'));
        if (single) {
          setForm({
            id: null,
            name: single.name,
            description: single.description,
            instructions: single.instructions,
            allowedTools: single.allowedTools,
            triggerPhrasesRaw: single.triggerPhrases.join(', '),
            enabled: single.enabled,
          });
          setCreatorMode('write');
          setFeedback({ tone: 'info', text: 'Parsed JSON skill. Review and tap Save skill.' });
          return;
        }
      } catch {
        // Fall through to Markdown parsing
      }
    }

    // 2. Parse Markdown skill (# Name, optional description, body as instructions)
    const lines = raw.split('\n');
    const headingIdx = lines.findIndex((l) => /^#\s+/.test(l.trim()));
    const extractedName =
      headingIdx >= 0
        ? lines[headingIdx].replace(/^#+\s*/, '').trim().slice(0, 80)
        : 'Pasted Skill';
    const remaining = lines.filter((_, i) => i !== headingIdx).join('\n').trim();
    setForm({
      id: null,
      name: extractedName,
      description: `Imported markdown instructions for ${extractedName}.`.slice(0, 240),
      instructions: remaining || raw,
      allowedTools: ['manage_notes'],
      triggerPhrasesRaw: extractedName.toLowerCase(),
      enabled: true,
    });
    setCreatorMode('write');
    setFeedback({ tone: 'info', text: 'Parsed Markdown into the editor. Adjust triggers and tap Save.' });
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    const instructions = form.instructions.trim();
    if (!name || !instructions) {
      setFeedback({ tone: 'error', text: 'Skill name and instructions are required.' });
      return;
    }

    const triggerPhrases = form.triggerPhrasesRaw
      .split(',')
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 16);

    const existing = form.id ? skills.find((s) => s.id === form.id) : null;
    const now = Date.now();
    const nextSkill: Skill = {
      id: existing?.id ?? makeSafeId('skill'),
      name: name.slice(0, 80),
      description: (form.description.trim() || 'Custom SENTINEL skill.').slice(0, 240),
      instructions: instructions.slice(0, 4000),
      allowedTools: form.allowedTools,
      triggerPhrases,
      enabled: form.enabled,
      builtIn: existing?.builtIn ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    onSaveSkill(nextSkill);
    setEditorOpen(false);
    setFeedback({ tone: 'info', text: `Saved skill "${nextSkill.name}".` });
  };

  const handleExportAll = () => {
    const blob = new Blob([JSON.stringify(skills, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentinel-skills-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.skills) ? parsed.skills : [parsed];
      const cleaned = arr
        .map((item: unknown) => sanitizeSkill(item, makeSafeId('skill')))
        .filter((s: Skill | null): s is Skill => Boolean(s));
      if (cleaned.length === 0) {
        setFeedback({ tone: 'error', text: 'No valid skills found in that JSON file.' });
        return;
      }
      onImportSkills(cleaned);
      setFeedback({ tone: 'info', text: `Imported ${cleaned.length} skill(s).` });
    } catch {
      setFeedback({ tone: 'error', text: 'Invalid JSON file.' });
    }
  };

  const enabledCount = skills.filter((s) => s.enabled).length;

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-4xl mx-auto space-y-5 pb-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-white">Skills</h1>
            <p className="text-sm text-slate-400">
              {enabledCount} of {skills.length} enabled · SENTINEL automatically applies relevant skills in chat.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openNewEditor('describe')}
              className="min-h-[44px] px-4 rounded-xl hud-accent-btn text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              <span>Describe skill</span>
            </button>
            <button
              type="button"
              onClick={handleSuggestFromChats}
              disabled={suggesting || !isOnline}
              className="min-h-[44px] px-3.5 rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-sky-200 flex items-center gap-1.5 disabled:opacity-50"
              title="Analyze your recent chats to suggest a reusable skill (you review before saving)"
            >
              <Sparkles className="w-4 h-4" />
              <span>{suggesting ? 'Analyzing…' : 'Suggest from chats'}</span>
            </button>
            <button
              type="button"
              onClick={() => openNewEditor('write')}
              className="min-h-[44px] px-3.5 rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Write</span>
            </button>
            <button
              type="button"
              onClick={() => openNewEditor('paste')}
              className="min-h-[44px] px-3.5 rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5"
            >
              <ClipboardPaste className="w-4 h-4" />
              <span>Paste</span>
            </button>
            <button
              type="button"
              onClick={() => importFileRef.current?.click()}
              className="min-h-[44px] px-3.5 rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5"
              title="Import skills JSON"
            >
              <Upload className="w-4 h-4" />
              <span className="hidden sm:inline">Import</span>
            </button>
            <button
              type="button"
              onClick={handleExportAll}
              className="min-h-[44px] px-3.5 rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5"
              title="Export all skills as JSON"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Export</span>
            </button>
            <input
              ref={importFileRef}
              type="file"
              accept="application/json"
              onChange={handleImportJsonFile}
              className="hidden"
            />
          </div>
        </div>

        {/* Permission Guarantee Notice */}
        <div className="hud-glass rounded-xl px-4 py-3 text-xs text-slate-300 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 hud-accent-text shrink-0" />
          <span>
            Skills guide instructions and output format only. A skill can never grant extra permissions or bypass approval cards.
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

        {/* Editor Drawer / Panel */}
        {editorOpen && (
          <div className="hud-glass-elevated rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white">
                {form.id ? 'Edit skill' : 'Create skill'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close editor"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!form.id && (
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/45 border border-white/10">
                {(
                  [
                    { id: 'describe', label: 'Describe in words' },
                    { id: 'write', label: 'Write manually' },
                    { id: 'paste', label: 'Paste MD / JSON' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCreatorMode(m.id)}
                    className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold transition-all ${
                      creatorMode === m.id
                        ? 'hud-accent-btn'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            {creatorMode === 'describe' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-300">
                  Describe what you want SENTINEL to do and she will draft the skill for you. You can review and edit every field before saving.
                </p>
                <textarea
                  rows={3}
                  value={describePrompt}
                  onChange={(e) => setDescribePrompt(e.target.value)}
                  maxLength={1200}
                  placeholder="Example: A study coach skill that turns any topic into 5 quiz questions with hints and checks my answers."
                  className="w-full rounded-xl bg-black/50 border border-white/12 p-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
                <button
                  type="button"
                  disabled={generating || !describePrompt.trim()}
                  onClick={() => void handleGenerateFromDescription()}
                  className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{generating ? 'Drafting skill...' : 'Generate draft'}</span>
                </button>
              </div>
            )}

            {creatorMode === 'paste' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-300">
                  Paste Markdown instructions (with a # Title) or JSON skill definition(s).
                </p>
                <textarea
                  rows={6}
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  placeholder={'# My Custom Skill\n1. Always start with a crisp summary...\n\nOr paste JSON: {"name":"...", "instructions":"..."}'}
                  className="w-full rounded-xl bg-black/50 border border-white/12 p-3.5 font-mono text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
                <button
                  type="button"
                  disabled={!pasteInput.trim()}
                  onClick={handleParsePasted}
                  className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  <FileJson className="w-4 h-4" />
                  <span>Load into editor</span>
                </button>
              </div>
            )}

            {creatorMode === 'write' && (
              <form onSubmit={handleSaveForm} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">Skill name</label>
                    <input
                      type="text"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      maxLength={80}
                      placeholder="e.g. Study Quiz Coach"
                      className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-300">
                      Trigger phrases (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.triggerPhrasesRaw}
                      onChange={(e) => setForm({ ...form, triggerPhrasesRaw: e.target.value })}
                      placeholder="quiz me, flashcard, study test"
                      className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Short description</label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    maxLength={240}
                    placeholder="What this skill helps SENTINEL do"
                    className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Instructions (Markdown)</label>
                  <textarea
                    rows={6}
                    value={form.instructions}
                    onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                    maxLength={4000}
                    placeholder="Step-by-step guidance SENTINEL follows whenever this skill triggers..."
                    className="w-full rounded-xl bg-black/50 border border-white/12 p-3.5 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-slate-300 block">
                    Suggested tools (within SENTINEL&apos;s existing permissions)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_TOOL_NAMES.map((tool) => {
                      const selected = form.allowedTools.includes(tool);
                      return (
                        <button
                          key={tool}
                          type="button"
                          onClick={() => toggleAllowedTool(tool)}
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

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditorOpen(false)}
                    className="min-h-[44px] px-4 rounded-xl bg-white/8 hover:bg-white/12 text-sm text-slate-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    <span>Save skill</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Skills Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {skills.map((skill) => (
            <div
              key={skill.id}
              className={`hud-glass rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 transition-opacity ${
                skill.enabled ? '' : 'opacity-65'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-semibold text-white">{skill.name}</h3>
                      {skill.builtIn && (
                        <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/8 text-slate-300">
                          Built-in
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{skill.description}</p>
                  </div>

                  {/* Enable / Disable Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={skill.enabled}
                    aria-label={`Toggle ${skill.name}`}
                    onClick={() => onToggleSkill(skill.id)}
                    className="min-h-[44px] min-w-[52px] flex items-center justify-end shrink-0"
                  >
                    <span
                      className={`w-11 h-6 rounded-full transition-colors flex items-center px-0.5 ${
                        skill.enabled ? 'bg-[var(--hud-accent-strong)]' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full bg-white transition-transform ${
                          skill.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                </div>

                {skill.triggerPhrases.length > 0 && (
                  <div className="text-[11px] text-slate-400 font-mono">
                    Triggers: <span className="text-slate-300">{skill.triggerPhrases.slice(0, 6).join(', ')}</span>
                  </div>
                )}

                {skill.allowedTools.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Wrench className="w-3 h-3 text-slate-500" />
                    {skill.allowedTools.map((t) => (
                      <span
                        key={t}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/45 border border-white/10 text-slate-300"
                      >
                        {TOOL_META[t]?.label || t}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-1 pt-2 border-t border-white/8">
                <button
                  type="button"
                  onClick={() => openEditSkill(skill)}
                  className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/8 flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSkill(skill.id)}
                  className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-slate-400 hover:text-red-300 hover:bg-red-950/40 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
