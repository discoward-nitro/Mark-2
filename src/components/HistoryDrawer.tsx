import React, { useMemo, useState } from 'react';
import { MessageSquare, Plus, Search, Trash2, X } from 'lucide-react';
import type { Conversation } from '../../shared/phases';

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
}

function formatShortDate(ms: number): string {
  const date = new Date(ms);
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const HistoryList: React.FC<{
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
}> = ({ conversations, activeId, onSelect, onNewChat, onDelete }) => {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [conversations, search]);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="space-y-2.5 pb-3">
        <button
          type="button"
          onClick={onNewChat}
          className="w-full min-h-[44px] rounded-xl hud-accent-btn text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>New chat</span>
        </button>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search history"
            className="w-full min-h-[44px] rounded-xl bg-black/40 border border-white/10 pl-10 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto space-y-1 pr-1">
        {filtered.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            {conversations.length === 0 ? 'No saved chats yet.' : 'No matching conversations.'}
          </p>
        ) : (
          filtered.map((conv) => {
            const isActive = conv.id === activeId;
            return (
              <div
                key={conv.id}
                className={`group flex items-center gap-1 rounded-xl border transition-colors ${
                  isActive
                    ? 'bg-white/10 border-[var(--hud-border-strong)] text-white'
                    : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect(conv.id)}
                  className="flex-1 min-w-0 min-h-[48px] px-3 py-2 text-left flex items-center gap-2.5"
                >
                  <MessageSquare
                    className={`w-4 h-4 shrink-0 ${isActive ? 'hud-accent-text' : 'text-slate-500'}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{conv.title}</div>
                    <div className="text-xs text-slate-400 font-mono tabular-nums">
                      {conv.messages.length} msg · {formatShortDate(conv.updatedAt)}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(conv.id)}
                  aria-label={`Delete conversation ${conv.title}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-red-400 transition-colors shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  open,
  onClose,
  conversations,
  activeId,
  onSelect,
  onNewChat,
  onDelete,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 lg:hidden flex">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        aria-label="Conversation history"
        className="relative z-10 w-[84vw] max-w-xs h-full hud-glass-elevated rounded-r-3xl p-4 pt-safe pb-safe flex flex-col"
      >
        <div className="flex items-center justify-between pb-3 mb-2 border-b border-white/10">
          <h2 className="text-base font-semibold text-white">Chat history</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history drawer"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <HistoryList
          conversations={conversations}
          activeId={activeId}
          onSelect={(id) => {
            onSelect(id);
            onClose();
          }}
          onNewChat={() => {
            onNewChat();
            onClose();
          }}
          onDelete={onDelete}
        />
      </aside>
    </div>
  );
};
