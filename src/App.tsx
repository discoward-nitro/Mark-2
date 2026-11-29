import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Settings,
  UserRound,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { DEFAULT_PERSONA_CONFIG, type PersonaConfig } from '../shared/persona';
import type {
  AvailableModelOption,
  ChatMessage,
  Conversation,
  MemoryCategory,
  MemoryItem,
} from '../shared/phases';
import { ChatView } from './components/ChatView';
import { HistoryDrawer, HistoryList } from './components/HistoryDrawer';
import { MemoryView } from './components/MemoryView';
import { PasscodeGate } from './components/PasscodeGate';
import { PersonaView } from './components/PersonaView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SentinelAvatar } from './components/SentinelAvatar';
import { SettingsView } from './components/SettingsView';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useSpeech } from './hooks/useSpeech';
import { auth, googleProvider, isFirebaseConfigured } from './lib/firebase';
import {
  addFirestoreMessage,
  buildExportBundle,
  createFirestoreMemory,
  deleteFirestoreConversation,
  deleteFirestoreMemory,
  ensureFirestoreWorkspace,
  fetchFirestoreConversations,
  fetchFirestoreMemories,
  fetchFirestorePersona,
  loadLocalConversations,
  loadLocalMemories,
  loadLocalPersona,
  makeSafeId,
  saveFirestorePersona,
  saveLocalConversations,
  saveLocalMemories,
  saveLocalPersona,
  selectRelevantMemories,
  updateFirestoreMemory,
  upsertFirestoreConversation,
  validateImportBundle,
} from './lib/storage';

type TabId = 'chat' | 'memory' | 'persona' | 'settings';

const FALLBACK_MODEL_OPTIONS: AvailableModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash',
    provider: 'gemini',
    tier: 'free',
    available: true,
    description: 'Fast everyday free-tier model (recommended primary).',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    provider: 'gemini',
    tier: 'free',
    available: true,
    description: 'Lightweight Gemini free-tier fallback.',
  },
];

