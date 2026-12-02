import React, { useMemo, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  GitFork,
  Layers,
  Pencil,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  retrieveKnowledgeSnippets,
  type EpisodicSummary,
  type KnowledgeDoc,
  type KnowledgeGraphEdge,
  type MemoryRetentionConfig,
} from '../../shared/memoryEngine';
import { inspectMemorySafety } from '../../shared/memoryGuard';
import type { MemoryAutoSaveMode } from '../../shared/persona';
import type { MemoryCategory, MemoryItem } from '../../shared/phases';
import type { NoteItem, ReminderItem } from '../../shared/tools';

type VaultSubTab = 'memories' | 'knowledge' | 'graph' | 'notes' | 'reminders' | 'privacy';

interface MemoryViewProps {
  memories: MemoryItem[];
  notes: NoteItem[];
  reminders: ReminderItem[];
  knowledgeDocs: KnowledgeDoc[];
  knowledgeGraph: KnowledgeGraphEdge[];
  episodicSummaries: EpisodicSummary[];
  memoryRetention: MemoryRetentionConfig;
  storageLabel: string;
  memoryAutoSave: MemoryAutoSaveMode;
  isOnline: boolean;
  onAddMemory: (content: string, category: MemoryCategory) => Promise<void> | void;
  onUpdateMemory: (id: string, content: string, category: MemoryCategory) => Promise<void> | void;
  onDeleteMemory: (id: string) => Promise<void> | void;
  onAddNote: (title: string, body: string) => void;
  onDeleteNote: (id: string) => void;
  onAddReminder: (text: string, dueLabel?: string) => void;
  onToggleReminder: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  onAddKnowledgeDoc: (title: string, source: string, content: string) => Promise<string>;
  onDeleteKnowledgeDoc: (id: string) => void;
  onRebuildKnowledgeGraph: () => number;
  onSummarizeActiveChat: () => Promise<string>;
  onDeleteEpisodicSummary: (id: string) => void;
  onConsolidateMemories: () => number;
  onPruneExpired: () => number;
  onUpdateMemoryRetention: (next: MemoryRetentionConfig) => void;
  onExportData: () => void;
  onImportData: (jsonText: string) => Promise<string>;
}

const CATEGORIES: Array<{ id: 'all' | MemoryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'preference', label: 'Preference' },
  { id: 'fact', label: 'Fact' },
  { id: 'project', label: 'Project' },
  { id: 'habit', label: 'Habit' },
  { id: 'goal', label: 'Goal' },
  { id: 'procedural', label: 'Procedural' },
  { id: 'relationship', label: 'Relationship' },
  { id: 'failure', label: 'Failure' },
  { id: 'other', label: 'Other' },
];

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'Preference',
  fact: 'Fact',
  project: 'Project',
  habit: 'Habit',
  goal: 'Goal',
  procedural: 'Procedural',
  relationship: 'Relationship',
  failure: 'Failure',
  other: 'Other',
};

const AUTO_SAVE_LABELS: Record<MemoryAutoSaveMode, string> = {
  ask: 'Ask first',
  auto: 'Auto save',
  off: 'Manual only',
};

