import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Code2,
  Download,
  FileJson,
  FileText,
  FolderGit2,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { sanitizeSkill, type Skill } from '../../shared/skills';
import { ALL_TOOL_NAMES, TOOL_META, type ToolName } from '../../shared/tools';
import type { SkillImportCandidate } from '../../shared/workflows';
import { runInBrowserSandbox, type SandboxRunResult } from '../lib/codeSandbox';
import {
  candidateToInstalledSkill,
  exportSkillsAsZip,
  extractSkillsFromZipBytes,
  isRunnableJsScript,
} from '../lib/skillImporter';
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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

  // --- Part 2B: ZIP / GitHub Skill Importer & Review Screen ---
  const [importPanelOpen, setImportPanelOpen] = useState(false);
  const [githubUrlInput, setGithubUrlInput] = useState('');
  const [fetchingImport, setFetchingImport] = useState(false);
  const [reviewCandidates, setReviewCandidates] = useState<SkillImportCandidate[]>([]);
  const [reviewSourceUrl, setReviewSourceUrl] = useState<string | undefined>(undefined);
  const [reviewArchiveInfo, setReviewArchiveInfo] = useState<{
    fileCount: number;
    uncompressedBytes: number;
    sourceLabel: string;
  } | null>(null);
  const [expandedCandidateIds, setExpandedCandidateIds] = useState<Record<string, boolean>>({});
  const [sandboxResults, setSandboxResults] = useState<Record<string, SandboxRunResult>>({});
  const [runningSandboxKey, setRunningSandboxKey] = useState<string | null>(null);

  const zipOrJsonInputRef = useRef<HTMLInputElement | null>(null);

  const openNewEditor = (mode: CreatorMode) => {
    setForm(EMPTY_FORM);
    setCreatorMode(mode);
    setDescribePrompt('');
    setPasteInput('');
    setFeedback(null);
    setImportPanelOpen(false);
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
    setImportPanelOpen(false);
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
      setImportPanelOpen(false);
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
      .slice(0, 20);

    const existing = form.id ? skills.find((s) => s.id === form.id) : null;
    const now = Date.now();
    const nextSkill: Skill = {
      id: existing?.id ?? makeSafeId('skill'),
      name: name.slice(0, 80),
      description: (form.description.trim() || 'Custom SENTINEL skill.').slice(0, 260),
      instructions: instructions.slice(0, 6000),
      allowedTools: form.allowedTools,
      triggerPhrases,
      enabled: form.enabled,
      builtIn: existing?.builtIn ?? false,
      sourceLabel: existing?.sourceLabel,
      sourceUrl: existing?.sourceUrl,
      referenceFiles: existing?.referenceFiles,
      scripts: existing?.scripts,
      scanFlags: existing?.scanFlags,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    onSaveSkill(nextSkill);
    setEditorOpen(false);
    setFeedback({ tone: 'info', text: `Saved skill "${nextSkill.name}".` });
  };

  // --- Part 2B: Local .zip / .json Import ---
  const handleSelectZipOrJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    setFetchingImport(true);

    try {
      if (file.name.toLowerCase().endsWith('.json') || file.type === 'application/json') {
        const parsed = JSON.parse(await file.text());
        const arr = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.skills)
            ? parsed.skills
            : [parsed];
        const cleaned = arr
          .map((item: unknown) => sanitizeSkill(item, makeSafeId('skill')))
          .filter((s: Skill | null): s is Skill => Boolean(s));
        if (cleaned.length === 0) {
          setFeedback({ tone: 'error', text: 'No valid skills found in that JSON file.' });
          return;
        }
        onImportSkills(cleaned);
        setFeedback({ tone: 'info', text: `Imported ${cleaned.length} skill(s) from JSON.` });
        return;
      }

      // Unzip in browser with strict ZIP-bomb & traversal guards
      const bytes = new Uint8Array(await file.arrayBuffer());
      const extracted = extractSkillsFromZipBytes(bytes, {
        sourceLabel: `zip:${file.name}`,
      });
      if (!extracted.ok) {
        setFeedback({ tone: 'error', text: extracted.error });
        return;
      }

      setReviewCandidates(extracted.candidates);
      setReviewSourceUrl(undefined);
      setReviewArchiveInfo(extracted.archiveSummary);
      setImportPanelOpen(true);
      setEditorOpen(false);
      setFeedback({
        tone: 'info',
        text: `Found ${extracted.candidates.length} skill(s) in ${file.name}. Inspect contents & scan results below before installing.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not read that skill archive.',
      });
    } finally {
      setFetchingImport(false);
    }
  };

  // --- Part 2B: Public GitHub Repo URL Fetch (SSRF-Protected Server Route -> Browser Unzip) ---
  const fetchFromGitHubUrl = async (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed || fetchingImport) return;
    if (!isOnline) {
      setFeedback({
        tone: 'error',
        text: 'Fetching from GitHub requires an internet connection. You can still import a local .zip offline.',
      });
      return;
    }

    setFetchingImport(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/skills/fetch-github', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ url: trimmed }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `GitHub fetch failed (HTTP ${res.status}).`);
      }

      const repoLabel = decodeURIComponent(res.headers.get('x-repo-label') || 'github-repo');
      const canonicalUrl = decodeURIComponent(res.headers.get('x-canonical-url') || '');
      const subPathHeader = res.headers.get('x-sub-path');
      const subPath = subPathHeader ? decodeURIComponent(subPathHeader) : undefined;

      const bytes = new Uint8Array(await res.arrayBuffer());
      const extracted = extractSkillsFromZipBytes(bytes, {
        sourceLabel: `github:${repoLabel}`,
        subPath,
      });

      if (!extracted.ok) {
        throw new Error(extracted.error);
      }

      setReviewCandidates(extracted.candidates);
      setReviewSourceUrl(canonicalUrl || undefined);
      setReviewArchiveInfo(extracted.archiveSummary);
      setImportPanelOpen(true);
      setEditorOpen(false);
      setFeedback({
        tone: 'info',
        text: `Loaded ${extracted.candidates.length} skill(s) from ${repoLabel}. Review every skill before installing.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to fetch public GitHub repo.',
      });
    } finally {
      setFetchingImport(false);
    }
  };

  const handleFetchGitHubSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void fetchFromGitHubUrl(githubUrlInput);
  };

  const findExistingMatch = (candidateName: string): Skill | undefined => {
    const target = candidateName.trim().toLowerCase();
    return skills.find((s) => s.name.trim().toLowerCase() === target);
  };

  const handleApproveCandidate = (candidate: SkillImportCandidate) => {
    const existing = findExistingMatch(candidate.name);
    const built = candidateToInstalledSkill(candidate, {
      existingId: existing?.id,
      sourceUrl: reviewSourceUrl,
    });
    if (!built) {
      setFeedback({ tone: 'error', text: `Could not sanitize "${candidate.name}".` });
      return;
    }

    if (existing) {
      onSaveSkill({
        ...built,
        id: existing.id,
        builtIn: existing.builtIn,
        createdAt: existing.createdAt,
        updatedAt: Date.now(),
      });
    } else {
      onImportSkills([built]);
    }

    setReviewCandidates((prev) => prev.filter((c) => c.id !== candidate.id));
    setFeedback({
      tone: 'info',
      text: existing
        ? `Updated installed skill "${built.name}". Scripts remain DISABLED.`
        : `Installed skill "${built.name}". Scripts remain DISABLED.`,
    });
  };

  const handleInstallAllClean = () => {
    const clean = reviewCandidates.filter(
      (c) => !c.scanFlags.some((f) => f.severity === 'high')
    );
    if (clean.length === 0) {
      setFeedback({
        tone: 'error',
        text: 'All remaining skills have high-severity scan warnings and must be reviewed individually.',
      });
      return;
    }

    const toInstall: Skill[] = [];
    for (const cand of clean) {
      const existing = findExistingMatch(cand.name);
      const built = candidateToInstalledSkill(cand, {
        existingId: existing?.id,
        sourceUrl: reviewSourceUrl,
      });
      if (!built) continue;
      if (existing) {
        onSaveSkill({
          ...built,
          id: existing.id,
          builtIn: existing.builtIn,
          createdAt: existing.createdAt,
          updatedAt: Date.now(),
        });
      } else {
        toInstall.push(built);
      }
    }
    if (toInstall.length > 0) {
      onImportSkills(toInstall);
    }

    const cleanIds = new Set(clean.map((c) => c.id));
    setReviewCandidates((prev) => prev.filter((c) => !cleanIds.has(c.id)));
    setFeedback({
      tone: 'info',
      text: `Installed/updated ${clean.length} clean skill(s). Any bundled scripts remain DISABLED.`,
    });
  };

  const handleManualSandboxRun = async (sandboxKey: string, code: string) => {
    setRunningSandboxKey(sandboxKey);
    try {
      const res = await runInBrowserSandbox(code, 2500);
      setSandboxResults((prev) => ({ ...prev, [sandboxKey]: res }));
    } finally {
      setRunningSandboxKey(null);
    }
  };

  const handleExportAllJson = () => {
    const blob = new Blob([JSON.stringify(skills, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentinel-skills-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportZip = (subset: Skill[], filename: string) => {
    const blob = exportSkillsAsZip(subset);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ tone: 'info', text: `Exported ${subset.length} skill(s) as ${filename}.` });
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
              {enabledCount} of {skills.length} enabled · Pre-installed Security Analyst + ZIP/GitHub skill importer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setImportPanelOpen((prev) => !prev);
                setEditorOpen(false);
              }}
              className="min-h-[44px] px-4 hud-accent-btn text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap"
            >
              <FolderGit2 className="w-4 h-4" />
              <span>Import ZIP / GitHub</span>
            </button>
            <button
              type="button"
              onClick={() => openNewEditor('describe')}
              className="min-h-[44px] px-3.5 hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              <span>Describe</span>
            </button>
            <button
              type="button"
              onClick={handleSuggestFromChats}
              disabled={suggesting || !isOnline}
              className="min-h-[44px] px-3.5 hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-sky-200 flex items-center gap-1.5 disabled:opacity-50"
              title="Analyze your recent chats to suggest a reusable skill"
            >
              <Sparkles className="w-4 h-4" />
              <span>{suggesting ? 'Analyzing…' : 'Suggest'}</span>
            </button>
            <button
              type="button"
              onClick={() => openNewEditor('write')}
              className="min-h-[44px] px-3 hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Write</span>
            </button>
            <button
              type="button"
              onClick={() => openNewEditor('paste')}
              className="min-h-[44px] px-3 hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5"
            >
              <ClipboardPaste className="w-4 h-4" />
              <span>Paste</span>
            </button>
            <button
              type="button"
              onClick={() =>
                handleExportZip(
                  skills,
                  `sentinel-skills-${new Date().toISOString().slice(0, 10)}.zip`
                )
              }
              className="min-h-[44px] px-3 hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5"
              title="Export all skills as a SKILL.md ZIP pack"
            >
              <Archive className="w-4 h-4" />
              <span className="hidden sm:inline">Export .zip</span>
            </button>
            <button
              type="button"
              onClick={handleExportAllJson}
              className="min-h-[44px] px-3 hud-glass hover:border-[var(--hud-border-strong)] text-xs sm:text-sm font-medium text-slate-100 flex items-center gap-1.5"
              title="Export all skills as JSON"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">JSON</span>
            </button>
          </div>
        </div>

        {/* Untrusted-Text Permission Guarantee Banner */}
        <div className="holo-panel px-4 py-3 text-xs text-slate-300 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 hud-accent-text shrink-0 mt-0.5" />
          <span>
            Skills are <strong className="text-white">untrusted text instructions only</strong>. A
            skill can NEVER grant extra permissions, alter approval gates, read secrets, or
            auto-execute scripts.
          </span>
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 text-xs flex items-center justify-between gap-2 ${
              feedback.tone === 'error'
                ? 'bg-red-950/70 border border-red-500/35 text-red-200'
                : 'holo-panel-elevated text-slate-100'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-400 hover:text-white shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ===================== PART 2B: SKILLS > IMPORT (ZIP / GITHUB) ===================== */}
        {importPanelOpen && (
          <div className="holo-panel-elevated p-4 sm:p-5 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="holo-heading text-sm font-bold text-white uppercase flex items-center gap-2">
                  <FolderGit2 className="w-4 h-4 hud-accent-text" />
                  <span>Import Skills from .zip or Public GitHub Repo</span>
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Unzips inside your browser with ZIP-bomb guards (≤8 MB archive, ≤250 files, ≤20 MB
                  uncompressed). GitHub fetches are server-allowlisted strictly to{' '}
                  <span className="font-mono text-slate-300">github.com</span>,{' '}
                  <span className="font-mono text-slate-300">api.github.com</span>, and{' '}
                  <span className="font-mono text-slate-300">codeload.github.com</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportPanelOpen(false)}
                aria-label="Close skill importer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Local .zip / .json upload */}
              <div className="p-3.5 bg-black/45 border border-white/10 space-y-3">
                <div className="text-xs font-mono uppercase tracking-wider text-slate-300">
                  1. Upload .zip (or .json) from phone
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Detects <span className="font-mono">SKILL.md</span> (YAML frontmatter + Markdown),
                  sibling <span className="font-mono">references/</span>, and any scripts (marked
                  DISABLED). Works 100% offline.
                </p>
                <button
                  type="button"
                  disabled={fetchingImport}
                  onClick={() => zipOrJsonInputRef.current?.click()}
                  className="min-h-[42px] px-4 hud-accent-btn text-xs font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  <Upload className="w-4 h-4" />
                  <span>{fetchingImport ? 'Reading archive…' : 'Choose .zip or .json file'}</span>
                </button>
                <input
                  ref={zipOrJsonInputRef}
                  type="file"
                  accept=".zip,application/zip,application/x-zip-compressed,.json,application/json"
                  onChange={handleSelectZipOrJson}
                  className="hidden"
                />
              </div>

              {/* Public GitHub Repo URL */}
              <form
                onSubmit={handleFetchGitHubSubmit}
                className="p-3.5 bg-black/45 border border-white/10 space-y-3"
              >
                <div className="text-xs font-mono uppercase tracking-wider text-slate-300">
                  2. Public GitHub Repository URL
                </div>
                <input
                  type="text"
                  value={githubUrlInput}
                  onChange={(e) => setGithubUrlInput(e.target.value)}
                  placeholder="https://github.com/owner/repo (or owner/repo)"
                  className="w-full min-h-[42px] bg-black/55 border border-white/12 px-3 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
                <button
                  type="submit"
                  disabled={fetchingImport || !githubUrlInput.trim() || !isOnline}
                  className="min-h-[42px] px-4 hud-accent-btn text-xs font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  <FolderGit2 className="w-4 h-4" />
                  <span>{fetchingImport ? 'Fetching & scanning…' : 'Fetch & Inspect Repo'}</span>
                </button>
              </form>
            </div>

            {/* ===================== PER-SKILL REVIEW SCREEN ===================== */}
            {reviewCandidates.length > 0 && (
              <div className="space-y-4 pt-3 border-t border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-bold text-white uppercase font-display tracking-wider">
                      Skill Review Screen ({reviewCandidates.length} pending approval)
                    </h3>
                    {reviewArchiveInfo && (
                      <div className="text-[11px] font-mono text-slate-400">
                        Source: {reviewArchiveInfo.sourceLabel} · {reviewArchiveInfo.fileCount} files ·{' '}
                        {formatBytes(reviewArchiveInfo.uncompressedBytes)} uncompressed
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleInstallAllClean}
                      className="min-h-[36px] px-3 hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Install All Clean</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReviewCandidates([]);
                        setReviewArchiveInfo(null);
                      }}
                      className="min-h-[36px] px-3 border border-white/15 bg-white/5 text-xs text-slate-300"
                    >
                      Clear Queue
                    </button>
                  </div>
                </div>

                <div className="space-y-3.5">
                  {reviewCandidates.map((cand) => {
                    const highCount = cand.scanFlags.filter((f) => f.severity === 'high').length;
                    const warnCount = cand.scanFlags.filter((f) => f.severity === 'warn').length;
                    const existingMatch = findExistingMatch(cand.name);
                    const expanded = Boolean(expandedCandidateIds[cand.id]);

                    return (
                      <div
                        key={cand.id}
                        className="p-4 bg-black/50 border space-y-3"
                        style={{
                          borderColor:
                            highCount > 0
                              ? 'rgba(255, 23, 68, 0.55)'
                              : warnCount > 0
                                ? 'rgba(255, 179, 0, 0.45)'
                                : 'var(--hud-border-strong)',
                        }}
                      >
                        {/* Title + Scan Status Badge */}
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-semibold text-white">{cand.name}</h4>
                              <span className="text-[10px] font-mono px-2 py-0.5 bg-white/6 border border-white/10 text-slate-300">
                                {formatBytes(cand.sizeBytes)}
                              </span>
                              {existingMatch && (
                                <span className="text-[10px] font-mono px-2 py-0.5 bg-sky-500/15 border border-sky-400/35 text-sky-200">
                                  UPDATES EXISTING
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-300">{cand.description}</p>
                            <div className="text-[10px] font-mono text-slate-400">
                              Triggers: {cand.triggerPhrases.join(', ') || 'manual'} ·{' '}
                              {cand.referenceFiles.length} reference file(s) ·{' '}
                              {cand.scripts.length} script(s)
                            </div>
                          </div>

                          {highCount > 0 ? (
                            <span className="text-[10px] font-mono px-2 py-1 bg-rose-950/70 border border-rose-500/50 text-rose-200 flex items-center gap-1 shrink-0">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>{highCount} HIGH RISK FLAG{highCount > 1 ? 'S' : ''}</span>
                            </span>
                          ) : warnCount > 0 ? (
                            <span className="text-[10px] font-mono px-2 py-1 bg-amber-950/60 border border-amber-400/40 text-amber-200 flex items-center gap-1 shrink-0">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>{warnCount} NOTICE{warnCount > 1 ? 'S' : ''}</span>
                            </span>
                          ) : (
                            <span className="text-[10px] font-mono px-2 py-1 bg-emerald-950/60 border border-emerald-400/40 text-emerald-200 flex items-center gap-1 shrink-0">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>SCAN CLEAN</span>
                            </span>
                          )}
                        </div>

                        {/* Prompt-Injection / Risky-Instruction Scan Report */}
                        {cand.scanFlags.length > 0 && (
                          <div className="space-y-1.5">
                            {cand.scanFlags.map((flag, idx) => (
                              <div
                                key={`${cand.id}_flag_${idx}`}
                                className={`p-2.5 text-[11px] border ${
                                  flag.severity === 'high'
                                    ? 'bg-rose-950/45 border-rose-500/40 text-rose-200'
                                    : 'bg-amber-950/35 border-amber-500/35 text-amber-200'
                                }`}
                              >
                                <div className="font-mono font-semibold uppercase">
                                  [{flag.severity}] {flag.pattern}
                                </div>
                                <div className="text-slate-300 mt-0.5 font-mono break-all">
                                  {flag.excerpt}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Expandable Instructions & References */}
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCandidateIds((prev) => ({
                                ...prev,
                                [cand.id]: !prev[cand.id],
                              }))
                            }
                            className="text-xs font-mono hud-accent-text hover:underline flex items-center gap-1"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>
                              {expanded ? 'Hide contents preview' : 'Inspect full Markdown & reference files'}
                            </span>
                          </button>

                          {expanded && (
                            <div className="space-y-2.5">
                              <pre className="p-3 bg-black/65 border border-white/10 text-[11px] font-mono text-slate-200 whitespace-pre-wrap max-h-60 overflow-y-auto">
                                {cand.instructions}
                              </pre>

                              {cand.referenceFiles.length > 0 && (
                                <div className="space-y-1.5">
                                  <div className="text-[11px] font-mono text-slate-400">
                                    REFERENCE FILES ({cand.referenceFiles.length})
                                  </div>
                                  {cand.referenceFiles.map((ref) => (
                                    <details
                                      key={ref.path}
                                      className="p-2 bg-black/45 border border-white/10 text-[11px]"
                                    >
                                      <summary className="cursor-pointer font-mono text-slate-200">
                                        {ref.path} ({formatBytes(ref.sizeBytes)})
                                      </summary>
                                      <pre className="mt-1.5 text-[10px] font-mono text-slate-400 whitespace-pre-wrap max-h-36 overflow-y-auto">
                                        {ref.preview}
                                      </pre>
                                    </details>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Bundled Scripts — ALWAYS DISABLED */}
                        {cand.scripts.length > 0 && (
                          <div className="p-3 bg-black/55 border border-amber-400/35 space-y-2">
                            <div className="flex items-center gap-1.5 text-[11px] font-mono text-amber-200 uppercase">
                              <Lock className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Bundled Scripts ({cand.scripts.length}) — DISABLED (Never Auto-Run)
                              </span>
                            </div>
                            {cand.scripts.map((script) => {
                              const sbKey = `review:${cand.id}:${script.path}`;
                              const sbOut = sandboxResults[sbKey];
                              const runnableJs = isRunnableJsScript(script.path);
                              return (
                                <div
                                  key={script.path}
                                  className="p-2.5 bg-black/50 border border-white/10 space-y-2"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-mono text-slate-200">
                                      {script.path} · {formatBytes(script.sizeBytes)} ·{' '}
                                      <strong className="text-amber-300">DISABLED</strong>
                                    </span>
                                    {runnableJs ? (
                                      <button
                                        type="button"
                                        disabled={runningSandboxKey === sbKey}
                                        onClick={() =>
                                          void handleManualSandboxRun(sbKey, script.content)
                                        }
                                        className="min-h-[30px] px-2.5 border border-white/15 bg-white/6 hover:bg-white/12 text-[11px] text-slate-100 flex items-center gap-1"
                                      >
                                        <Play className="w-3 h-3" />
                                        <span>
                                          {runningSandboxKey === sbKey
                                            ? 'Running…'
                                            : 'Approve & Test in Isolated Sandbox'}
                                        </span>
                                      </button>
                                    ) : (
                                      <span className="text-[10px] font-mono text-slate-400">
                                        Non-JS script (view-only, cannot execute in browser)
                                      </span>
                                    )}
                                  </div>
                                  <details className="text-[10px] font-mono text-slate-400">
                                    <summary className="cursor-pointer hover:text-slate-200">
                                      View script source
                                    </summary>
                                    <pre className="mt-1.5 p-2 bg-black/60 text-slate-300 whitespace-pre-wrap max-h-40 overflow-y-auto">
                                      {script.content}
                                    </pre>
                                  </details>
                                  {sbOut && (
                                    <div
                                      className={`p-2 text-[10px] font-mono border ${
                                        sbOut.ok
                                          ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-200'
                                          : 'border-rose-500/35 bg-rose-950/30 text-rose-200'
                                      }`}
                                    >
                                      <div>
                                        Web Worker Sandbox ({sbOut.durationMs}ms, zero network/DOM):{' '}
                                        {sbOut.ok ? 'OK' : `Error: ${sbOut.error}`}
                                      </div>
                                      {sbOut.logs.length > 0 && (
                                        <pre className="mt-1 whitespace-pre-wrap text-slate-200">
                                          {sbOut.logs.join('\n')}
                                        </pre>
                                      )}
                                      {sbOut.returnValue !== undefined && (
                                        <div className="mt-1 text-slate-300">
                                          Return: {sbOut.returnValue}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Approve / Skip Actions */}
                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setReviewCandidates((prev) => prev.filter((c) => c.id !== cand.id))
                            }
                            className="min-h-[38px] px-3.5 border border-white/15 bg-white/5 text-xs text-slate-300 hover:text-white"
                          >
                            Skip
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApproveCandidate(cand)}
                            className="min-h-[38px] px-4 hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {existingMatch ? 'Approve & Update Skill' : 'Approve & Install Skill'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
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
                    maxLength={260}
                    placeholder="What this skill helps SENTINEL do"
                    className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Instructions (Markdown)</label>
                  <textarea
                    rows={8}
                    value={form.instructions}
                    onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                    maxLength={6000}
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

        {/* Installed Skills Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {skills.map((skill) => {
            const isSecAnalyst = skill.id === 'skill_security_analyst';
            const scriptList = skill.scripts ?? [];
            const refList = skill.referenceFiles ?? [];
            return (
              <div
                key={skill.id}
                className={`holo-panel p-4 sm:p-5 flex flex-col justify-between gap-4 transition-opacity ${
                  skill.enabled ? '' : 'opacity-65'
                }`}
                style={
                  isSecAnalyst
                    ? { borderColor: 'var(--hud-border-strong)' }
                    : undefined
                }
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-semibold text-white">{skill.name}</h3>
                        {isSecAnalyst && (
                          <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] hud-accent-text">
                            Defensive-First
                          </span>
                        )}
                        {skill.builtIn && !isSecAnalyst && (
                          <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 bg-white/8 text-slate-300">
                            Built-in
                          </span>
                        )}
                        {skill.sourceLabel && !skill.builtIn && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 bg-black/50 border border-white/10 text-slate-300 truncate max-w-[180px]">
                            {skill.sourceLabel}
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
                      Triggers:{' '}
                      <span className="text-slate-300">
                        {skill.triggerPhrases.slice(0, 6).join(', ')}
                      </span>
                    </div>
                  )}

                  {skill.allowedTools.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Wrench className="w-3 h-3 text-slate-500" />
                      {skill.allowedTools.map((t) => (
                        <span
                          key={t}
                          className="text-[10px] font-mono px-2 py-0.5 bg-black/45 border border-white/10 text-slate-300"
                        >
                          {TOOL_META[t]?.label || t}
                        </span>
                      ))}
                    </div>
                  )}

                  {refList.length > 0 && (
                    <div className="text-[10px] font-mono text-slate-400">
                      References attached: {refList.map((r) => r.path).slice(0, 3).join(', ')}
                      {refList.length > 3 ? ` +${refList.length - 3} more` : ''}
                    </div>
                  )}

                  {/* Installed Skill Scripts Drawer (ALWAYS DISABLED; manual sandbox test only) */}
                  {scriptList.length > 0 && (
                    <details className="p-2.5 bg-black/45 border border-amber-400/30 text-[11px]">
                      <summary className="cursor-pointer font-mono text-amber-200 flex items-center gap-1.5">
                        <Code2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {scriptList.length} Script{scriptList.length > 1 ? 's' : ''} (DISABLED — Manual Sandbox Only)
                        </span>
                      </summary>
                      <div className="mt-2 space-y-2">
                        {scriptList.map((script) => {
                          const sbKey = `installed:${skill.id}:${script.path}`;
                          const sbOut = sandboxResults[sbKey];
                          const runnableJs = isRunnableJsScript(script.path);
                          return (
                            <div
                              key={script.path}
                              className="p-2 bg-black/55 border border-white/10 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-[10px] text-slate-200">
                                  {script.path} ({formatBytes(script.sizeBytes)})
                                </span>
                                {runnableJs && (
                                  <button
                                    type="button"
                                    disabled={runningSandboxKey === sbKey}
                                    onClick={() =>
                                      void handleManualSandboxRun(sbKey, script.content)
                                    }
                                    className="px-2 py-1 border border-white/15 bg-white/5 hover:bg-white/12 text-[10px] text-white flex items-center gap-1"
                                  >
                                    <Play className="w-2.5 h-2.5" />
                                    <span>
                                      {runningSandboxKey === sbKey ? 'Running…' : 'Run in Sandbox'}
                                    </span>
                                  </button>
                                )}
                              </div>
                              {sbOut && (
                                <div
                                  className={`p-1.5 text-[10px] font-mono border ${
                                    sbOut.ok
                                      ? 'border-emerald-500/35 text-emerald-200'
                                      : 'border-rose-500/35 text-rose-200'
                                  }`}
                                >
                                  <div>
                                    {sbOut.ok
                                      ? `Sandbox OK (${sbOut.durationMs}ms)`
                                      : `Error: ${sbOut.error}`}
                                  </div>
                                  {sbOut.logs.length > 0 && (
                                    <pre className="whitespace-pre-wrap text-slate-200">
                                      {sbOut.logs.join('\n')}
                                    </pre>
                                  )}
                                  {sbOut.returnValue !== undefined && (
                                    <div>Return: {sbOut.returnValue}</div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1 pt-2 border-t border-white/8">
                  {skill.sourceUrl && (
                    <button
                      type="button"
                      disabled={fetchingImport || !isOnline}
                      onClick={() => {
                        setGithubUrlInput(skill.sourceUrl || '');
                        void fetchFromGitHubUrl(skill.sourceUrl || '');
                      }}
                      className="min-h-[38px] px-2.5 text-xs font-medium text-sky-300 hover:text-white hover:bg-white/8 flex items-center gap-1 disabled:opacity-40"
                      title="Re-fetch & review updates from GitHub"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Update</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleExportZip(
                        [skill],
                        `${skill.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'skill'}.zip`
                      )
                    }
                    className="min-h-[38px] px-2.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/8 flex items-center gap-1"
                    title="Export this skill as a .zip"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditSkill(skill)}
                    className="min-h-[38px] px-2.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/8 flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSkill(skill.id)}
                    className="min-h-[38px] px-2.5 text-xs font-medium text-slate-400 hover:text-red-300 hover:bg-red-950/40 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Uninstall</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