export default function App() {
  // --- Server Passcode Auth (Token kept strictly in React memory, never localStorage) ---
  const [authReady, setAuthReady] = useState(false);
  const [ownerConfigured, setOwnerConfigured] = useState(false);
  const [configSource, setConfigSource] = useState<'env' | 'first_run' | 'unconfigured'>('unconfigured');
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  // --- Firebase Optional Cloud Sync State ---
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseSyncStatus, setFirebaseSyncStatus] = useState('Local storage');

  // --- Core App Data ---
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [persona, setPersona] = useState<PersonaConfig>(() => loadLocalPersona());
  const [memories, setMemories] = useState<MemoryItem[]>(() => loadLocalMemories());
  const [conversations, setConversations] = useState<Conversation[]>(() => loadLocalConversations());
  const [activeConversationId, setActiveConversationId] = useState<string | null>(() => {
    const loaded = loadLocalConversations();
    return loaded.length > 0 ? loaded.sort((a, b) => b.updatedAt - a.updatedAt)[0].id : null;
  });
  const [models, setModels] = useState<AvailableModelOption[]>(FALLBACK_MODEL_OPTIONS);

  // --- Chat Streaming & Composer State ---
  const [draftText, setDraftText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn'; text: string } | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const isOnline = useOnlineStatus();

  const speech = useSpeech((transcript) => {
    setDraftText(transcript);
  });

  // Check server auth configuration status on boot
  const checkAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as {
          configured: boolean;
          configSource: 'env' | 'first_run' | 'unconfigured';
        };
        setOwnerConfigured(Boolean(data.configured));
        setConfigSource(data.configSource ?? 'unconfigured');
      }
    } catch {
      // Offline boot: allow viewing PasscodeGate or cached state
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  // Fetch available server models once unlocked
  useEffect(() => {
    if (!sessionToken) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/models', {
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
        if (res.status === 401) {
          setSessionToken(null);
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { models?: AvailableModelOption[] };
          if (!cancelled && Array.isArray(data.models) && data.models.length > 0) {
            setModels(data.models);
          }
        }
      } catch {
        // Keep fallback options when offline
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionToken]);

  // Persist to LocalStorage automatically so offline mode always stays fresh
  useEffect(() => {
    saveLocalMemories(memories);
  }, [memories]);

  useEffect(() => {
    saveLocalConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    saveLocalPersona(persona);
  }, [persona]);

  // Listen to Firebase Auth state and sync Firestore when signed in
  useEffect(() => {
    if (!auth) return;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setFirebaseSyncStatus('Local storage');
        return;
      }
      setFirebaseSyncStatus('Syncing...');
      try {
        await ensureFirestoreWorkspace(user.uid);
        const [cloudMemories, cloudPersona, cloudConvs] = await Promise.all([
          fetchFirestoreMemories(user.uid),
          fetchFirestorePersona(user.uid),
          fetchFirestoreConversations(user.uid),
        ]);

        // Merge local memories into cloud if cloud is empty
        if (cloudMemories.length > 0) {
          setMemories(cloudMemories);
        } else {
          const localMems = loadLocalMemories();
          for (const item of localMems) {
            await createFirestoreMemory(user.uid, item);
          }
        }

        if (cloudPersona) {
          setPersona(cloudPersona);
        } else {
          await saveFirestorePersona(user.uid, loadLocalPersona());
        }

        if (cloudConvs.length > 0) {
          setConversations(cloudConvs);
          setActiveConversationId((prev) =>
            prev && cloudConvs.some((c) => c.id === prev) ? prev : cloudConvs[0].id
          );
        }

        setFirebaseSyncStatus('Synced');
      } catch (err) {
        setFirebaseSyncStatus('Sync error (using local copy)');
        console.error(err);
      }
    });
    return () => unsubscribe();
  }, []);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  // --- Auth Actions ---
  const handleAuthenticated = (token: string) => {
    setSessionToken(token);
    setOwnerConfigured(true);
  };

  const handleLockApp = async () => {
    streamAbortRef.current?.abort();
    speech.stopSpeaking();
    const token = sessionToken;
    setSessionToken(null);
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Ignore network errors on logout
      }
    }
    void checkAuthStatus();
  };

  const handleRevokeAllSessions = async () => {
    streamAbortRef.current?.abort();
    speech.stopSpeaking();
    const token = sessionToken;
    setSessionToken(null);
    if (token) {
      try {
        await fetch('/api/auth/logout-all', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Ignore network errors
      }
    }
    void checkAuthStatus();
  };

  // --- Firebase Cloud Sync Actions ---
  const handleGoogleSignIn = async () => {
    if (!auth) return;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setNotice({
        tone: 'warn',
        text: err instanceof Error ? err.message : 'Google sign-in was cancelled.',
      });
    }
  };

  const handleGoogleSignOut = async () => {
    if (!auth) return;
    await signOut(auth);
  };

  // --- Persona Actions ---
  const handleSavePersona = async (next: PersonaConfig) => {
    setPersona(next);
    if (firebaseUser) {
      try {
        await saveFirestorePersona(firebaseUser.uid, next);
      } catch (err) {
        console.error(err);
      }
    }
  };

  // --- Memory Actions ---
  const handleAddMemory = async (
    content: string,
    category: MemoryCategory,
    source: 'manual' | 'auto' | 'import' = 'manual'
  ) => {
    const now = Date.now();
    const item: MemoryItem = {
      id: makeSafeId('mem'),
      content: content.trim().slice(0, 500),
      category,
      source,
      createdAt: now,
      updatedAt: now,
    };
    setMemories((prev) => [item, ...prev]);
    if (firebaseUser) {
      try {
        await createFirestoreMemory(firebaseUser.uid, item);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleUpdateMemory = async (id: string, content: string, category: MemoryCategory) => {
    const updatedAt = Date.now();
    setMemories((prev) =>
      prev.map((m) => (m.id === id ? { ...m, content, category, updatedAt } : m))
    );
    if (firebaseUser) {
      try {
        await updateFirestoreMemory(firebaseUser.uid, id, { content, category });
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleDeleteMemory = async (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    if (firebaseUser) {
      try {
        await deleteFirestoreMemory(firebaseUser.uid, id);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleClearMemory = async () => {
    const existingIds = memories.map((m) => m.id);
    setMemories([]);
    if (firebaseUser) {
      for (const id of existingIds) {
        try {
          await deleteFirestoreMemory(firebaseUser.uid, id);
        } catch (err) {
          console.error(err);
        }
      }
    }
  };

  // --- Conversation Actions ---
  const handleNewChat = () => {
    streamAbortRef.current?.abort();
    setIsStreaming(false);
    setActiveConversationId(null);
    setActiveTab('chat');
  };

  const handleDeleteConversation = async (id: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(null);
    }
    if (firebaseUser) {
      try {
        await deleteFirestoreConversation(firebaseUser.uid, id);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleClearChats = async () => {
    const existingIds = conversations.map((c) => c.id);
    setConversations([]);
    setActiveConversationId(null);
    if (firebaseUser) {
      for (const id of existingIds) {
        try {
          await deleteFirestoreConversation(firebaseUser.uid, id);
        } catch (err) {
          console.error(err);
        }
      }
    }
  };

  // --- Export / Import ---
  const handleExportData = () => {
    const bundle = buildExportBundle(persona, memories, conversations);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `sentinel-backup-${dateStamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportData = async (jsonText: string): Promise<string> => {
    const result = validateImportBundle(jsonText);
    if (!result.ok) {
      return result.error || 'Import failed.';
    }

    if (result.memories.length > 0) {
      setMemories((prev) => [...result.memories, ...prev]);
      if (firebaseUser) {
        for (const item of result.memories) {
          try {
            await createFirestoreMemory(firebaseUser.uid, item);
          } catch (err) {
            console.error(err);
          }
        }
      }
    }

    if (result.conversations.length > 0) {
      setConversations((prev) => [...result.conversations, ...prev]);
    }

    if (result.persona) {
      await handleSavePersona(result.persona);
    }

    const skippedText =
      result.blockedMemoriesCount > 0
        ? ` (${result.blockedMemoriesCount} sensitive item${result.blockedMemoriesCount === 1 ? '' : 's'} blocked for safety)`
        : '';
    return `Imported ${result.memories.length} memories and ${result.conversations.length} chats${skippedText}.`;
  };

  // --- Streaming Chat + Auto Memory Extraction ---
  const handleSendMessage = async (text: string) => {
    if (!sessionToken || isStreaming) return;
    setNotice(null);
    speech.stopListening();

    const now = Date.now();
    const userMsg: ChatMessage = {
      id: makeSafeId('msg'),
      role: 'user',
      content: text,
      createdAt: now,
    };
    const assistantMsgId = makeSafeId('msg');
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: now + 1,
    };

    let convId = activeConversationId;
    let historyForModel: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    let convTitle = text.slice(0, 64);

    if (convId && activeConversation) {
      historyForModel = activeConversation.messages.map((m) => ({
        role: m.role,
        content: m.content,
      }));
      convTitle = activeConversation.title;
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messages: [...c.messages, userMsg, assistantPlaceholder],
                updatedAt: now,
              }
            : c
        )
      );
    } else {
      convId = makeSafeId('conv');
      const newConv: Conversation = {
        id: convId,
        title: convTitle,
        messages: [userMsg, assistantPlaceholder],
        createdAt: now,
        updatedAt: now,
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(convId);
    }

    const currentConvId = convId;

    // Persist conversation & user message to Firestore if synced
    if (firebaseUser) {
      void (async () => {
        try {
          await upsertFirestoreConversation(firebaseUser.uid, {
            id: currentConvId,
            title: convTitle,
            messages: [],
            createdAt: now,
            updatedAt: now,
          });
          await addFirestoreMessage(firebaseUser.uid, currentConvId, userMsg);
        } catch (err) {
          console.error(err);
        }
      })();
    }

    // Select relevant memories to inject into prompt
    const relevant = selectRelevantMemories(text, memories, 12).map((m) => ({
      content: m.content,
      category: m.category,
    }));

    // Run automatic memory extraction in parallel (if enabled)
    if (persona.autoMemory) {
      void (async () => {
        try {
          const extRes = await fetch('/api/memories/extract', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({
              message: text,
              existingMemories: memories.map((m) => m.content),
            }),
          });
          if (!extRes.ok) return;
          const extData = (await extRes.json()) as {
            memories?: Array<{ content: string; category: MemoryCategory }>;
            blocked?: boolean;
            reason?: string;
          };
          if (extData.blocked && extData.reason) {
            setNotice({ tone: 'warn', text: extData.reason });
          } else if (Array.isArray(extData.memories) && extData.memories.length > 0) {
            for (const cand of extData.memories) {
              await handleAddMemory(cand.content, cand.category, 'auto');
            }
            setNotice({
              tone: 'info',
              text: `Saved ${extData.memories.length} new ${
                extData.memories.length === 1 ? 'memory' : 'memories'
              } to your vault.`,
            });
          }
        } catch {
          // Non-critical background extraction
        }
      })();
    }

    // Stream reply via SSE
    const controller = new AbortController();
    streamAbortRef.current = controller;
    setIsStreaming(true);

    let fullReply = '';
    let resolvedModelLabel = '';

    try {
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          model: persona.preferredModel,
          history: historyForModel,
          persona: {
            enabled: persona.enabled,
            name: persona.name,
            systemPrompt: persona.systemPrompt,
          },
          memories: relevant,
        }),
      });

      if (response.status === 401) {
        setSessionToken(null);
        return;
      }

      if (!response.ok || !response.body) {
        const errJson = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Server error (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const payloadRaw = line.slice(5).trim();
            if (!payloadRaw) continue;
            try {
              const payload = JSON.parse(payloadRaw) as {
                text?: string;
                modelLabel?: string;
                fallbackFrom?: string;
                error?: string;
              };

              if (currentEvent === 'meta') {
                resolvedModelLabel = payload.modelLabel || '';
                if (payload.fallbackFrom) {
                  setNotice({
                    tone: 'info',
                    text: `${payload.fallbackFrom} was busy — switched automatically to ${resolvedModelLabel}.`,
                  });
                }
              } else if (currentEvent === 'chunk' && payload.text) {
                fullReply += payload.text;
                const snapshot = fullReply;
                const labelSnapshot = resolvedModelLabel;
                setConversations((prev) =>
                  prev.map((c) =>
                    c.id === currentConvId
                      ? {
                          ...c,
                          updatedAt: Date.now(),
                          messages: c.messages.map((m) =>
                            m.id === assistantMsgId
                              ? { ...m, content: snapshot, modelUsed: labelSnapshot || m.modelUsed }
                              : m
                          ),
                        }
                      : c
                  )
                );
              } else if (currentEvent === 'error') {
                throw new Error(payload.error || 'Model returned an error.');
              }
            } catch (parseErr) {
              if (currentEvent === 'error') throw parseErr;
            }
          }
        }
      }

      if (fullReply && persona.voiceEnabled) {
        speech.speakText(fullReply, assistantMsgId);
      }

      if (firebaseUser && fullReply) {
        void addFirestoreMessage(firebaseUser.uid, currentConvId, {
          id: assistantMsgId,
          role: 'assistant',
          content: fullReply,
          modelUsed: resolvedModelLabel,
          createdAt: Date.now(),
        }).catch((err) => console.error(err));
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const message =
          err instanceof Error ? err.message : 'Unable to reach SENTINEL right now.';
        setConversations((prev) =>
          prev.map((c) =>
            c.id === currentConvId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          content:
                            fullReply ||
                            `Could not complete this reply: ${message}`,
                        }
                      : m
                  ),
                }
              : c
          )
        );
      }
    } finally {
      setIsStreaming(false);
      streamAbortRef.current = null;
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0A0A0E] text-zinc-400 flex items-center justify-center text-sm">
        Loading SENTINEL...
      </div>
    );
  }

  if (!sessionToken) {
    return (
      <PasscodeGate
        configured={ownerConfigured}
        configSource={configSource}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const storageLabel = firebaseUser
    ? `Firestore cloud (${firebaseSyncStatus})`
    : 'Local device storage';

  const navItems: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'memory', label: 'Memory', icon: Brain },
    { id: 'persona', label: 'Persona', icon: UserRound },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const activeTitle =
    activeTab === 'chat'
      ? activeConversation?.title || persona.name
      : activeTab === 'memory'
        ? 'Memory vault'
        : activeTab === 'persona'
          ? 'Personality'
          : 'Settings';

  return (
    <div className="h-[100dvh] bg-[#0A0A0E] text-[#F4F4F6] flex flex-col lg:grid lg:grid-cols-[288px_1fr] overflow-hidden">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:flex flex-col h-full bg-[#101016] border-r border-white/8 p-4 min-h-0">
        <div className="flex items-center justify-between pb-4 mb-3 border-b border-white/8">
          <div className="flex items-center gap-3 min-w-0">
            <SentinelAvatar size="sm" />
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap truncate">
              {persona.name}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleLockApp()}
            aria-label="Sign out and lock"
            title="Sign out and lock"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/8 transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        {/* Desktop Primary Nav */}
        <nav aria-label="Main navigation" className="grid grid-cols-2 gap-1.5 pb-4 mb-3 border-b border-white/8">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[42px] px-3 rounded-xl text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white/10 text-white'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-rose-400' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Desktop Conversation History */}
        <div className="flex-1 min-h-0 flex flex-col">
          <HistoryList
            conversations={conversations}
            activeId={activeConversationId}
            onSelect={(id) => {
              setActiveConversationId(id);
              setActiveTab('chat');
            }}
            onNewChat={handleNewChat}
            onDelete={(id) => void handleDeleteConversation(id)}
          />
        </div>

        <div className="pt-3 mt-2 border-t border-white/8 space-y-2">
          <PWAInstallButton compact />
          <div className="text-[11px] text-zinc-500 px-1 truncate">
            {memories.length} memories · {persona.enabled ? 'Persona on' : 'Plain mode'}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* Mobile Compact Top App Bar (52px, strictly within 15% sticky budget with bottom bar) */}
        <header className="lg:hidden sticky top-0 z-30 h-[52px] pt-safe bg-[#0A0A0E]/92 backdrop-blur-md border-b border-white/8 px-2 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open chat history"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-zinc-300 hover:text-white shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <SentinelAvatar size="sm" className="w-7 h-7" />
            <span className="font-display text-sm font-semibold text-white truncate">
              {activeTitle}
            </span>
          </div>

          <button
            type="button"
            onClick={activeTab === 'chat' ? handleNewChat : () => setActiveTab('chat')}
            aria-label={activeTab === 'chat' ? 'Start new chat' : 'Back to chat'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-zinc-300 hover:text-white shrink-0"
          >
            <Plus className="w-5 h-5" />
          </button>
        </header>

        {/* Active Screen */}
        <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeTab === 'chat' && (
            <ChatView
              messages={activeConversation?.messages ?? []}
              persona={persona}
              isStreaming={isStreaming}
              isOnline={isOnline}
              notice={notice}
              onDismissNotice={() => setNotice(null)}
              onSendMessage={(text) => void handleSendMessage(text)}
              onStopStreaming={() => streamAbortRef.current?.abort()}
              sttSupported={speech.sttSupported}
              ttsSupported={speech.ttsSupported}
              isListening={speech.isListening}
              speakingMessageId={speech.speakingMessageId}
              speechError={speech.speechError}
              onClearSpeechError={speech.clearSpeechError}
              onToggleListening={speech.toggleListening}
              onSpeakMessage={speech.speakText}
              draftText={draftText}
              onDraftChange={setDraftText}
            />
          )}

          {activeTab === 'memory' && (
            <MemoryView
              memories={memories}
              storageLabel={storageLabel}
              onAddMemory={(content, cat) => handleAddMemory(content, cat, 'manual')}
              onUpdateMemory={handleUpdateMemory}
              onDeleteMemory={handleDeleteMemory}
              onExportData={handleExportData}
              onImportData={handleImportData}
            />
          )}

          {activeTab === 'persona' && (
            <PersonaView persona={persona} onSavePersona={handleSavePersona} />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              persona={persona}
              models={models}
              firebaseConfigured={isFirebaseConfigured}
              firebaseUserEmail={firebaseUser?.email ?? null}
              firebaseSyncStatus={firebaseSyncStatus}
              onUpdatePersona={handleSavePersona}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
              onClearMemory={handleClearMemory}
              onClearChats={handleClearChats}
              onExportData={handleExportData}
              onImportData={handleImportData}
              onLockApp={handleLockApp}
              onRevokeAllSessions={handleRevokeAllSessions}
            />
          )}
        </main>

        {/* Mobile Bottom Tab Bar (56px, natural thumb zone) */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden sticky bottom-0 z-30 bg-[#101016]/95 backdrop-blur-md border-t border-white/8 grid grid-cols-4 h-14 pb-safe shrink-0"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  active ? 'text-rose-400' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Mobile Slide-Over Chat History Drawer */}
      <HistoryDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        conversations={conversations}
        activeId={activeConversationId}
        onSelect={(id) => {
          setActiveConversationId(id);
          setActiveTab('chat');
        }}
        onNewChat={handleNewChat}
        onDelete={(id) => void handleDeleteConversation(id)}
      />
    </div>
  );
}