export const MemoryView: React.FC<MemoryViewProps> = ({
  memories,
  notes,
  reminders,
  knowledgeDocs,
  knowledgeGraph,
  episodicSummaries,
  memoryRetention,
  storageLabel,
  memoryAutoSave,
  isOnline,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onAddNote,
  onDeleteNote,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
  onAddKnowledgeDoc,
  onDeleteKnowledgeDoc,
  onRebuildKnowledgeGraph,
  onSummarizeActiveChat,
  onDeleteEpisodicSummary,
  onConsolidateMemories,
  onPruneExpired,
  onUpdateMemoryRetention,
  onExportData,
  onImportData,
}) => {
  const [subTab, setSubTab] = useState<VaultSubTab>('memories');
  const [filter, setFilter] = useState<'all' | MemoryCategory>('all');
  const [search, setSearch] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [guardError, setGuardError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('preference');
  const [editError, setEditError] = useState<string | null>(null);

  // Notes form state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');

  // Wave B Knowledge Base (RAG) form & BM25 search state
  const [kbTitle, setKbTitle] = useState('');
  const [kbSource, setKbSource] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [kbSearch, setKbSearch] = useState('');
  const [kbBusy, setKbBusy] = useState(false);
  const [epBusy, setEpBusy] = useState(false);
  const kbFileInputRef = useRef<HTMLInputElement | null>(null);

  const kbSearchResults = useMemo(() => {
    if (!kbSearch.trim()) return [];
    return retrieveKnowledgeSnippets(kbSearch, knowledgeDocs, undefined, 5);
  }, [kbSearch, knowledgeDocs]);

  const handleAddKbDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardError(null);
    if (!kbTitle.trim() || !kbContent.trim()) return;
    const guard = inspectMemorySafety(kbContent);
    if (!guard.allowed) {
      setGuardError(guard.reason || 'Sensitive data cannot be stored in Knowledge Base.');
      return;
    }
    setKbBusy(true);
    try {
      const msg = await onAddKnowledgeDoc(
        kbTitle.trim(),
        kbSource.trim() || 'Manual entry',
        kbContent.trim()
      );
      setKbTitle('');
      setKbSource('');
      setKbContent('');
      setStatusMessage(msg);
    } finally {
      setKbBusy(false);
    }
  };

  const handleUploadKbFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = (await file.text()).slice(0, 24_000);
    setKbTitle(file.name.replace(/\.(txt|md|markdown)$/i, '').slice(0, 80));
    setKbSource(file.name);
    setKbContent(text);
  };

  const toggleExcludedCategory = (cat: MemoryCategory | 'episodic' | 'knowledge') => {
    const set = new Set(memoryRetention.excludedCategories);
    if (set.has(cat)) set.delete(cat);
    else set.add(cat);
    onUpdateMemoryRetention({
      ...memoryRetention,
      excludedCategories: Array.from(set),
    });
  };

  // Reminders form state
  const [reminderText, setReminderText] = useState('');
  const [reminderDue, setReminderDue] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...memories]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter((m) => {
        if (filter !== 'all' && m.category !== filter) return false;
        if (q && !m.content.toLowerCase().includes(q)) return false;
        return true;
      });
  }, [memories, filter, search]);

  const sortedNotes = useMemo(
    () => [...notes].sort((a, b) => b.updatedAt - a.updatedAt),
    [notes]
  );

  const sortedReminders = useMemo(
    () =>
      [...reminders].sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return b.createdAt - a.createdAt;
      }),
    [reminders]
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardError(null);
    setStatusMessage(null);

    const guard = inspectMemorySafety(newContent);
    if (!guard.allowed) {
      setGuardError(guard.reason || 'This memory cannot be saved.');
      return;
    }

    await onAddMemory(newContent.trim().slice(0, 500), newCategory);
    setNewContent('');
    setStatusMessage('Memory saved.');
  };

  const handleAddNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setGuardError(null);
    const body = noteBody.trim();
    const title = noteTitle.trim() || 'Quick note';
    if (!body) return;
    const guard = inspectMemorySafety(`${title} ${body}`);
    if (!guard.allowed) {
      setGuardError(guard.reason || 'Sensitive data cannot be saved in notes.');
      return;
    }
    onAddNote(title.slice(0, 120), body.slice(0, 2000));
    setNoteTitle('');
    setNoteBody('');
    setStatusMessage('Note saved.');
  };

  const handleAddReminderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setGuardError(null);
    const text = reminderText.trim();
    if (!text) return;
    const guard = inspectMemorySafety(text);
    if (!guard.allowed) {
      setGuardError(guard.reason || 'Sensitive data cannot be saved in reminders.');
      return;
    }
    onAddReminder(text.slice(0, 300), reminderDue.trim().slice(0, 80) || undefined);
    setReminderText('');
    setReminderDue('');
    setStatusMessage('Reminder added.');
  };

  const startEdit = (item: MemoryItem) => {
    setEditingId(item.id);
    setEditContent(item.content);
    setEditCategory(item.category);
    setEditError(null);
  };

  const saveEdit = async (id: string) => {
    const guard = inspectMemorySafety(editContent);
    if (!guard.allowed) {
      setEditError(guard.reason || 'This memory cannot be saved.');
      return;
    }
    await onUpdateMemory(id, editContent.trim().slice(0, 500), editCategory);
    setEditingId(null);
    setEditError(null);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const summary = await onImportData(text);
    setStatusMessage(summary);
  };

  const openRemindersCount = reminders.filter((r) => !r.completed).length;

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-4xl mx-auto space-y-5 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-white">Memory &amp; vault</h1>
            <p className="text-sm text-slate-400">
              {memories.length} memories · {notes.length} notes · {openRemindersCount} open reminders ·{' '}
              {storageLabel}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onExportData}
              className="min-h-[44px] px-4 py-2 rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-sm font-medium text-slate-100 flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2 rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-sm font-medium text-slate-100 flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>Import</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>
        </div>

        {/* Sub-tab Switcher (Wave B Extended) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 p-1 rounded-2xl hud-glass">
          {(
            [
              { id: 'memories', label: `Memories (${memories.length})`, icon: Brain },
              { id: 'knowledge', label: `RAG KB (${knowledgeDocs.length})`, icon: BookOpen },
              { id: 'graph', label: `Graph (${knowledgeGraph.length})`, icon: GitFork },
              { id: 'notes', label: `Notes (${notes.length})`, icon: FileText },
              { id: 'reminders', label: `Reminders (${openRemindersCount})`, icon: Bell },
              { id: 'privacy', label: 'Hygiene', icon: Shield },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSubTab(tab.id);
                  setGuardError(null);
                }}
                className={`min-h-[42px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                  active ? 'hud-accent-btn' : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {guardError && (
          <div
            role="alert"
            className="rounded-xl bg-red-950/70 border border-red-500/35 px-3.5 py-2.5 text-xs text-red-200 flex items-start gap-2"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <span>{guardError}</span>
          </div>
        )}

        {statusMessage && !guardError && (
          <div className="hud-glass rounded-xl px-4 py-2.5 text-xs text-slate-200 flex items-center justify-between gap-2">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-slate-400 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {subTab === 'memories' && (
          <div className="space-y-5">
            <p className="text-xs text-slate-400">
              Auto-save mode: <span className="text-slate-200 font-medium">{AUTO_SAVE_LABELS[memoryAutoSave]}</span> · Passwords, API keys, card numbers, and IDs are blocked automatically.
            </p>

            {/* Add Memory Form */}
            <form onSubmit={handleAdd} className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={newContent}
                  onChange={(e) => {
                    setNewContent(e.target.value);
                    if (guardError) setGuardError(null);
                  }}
                  maxLength={500}
                  placeholder="Add a fact or preference (e.g., I upload Shorts every Friday)"
                  className="flex-1 min-h-[46px] rounded-xl bg-black/45 border border-white/12 px-4 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                  aria-label="Memory category"
                  className="min-h-[46px] rounded-xl bg-black/45 border border-white/12 px-3.5 text-sm text-slate-100 focus:outline-none focus:border-[var(--hud-accent)]"
                >
                  <option value="preference">Preference</option>
                  <option value="fact">Fact</option>
                  <option value="project">Project</option>
                  <option value="habit">Habit</option>
                  <option value="other">Other</option>
                </select>
                <button
                  type="submit"
                  className="min-h-[46px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Save</span>
                </button>
              </div>
            </form>

            {/* Search & Filters */}
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search memories"
                  className="w-full min-h-[44px] rounded-xl hud-glass pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setFilter(cat.id)}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      filter === cat.id
                        ? 'hud-accent-btn'
                        : 'hud-glass text-slate-300 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Memory List */}
            <div className="hud-glass divide-y divide-white/8 rounded-2xl overflow-hidden">
              {filtered.length === 0 ? (
                <div className="p-8 text-center space-y-1">
                  <p className="text-sm font-medium text-slate-200">No memories found</p>
                  <p className="text-xs text-slate-400">
                    Tell SENTINEL about your preferences in chat or add one manually above.
                  </p>
                </div>
              ) : (
                filtered.map((item) => {
                  const isEditing = editingId === item.id;
                  return (
                    <div key={item.id} className="p-4 sm:px-5 space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-3">
                          <textarea
                            rows={2}
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            maxLength={500}
                            className="w-full rounded-xl bg-black/50 border border-white/15 p-3 text-sm text-white focus:outline-none focus:border-[var(--hud-accent)]"
                          />
                          {editError && <p className="text-xs text-red-300">{editError}</p>}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <select
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                              className="min-h-[40px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-slate-100"
                            >
                              <option value="preference">Preference</option>
                              <option value="fact">Fact</option>
                              <option value="project">Project</option>
                              <option value="habit">Habit</option>
                              <option value="other">Other</option>
                            </select>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="min-h-[40px] px-3.5 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Cancel</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void saveEdit(item.id)}
                                className="min-h-[40px] px-3.5 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Save</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <p className="text-sm text-slate-100 leading-relaxed break-words">
                              {item.content}
                            </p>
                            <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                              <span>{CATEGORY_LABELS[item.category]}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {item.source === 'auto'
                                  ? 'From chat'
                                  : item.source === 'import'
                                    ? 'Imported'
                                    : 'Manual'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {new Date(item.updatedAt).toLocaleDateString([], {
                                  month: 'short',
                                  day: 'numeric',
                                })}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center shrink-0">
                            <button
                              type="button"
                              onClick={() => startEdit(item)}
                              aria-label="Edit memory"
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-white transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteMemory(item.id)}
                              aria-label="Delete memory"
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-red-400 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {subTab === 'notes' && (
          <div className="space-y-5">
            <form onSubmit={handleAddNoteSubmit} className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                maxLength={120}
                placeholder="Note title"
                className="w-full min-h-[44px] rounded-xl bg-black/45 border border-white/12 px-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
              />
              <textarea
                rows={3}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                maxLength={2000}
                placeholder="Write a note (SENTINEL can also save and list notes during chat)"
                className="w-full rounded-xl bg-black/45 border border-white/12 p-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!noteBody.trim()}
                  className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add note</span>
                </button>
              </div>
            </form>

            <div className="hud-glass divide-y divide-white/8 rounded-2xl overflow-hidden">
              {sortedNotes.length === 0 ? (
                <div className="p-8 text-center space-y-1">
                  <p className="text-sm font-medium text-slate-200">No notes yet</p>
                  <p className="text-xs text-slate-400">
                    Add a note above or ask SENTINEL in chat to save one for you.
                  </p>
                </div>
              ) : (
                sortedNotes.map((note) => (
                  <div key={note.id} className="p-4 sm:px-5 flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-semibold text-white break-words">{note.title}</h3>
                      <p className="text-sm text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
                        {note.body}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {new Date(note.updatedAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(note.id)}
                      aria-label="Delete note"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === 'reminders' && (
          <div className="space-y-5">
            <form onSubmit={handleAddReminderSubmit} className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={reminderText}
                  onChange={(e) => setReminderText(e.target.value)}
                  maxLength={300}
                  placeholder="What do you want to be reminded about?"
                  className="flex-1 min-h-[46px] rounded-xl bg-black/45 border border-white/12 px-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
                <input
                  type="text"
                  value={reminderDue}
                  onChange={(e) => setReminderDue(e.target.value)}
                  maxLength={80}
                  placeholder="When? (e.g. Tonight 8pm)"
                  className="sm:w-48 min-h-[46px] rounded-xl bg-black/45 border border-white/12 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
                <button
                  type="submit"
                  disabled={!reminderText.trim()}
                  className="min-h-[46px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add</span>
                </button>
              </div>
            </form>

            <div className="hud-glass divide-y divide-white/8 rounded-2xl overflow-hidden">
              {sortedReminders.length === 0 ? (
                <div className="p-8 text-center space-y-1">
                  <p className="text-sm font-medium text-slate-200">No reminders yet</p>
                  <p className="text-xs text-slate-400">
                    Add a reminder above or tell SENTINEL &ldquo;Remind me to...&rdquo; in chat.
                  </p>
                </div>
              ) : (
                sortedReminders.map((rem) => (
                  <div key={rem.id} className="p-4 sm:px-5 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onToggleReminder(rem.id)}
                      className="flex items-start gap-3 min-w-0 flex-1 text-left"
                    >
                      {rem.completed ? (
                        <CheckCircle2 className="w-5 h-5 hud-accent-text shrink-0 mt-0.5" />
                      ) : (
                        <Circle className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <p
                          className={`text-sm break-words ${
                            rem.completed ? 'line-through text-slate-500' : 'text-slate-100'
                          }`}
                        >
                          {rem.text}
                        </p>
                        {rem.dueLabel && (
                          <p className="text-xs font-mono hud-accent-text">{rem.dueLabel}</p>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteReminder(rem.id)}
                      aria-label="Delete reminder"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-red-400 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ================= WAVE B: KNOWLEDGE BASE (RAG + BM25 + EMBEDDINGS) ================= */}
        {subTab === 'knowledge' && (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleAddKbDoc(e)} className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Add Document to Knowledge Base (RAG)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Documents are chunked for offline BM25 search + optional free Gemini embeddings
                    and cited automatically when you ask questions in chat.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => kbFileInputRef.current?.click()}
                  className="min-h-[38px] px-3 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Load .txt / .md</span>
                </button>
                <input
                  ref={kbFileInputRef}
                  type="file"
                  accept=".txt,.md,.markdown,text/plain,text/markdown"
                  onChange={(e) => void handleUploadKbFile(e)}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  placeholder="Document title (e.g., Workout Plan 2026)"
                  maxLength={100}
                  className="min-h-[44px] rounded-xl bg-black/45 border border-white/12 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
                <input
                  type="text"
                  value={kbSource}
                  onChange={(e) => setKbSource(e.target.value)}
                  placeholder="Source label (e.g., Personal notes, URL, book)"
                  maxLength={120}
                  className="min-h-[44px] rounded-xl bg-black/45 border border-white/12 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
              </div>

              <textarea
                rows={4}
                value={kbContent}
                onChange={(e) => setKbContent(e.target.value)}
                placeholder="Paste reference notes, guides, specs, or articles here (no passwords or secrets)..."
                maxLength={24000}
                className="w-full rounded-xl bg-black/45 border border-white/12 p-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
              />

              <button
                type="submit"
                disabled={kbBusy || !kbTitle.trim() || !kbContent.trim()}
                className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
                <span>{kbBusy ? 'Chunking & Indexing...' : 'Add to Knowledge Base'}</span>
              </button>
            </form>

            {/* Offline BM25 Live Search Tester */}
            <div className="hud-glass rounded-2xl p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={kbSearch}
                  onChange={(e) => setKbSearch(e.target.value)}
                  placeholder="Test BM25 retrieval across your Knowledge Base (works 100% offline)..."
                  className="w-full min-h-[44px] rounded-xl bg-black/45 border border-white/12 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
              </div>
              {kbSearch.trim() && (
                <div className="space-y-2">
                  {kbSearchResults.length === 0 ? (
                    <p className="text-xs text-slate-400 px-1">No matching snippets found.</p>
                  ) : (
                    kbSearchResults.map((hit, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl bg-black/45 border border-sky-400/25 p-3 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sky-200">{hit.title}</span>
                          <span className="font-mono text-[11px] text-slate-400">
                            score {hit.score.toFixed(2)}
                          </span>
                        </div>
                        <p className="text-slate-300 leading-relaxed">{hit.snippet.slice(0, 260)}</p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Saved Documents */}
            <div className="space-y-2.5">
              {knowledgeDocs.length === 0 ? (
                <div className="hud-glass rounded-2xl p-8 text-center text-sm text-slate-400">
                  No Knowledge Base documents yet. Add text or upload a .txt/.md file above.
                </div>
              ) : (
                knowledgeDocs.map((doc) => {
                  const embeddedCount = doc.chunks.filter((c) => Array.isArray(c.embedding)).length;
                  return (
                    <div
                      key={doc.id}
                      className="hud-glass rounded-2xl p-4 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-white">{doc.title}</span>
                          <span className="text-[11px] font-mono text-sky-300 bg-sky-500/10 border border-sky-400/25 px-2 py-0.5 rounded-lg">
                            {doc.chunks.length} chunk{doc.chunks.length === 1 ? '' : 's'}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            {embeddedCount > 0 ? `Embeddings + BM25` : 'BM25 offline index'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">Source: {doc.source}</p>
                        <p className="text-xs text-slate-300 line-clamp-2">{doc.content}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteKnowledgeDoc(doc.id)}
                        aria-label="Delete knowledge document"
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ================= WAVE B: LIGHT KNOWLEDGE GRAPH & EPISODIC SUMMARIES ================= */}
        {subTab === 'graph' && (
          <div className="space-y-4">
            <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <GitFork className="w-4 h-4 hud-accent-text" />
                    <span>Light Knowledge Graph ({knowledgeGraph.length} relations)</span>
                  </h2>
                  <p className="text-xs text-slate-400">
                    Extracts Subject &rarr; Relation &rarr; Object triples from your memories and KB documents locally.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const count = onRebuildKnowledgeGraph();
                    setStatusMessage(`Knowledge Graph rebuilt with ${count} relation edge(s).`);
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl hud-accent-btn text-xs font-semibold"
                >
                  Rebuild Graph
                </button>
              </div>

              {knowledgeGraph.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No relations extracted yet. Add facts/KB docs and tap &ldquo;Rebuild Graph&rdquo;.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                  {knowledgeGraph.map((edge) => (
                    <div
                      key={edge.id}
                      className="rounded-xl bg-black/45 border border-white/10 p-2.5 text-xs flex items-center gap-1.5 flex-wrap"
                    >
                      <span className="font-semibold text-white">{edge.subject}</span>
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-200">
                        {edge.relation}
                      </span>
                      <span className="text-slate-200">{edge.object}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Episodic Chat Summaries */}
            <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Layers className="w-4 h-4 hud-accent-text" />
                    <span>Episodic Chat Summaries ({episodicSummaries.length})</span>
                  </h2>
                  <p className="text-xs text-slate-400">
                    Distills long conversations into durable episodic memories without storing raw secrets.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={epBusy || !isOnline}
                  onClick={async () => {
                    setEpBusy(true);
                    try {
                      const msg = await onSummarizeActiveChat();
                      setStatusMessage(msg);
                    } finally {
                      setEpBusy(false);
                    }
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5 hud-accent-text" />
                  <span>{epBusy ? 'Summarizing...' : 'Summarize Active Chat'}</span>
                </button>
              </div>

              {episodicSummaries.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No episodic summaries saved yet. Click &ldquo;Summarize Active Chat&rdquo; after a conversation.
                </p>
              ) : (
                <div className="space-y-2">
                  {episodicSummaries.map((ep) => (
                    <div
                      key={ep.id}
                      className="rounded-xl bg-black/45 border border-white/10 p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-semibold text-white">{ep.title}</div>
                        <p className="text-xs text-slate-300 leading-relaxed">{ep.summary}</p>
                        {ep.keyTopics.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {ep.keyTopics.map((t) => (
                              <span
                                key={t}
                                className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/8 text-sky-200"
                              >
                                #{t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteEpisodicSummary(ep.id)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-400 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= WAVE B: CONSOLIDATION, EXPIRY & PRIVACY EXCLUSIONS ================= */}
        {subTab === 'privacy' && (
          <div className="space-y-4">
            <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white">
                Memory Consolidation &amp; Expiry Hygiene
              </h2>
              <p className="text-xs text-slate-400">
                Deduplicate overlapping auto-saved facts and prune expired short-term items. Manual
                memories you added yourself are NEVER auto-deleted by expiry.
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const merged = onConsolidateMemories();
                    setStatusMessage(
                      merged > 0
                        ? `Consolidated vault: removed ${merged} duplicate or overlapping item(s).`
                        : 'Memory vault is already clean with zero duplicates.'
                    );
                  }}
                  className="min-h-[42px] px-4 rounded-xl hud-accent-btn text-xs font-semibold"
                >
                  Consolidate &amp; Deduplicate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pruned = onPruneExpired();
                    setStatusMessage(
                      pruned > 0
                        ? `Pruned ${pruned} expired auto-saved/episodic item(s).`
                        : 'No expired items found under your current retention window.'
                    );
                  }}
                  className="min-h-[42px] px-4 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200"
                >
                  Run Expiry Prune Now
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <label className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-center justify-between gap-2 text-xs text-slate-300">
                  <span>Auto-memory expiry (days, 0 = never):</span>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={memoryRetention.shortTermExpiryDays}
                    onChange={(e) =>
                      onUpdateMemoryRetention({
                        ...memoryRetention,
                        shortTermExpiryDays: Math.max(0, Math.min(365, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-20 rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-right font-mono text-white"
                  />
                </label>

                <label className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-center justify-between gap-2 text-xs text-slate-300">
                  <span>Use free Gemini embeddings when online:</span>
                  <input
                    type="checkbox"
                    checked={memoryRetention.useEmbeddingsWhenAvailable}
                    onChange={(e) =>
                      onUpdateMemoryRetention({
                        ...memoryRetention,
                        useEmbeddingsWhenAvailable: e.target.checked,
                      })
                    }
                    className="w-4 h-4 accent-sky-400"
                  />
                </label>
              </div>
            </div>

            <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white">
                Privacy Exclusions (Never Send to AI Models)
              </h2>
              <p className="text-xs text-slate-400">
                Checked categories stay 100% local on your device and are completely excluded from
                every AI chat prompt.
              </p>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'preference', label: 'Preferences' },
                    { id: 'fact', label: 'Facts' },
                    { id: 'project', label: 'Projects' },
                    { id: 'habit', label: 'Habits' },
                    { id: 'other', label: 'Other' },
                    { id: 'knowledge', label: 'Knowledge Base (RAG)' },
                  ] as const
                ).map((cat) => {
                  const excluded = memoryRetention.excludedCategories.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleExcludedCategory(cat.id)}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-medium border transition-colors ${
                        excluded
                          ? 'bg-red-500/20 border-red-400/45 text-red-100'
                          : 'bg-white/5 border-white/12 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {excluded ? `Excluded: ${cat.label}` : `Allow: ${cat.label}`}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
