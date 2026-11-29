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
      <div className="space-y-3 pb-3">
        <button
          type="button"
          onClick={onNewChat}
          className="w-full min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>New chat</span>
        </button>

        <div className="relative">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search history"
            className="w-full min-h-[44px] rounded-xl bg-[#0A0A0E] border border-white/10 pl-10 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-500/60"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto space-y-1 pr-1">
        {filtered.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-500">
            {conversations.length === 0 ? 'No saved chats yet.' : 'No matching conversations.'}
          </p>
        ) : (
          filtered.map((conv) => {
            const isActive = conv.id === activeId;
            return (
              <div
                key={conv.id}
                className={`group flex items-center gap-1 rounded-xl transition-colors ${
                  isActive
                    ? 'bg-white/10 text-white'
                    : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect(conv.id)}
                  className="flex-1 min-w-0 min-h-[48px] px-3 py-2 text-left flex items-center gap-2.5"
                >
                  <MessageSquare
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-rose-400' : 'text-zinc-500'}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{conv.title}</div>
                    <div className="text-xs text-zinc-500 tabular-nums">
                      {conv.messages.length} msg · {formatShortDate(conv.updatedAt)}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(conv.id)}
                  aria-label={`Delete conversation ${conv.title}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center text-zinc-500 hover:text-rose-400 transition-colors shrink-0"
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
        className="fixed inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        aria-label="Conversation history"
        className="relative z-10 w-[84vw] max-w-xs h-full bg-[#121218] border-r border-white/10 rounded-r-3xl p-4 pt-safe pb-safe flex flex-col"
      >
        <div className="flex items-center justify-between pb-3 mb-2 border-b border-white/8">
          <h2 className="text-base font-semibold text-white">Chat history</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history drawer"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-zinc-400 hover:text-white"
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
