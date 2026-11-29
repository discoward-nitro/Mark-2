import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { inspectMemorySafety } from '../../shared/memoryGuard';
import type { MemoryAutoSaveMode } from '../../shared/persona';
import type { MemoryCategory, MemoryItem } from '../../shared/phases';

interface MemoryViewProps {
  memories: MemoryItem[];
  storageLabel: string;
  memoryAutoSave: MemoryAutoSaveMode;
  onAddMemory: (content: string, category: MemoryCategory) => Promise<void> | void;
  onUpdateMemory: (id: string, content: string, category: MemoryCategory) => Promise<void> | void;
  onDeleteMemory: (id: string) => Promise<void> | void;
  onExportData: () => void;
  onImportData: (jsonText: string) => Promise<string>;
}

const CATEGORIES: Array<{ id: 'all' | MemoryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'preference', label: 'Preference' },
  { id: 'fact', label: 'Fact' },
  { id: 'project', label: 'Project' },
  { id: 'habit', label: 'Habit' },
  { id: 'other', label: 'Other' },
];

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'Preference',
  fact: 'Fact',
  project: 'Project',
  habit: 'Habit',
  other: 'Other',
};

const AUTO_SAVE_LABELS: Record<MemoryAutoSaveMode, string> = {
  ask: 'Ask first',
  auto: 'Auto save',
  off: 'Manual only',
};

export const MemoryView: React.FC<MemoryViewProps> = ({
  memories,
  storageLabel,
  memoryAutoSave,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onExportData,
  onImportData,
}) => {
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

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-4xl mx-auto space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-white">Memory vault</h1>
            <p className="text-sm text-slate-400">
              {memories.length} saved {memories.length === 1 ? 'item' : 'items'} · {storageLabel} ·{' '}
              {AUTO_SAVE_LABELS[memoryAutoSave]} · Secrets blocked automatically.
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

        {/* Add Memory Glass Panel */}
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
              placeholder="Add a fact or preference (e.g., I work night shifts on Thursdays)"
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
            <p className="text-xs text-slate-300">{statusMessage}</p>
          )}
        </form>

        {/* Search & Interactive Category Filters */}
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
    </div>
  );
};
