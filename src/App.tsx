import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Clapperboard,
  Cpu,
  Globe,
  Layers,
  LogOut,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Orbit,
  PlugZap,
  Plus,
  Settings,
  Shield,
  Sparkles,
  UserRound,
  Wrench,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import type { ActivityKind, ActivityLogEntry, ActivityStatus } from '../shared/activityLog';
import type { CustomAgent } from '../shared/agents';
import { mergeMark2SpecialistAgents } from '../shared/mark2';
import {
  chunkKnowledgeText,
  consolidateMemories,
  extractKnowledgeEdges,
  filterMemoriesForModel,
  pruneExpiredMemories,
  retrieveKnowledgeSnippets,
  type EpisodicSummary,
  type KnowledgeDoc,
  type KnowledgeGraphEdge,
  type MemoryRetentionConfig,
} from '../shared/memoryEngine';
import {
  applyConversationMoodShift,
  createDefaultMoodState,
  decayMoodTowardNeutral,
  type MoodState,
} from '../shared/mood';
import { MODE_META, type AssistantMode, type PersonaConfig } from '../shared/persona';
import type { CustomTtsStatus, GoalItem, VoicePackClipMeta } from '../shared/workflows';
import { PHONE_ACTION_LABELS, type ProposedPhoneAction } from '../shared/phoneActions';
import type {
  AvailableModelOption,
  ChatMessage,
  Conversation,
  MemoryCategory,
  MemoryItem,
  ProviderDiagnostic,
  VideoProviderStatus,
} from '../shared/phases';
import type {
  AndroidAssistantOptIn,
  LimitProofConfig,
  PolicyMap,
  PromptVersion,
  ReplyEvaluation,
  SystemSnapshot,
} from '../shared/policy';
import { matchRelevantSkills, type Skill } from '../shared/skills';
import type { PlanStep } from '../shared/tasks';
import {
  TOOL_META,
  type NoteItem,
  type ReminderItem,
  type ToolCallRecord,
  type ToolName,
  type ToolStateMutation,
  type WebSource,
} from '../shared/tools';
import { AgentsView } from './components/AgentsView';
import { BrowserView } from './components/BrowserView';
import {
  ChatView,
  type AttachedChatImage,
  type PendingMemoryCandidate,
} from './components/ChatView';
import { ConnectionsView } from './components/ConnectionsView';
import { CoreLogo } from './components/CoreLogo';
import { EvolveView } from './components/EvolveView';
import { HistoryDrawer, HistoryList } from './components/HistoryDrawer';
import { HoloBackground } from './components/HoloBackground';
import { HoloPlaygroundView } from './components/HoloPlaygroundView';
import { Mark2CommandCenter } from './components/Mark2CommandCenter';
import { MemoryView } from './components/MemoryView';
import { ModeQuickPicker } from './components/ModeQuickPicker';
import { OpsHubView, type OpsSubTab } from './components/OpsHubView';
import { PasscodeGate } from './components/PasscodeGate';
import { PersonaView } from './components/PersonaView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView, type SettingsSubTab } from './components/SettingsView';
import { SkillsView } from './components/SkillsView';
import { StudioView } from './components/StudioView';
import { SystemMapView } from './components/SystemMapView';
import {
  ACTIVE_CHARACTER_IDS_KEY,
  BUILTIN_CHARACTERS,
  CHARACTERS_STORAGE_KEY,
  sanitizeCharacterProfile,
  type CharacterProfile,
} from '../shared/characters';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useSpeech } from './hooks/useSpeech';
import { auth, googleProvider, isFirebaseConfigured } from './lib/firebase';
import { executeApprovedPhoneAction } from './lib/phoneBridge';
import {
  detectReplyVoiceEvent,
  exportVoiceClipsForBackup,
  importVoiceClipsFromBackup,
  listVoiceClips,
  selectMatchingVoiceClip,
} from './lib/voiceStore';
import {
  addFirestoreMessage,
  buildExportBundle,
  createFirestoreMemory,
  deleteFirestoreConversation,
  deleteFirestoreMemory,
  ensureFirestoreWorkspace,
  fetchFirestoreConversations,
  fetchFirestoreMemories,
  fetchFirestoreMood,
  fetchFirestorePersona,
  loadLocalActivityLog,
  loadLocalAgents,
  loadLocalAndroidOptIn,
  loadLocalConversations,
  loadLocalEpisodicSummaries,
  loadLocalEvaluations,
  loadLocalGoals,
  loadLocalKnowledgeDocs,
  loadLocalKnowledgeGraph,
  loadLocalLimitProof,
  loadLocalMemories,
  loadLocalMemoryRetention,
  loadLocalMood,
  loadLocalNotes,
  loadLocalPersona,
  loadLocalPolicyMap,
  loadLocalPromptVersions,
  loadLocalReminders,
  loadLocalSkills,
  loadLocalSnapshots,
  makeSafeId,
  saveFirestoreMood,
  saveFirestorePersona,
  saveLocalActivityLog,
  saveLocalAgents,
  saveLocalAndroidOptIn,
  saveLocalConversations,
  saveLocalEpisodicSummaries,
  saveLocalEvaluations,
  saveLocalGoals,
  saveLocalKnowledgeDocs,
  saveLocalKnowledgeGraph,
  saveLocalLimitProof,
  saveLocalMemories,
  saveLocalMemoryRetention,
  saveLocalMood,
  saveLocalNotes,
  saveLocalPersona,
  saveLocalPolicyMap,
  saveLocalPromptVersions,
  saveLocalReminders,
  saveLocalSkills,
  saveLocalSnapshots,
  selectRelevantMemories,
  updateFirestoreMemory,
  upsertFirestoreConversation,
  validateImportBundle,
} from './lib/storage';

type TabId =
  | 'chat'
  | 'mark2'
  | 'connections'
  | 'holo'
  | 'memory'
  | 'skills'
  | 'agents'
  | 'studio'
  | 'ops'
  | 'browser'
  | 'evolve'
  | 'persona'
  | 'system'
  | 'settings';

const FALLBACK_MODEL_OPTIONS: AvailableModelOption[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    provider: 'gemini',
    tier: 'free',
    available: true,
    description: 'Primary fast free-tier Gemini model with function calling & vision.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    provider: 'gemini',
    tier: 'free',
    available: true,
    description: 'Lightweight Gemini free-tier fallback for speed & tool calling.',
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash Lite',
    provider: 'gemini',
    tier: 'free',
    available: true,
    description: 'Stable lightweight Gemini 2.5 free-tier fallback.',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    provider: 'gemini',
    tier: 'free',
    available: true,
    description: 'Capable Gemini 2.5 Flash fallback with full tool calling & vision.',
  },
];

const DEFAULT_VIDEO_PROVIDER: VideoProviderStatus = {
  configured: false,
  name: '',
  baseUrl: '',
  model: '',
  maskedKey: '',
};

const DEFAULT_TTS_PROVIDER: CustomTtsStatus = {
  configured: false,
  name: '',
  baseUrl: '',
  model: '',
  voice: '',
  maskedKey: '',
  usageCount: 0,
};

const MORE_TABS: TabId[] = ['mark2', 'connections', 'holo', 'memory', 'ops', 'browser', 'evolve', 'persona', 'system', 'settings'];

function detectModeSwitchCommand(input: string): AssistantMode | null {
  const cleaned = input.trim().toLowerCase();
  const match =
    cleaned.match(
      /^(?:hey\s+sentinel[,]?\s+)?(?:please\s+)?(?:switch|change|shift|set|go|turn|activate|enable)\s+(?:mode\s+)?(?:to\s+)?(jarvis|ultron|mix)(?:\s+mode)?[.!?]*$/
    ) || cleaned.match(/^(?:hey\s+sentinel[,]?\s+)?(jarvis|ultron|mix)\s+mode[.!?]*$/);
  if (!match) return null;
  const target = match[1];
  if (target === 'jarvis' || target === 'ultron' || target === 'mix') return target;
  return null;
}

const MODE_VOICE_SAMPLES: Record<AssistantMode, string> = {
  jarvis: 'All systems calibrated and standing by. How may I assist you today?',
  mix: 'Core online, ne~ Did you miss me? Ready whenever you are, senpai.',
  ultron: 'Voice array online. Try to keep up—I have little patience for hesitation.',
};

export default function App() {
  // --- Server Passcode Auth (Token kept strictly in React memory, never localStorage) ---
  const [authReady, setAuthReady] = useState(false);
  const [ownerConfigured, setOwnerConfigured] = useState(false);
  const [configSource, setConfigSource] = useState<'env' | 'first_run' | 'unconfigured'>('unconfigured');
  const [sessionToken, setSessionToken] = useState<string | null>(null);

  // --- Firebase Optional Cloud Sync State ---
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseSyncStatus, setFirebaseSyncStatus] = useState('Local storage');

  // --- Navigation & Layout State ---
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('general');
  const [opsSubTab, setOpsSubTab] = useState<OpsSubTab>('tasks');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [modePickerOpen, setModePickerOpen] = useState(false);
  const [modeMorphing, setModeMorphing] = useState(false);

  // --- Core App Data ---
  const [persona, setPersona] = useState<PersonaConfig>(() => loadLocalPersona());
  const [customCharacters, setCustomCharacters] = useState<CharacterProfile[]>(() => {
    try {
      const raw = localStorage.getItem(CHARACTERS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map((c) => sanitizeCharacterProfile(c)).filter((c): c is CharacterProfile => c !== null)
        : [];
    } catch {
      return [];
    }
  });
  const [activeCharacterIds, setActiveCharacterIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(ACTIVE_CHARACTER_IDS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string').slice(0, 3) : [];
    } catch {
      return [];
    }
  });
  const activeCharacters = [...BUILTIN_CHARACTERS, ...customCharacters].filter((c) =>
    activeCharacterIds.includes(c.id)
  );
  const handleSaveCustomCharacters = useCallback((next: CharacterProfile[]) => {
    setCustomCharacters(next);
    try {
      localStorage.setItem(CHARACTERS_STORAGE_KEY, JSON.stringify(next.slice(0, 20)));
    } catch {
      // Ignore quota
    }
  }, []);
  const handleChangeActiveCharacterIds = useCallback((nextIds: string[]) => {
    const trimmed = nextIds.slice(0, 3);
    setActiveCharacterIds(trimmed);
    try {
      localStorage.setItem(ACTIVE_CHARACTER_IDS_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore quota
    }
  }, []);
  const [mood, setMood] = useState<MoodState>(() => loadLocalMood());
  const [memories, setMemories] = useState<MemoryItem[]>(() => loadLocalMemories());
  const [pendingMemories, setPendingMemories] = useState<PendingMemoryCandidate[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>(() => loadLocalNotes());
  const [reminders, setReminders] = useState<ReminderItem[]>(() => loadLocalReminders());
  const [goals, setGoals] = useState<GoalItem[]>(() => loadLocalGoals());
  const [skills, setSkills] = useState<Skill[]>(() => loadLocalSkills());
  const [agents, setAgents] = useState<CustomAgent[]>(() =>
    mergeMark2SpecialistAgents(loadLocalAgents())
  );
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [activityLog, setActivityLog] = useState<ActivityLogEntry[]>(() => loadLocalActivityLog());
  const [conversations, setConversations] = useState<Conversation[]>(() => loadLocalConversations());
  const [activeConversationId, setActiveConversationId] = useState<string | null>(() => {
    const loaded = loadLocalConversations();
    return loaded.length > 0 ? loaded.sort((a, b) => b.updatedAt - a.updatedAt)[0].id : null;
  });
  const [models, setModels] = useState<AvailableModelOption[]>(FALLBACK_MODEL_OPTIONS);
  const [providerDiagnostics, setProviderDiagnostics] = useState<ProviderDiagnostic[]>([]);
  const [recommendedDefaultModelId, setRecommendedDefaultModelId] = useState<string>('gemini-3.5-flash-lite');
  const [lastDiscoveryAt, setLastDiscoveryAt] = useState<number>(0);
  const [modelsLoading, setModelsLoading] = useState<boolean>(false);
  const [videoProvider, setVideoProvider] = useState<VideoProviderStatus>(DEFAULT_VIDEO_PROVIDER);
  const [ttsProvider, setTtsProvider] = useState<CustomTtsStatus>(DEFAULT_TTS_PROVIDER);
  const [voiceClips, setVoiceClips] = useState<VoicePackClipMeta[]>([]);

  // --- Wave B/C/D Extended State ---
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDoc[]>(() => loadLocalKnowledgeDocs());
  const [knowledgeGraph, setKnowledgeGraph] = useState<KnowledgeGraphEdge[]>(() =>
    loadLocalKnowledgeGraph()
  );
  const [episodicSummaries, setEpisodicSummaries] = useState<EpisodicSummary[]>(() =>
    loadLocalEpisodicSummaries()
  );
  const [memoryRetention, setMemoryRetention] = useState<MemoryRetentionConfig>(() =>
    loadLocalMemoryRetention()
  );
  const [policyMap, setPolicyMap] = useState<PolicyMap>(() => loadLocalPolicyMap());
  const [limitProof, setLimitProof] = useState<LimitProofConfig>(() => loadLocalLimitProof());
  const [evaluations, setEvaluations] = useState<ReplyEvaluation[]>(() => loadLocalEvaluations());
  const [promptVersions, setPromptVersions] = useState<PromptVersion[]>(() =>
    loadLocalPromptVersions()
  );
  const [snapshots, setSnapshots] = useState<SystemSnapshot[]>(() => loadLocalSnapshots());
  const [androidOptIn, setAndroidOptIn] = useState<AndroidAssistantOptIn>(() =>
    loadLocalAndroidOptIn()
  );

  // --- Chat Streaming & Composer State ---
  const [draftText, setDraftText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn'; text: string } | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const morphTimerRef = useRef<number | null>(null);
  const isOnline = useOnlineStatus();

  const triggerModeMorph = useCallback(() => {
    try {
      navigator.vibrate?.(14);
    } catch {
      // Ignore
    }
    setModeMorphing(true);
    if (morphTimerRef.current) window.clearTimeout(morphTimerRef.current);
    morphTimerRef.current = window.setTimeout(() => {
      setModeMorphing(false);
      morphTimerRef.current = null;
    }, 560);
  }, []);

  const speech = useSpeech(
    (transcript) => {
      const voiceModeCmd = detectModeSwitchCommand(transcript);
      if (voiceModeCmd) {
        if (voiceModeCmd !== persona.mode) {
          triggerModeMorph();
          setPersona((prev) => ({ ...prev, mode: voiceModeCmd }));
          setNotice({
            tone: 'info',
            text: `Voice command recognized — shifted core (${MODE_META[voiceModeCmd].alignment}).`,
          });
        }
        setDraftText('');
        return;
      }
      setDraftText(transcript);
    },
    {
      voiceName: persona.voiceName,
      speechRate: persona.speechRate,
      mode: persona.mode,
      voicePresets: persona.voicePresets,
      customTts: ttsProvider,
      sessionToken: sessionToken ?? '',
      onCustomTtsUsage: (usageCount) => {
        setTtsProvider((prev) => ({ ...prev, usageCount, lastError: undefined }));
      },
      onCustomTtsFallback: (reason) => {
        setTtsProvider((prev) => ({ ...prev, lastError: reason }));
      },
    }
  );

  // Load Voice Studio clips metadata from IndexedDB on boot
  useEffect(() => {
    void listVoiceClips().then((clips) => setVoiceClips(clips));
  }, []);

  // Helper to record timestamped Activity Log entries
  const appendActivityLog = useCallback(
    (entry: {
      kind: ActivityKind;
      title: string;
      details: string;
      status: ActivityStatus;
    }) => {
      const next: ActivityLogEntry = {
        id: makeSafeId('act'),
        timestamp: Date.now(),
        ...entry,
      };
      setActivityLog((prev) => [next, ...prev].slice(0, 300));
    },
    []
  );

  // Sync browser/Android status bar theme-color with active HUD mode
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute(
        'content',
        persona.mode === 'ultron'
          ? '#0B0305'
          : persona.mode === 'jarvis'
            ? '#030912'
            : '#070503'
      );
    }
  }, [persona.mode]);

  // Gently decay mood back toward neutral baseline over time
  useEffect(() => {
    const interval = window.setInterval(() => {
      setMood((prev) => decayMoodTowardNeutral(prev, Date.now()));
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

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
      // Offline boot
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  // Fetch available server models, provider list-models diagnostics & auto-pick working default
  const refreshServerModels = useCallback(
    async (forceRefresh = false) => {
      if (!sessionToken) return;
      setModelsLoading(true);
      try {
        const url = forceRefresh ? '/api/models?refresh=1' : '/api/models';
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
        if (res.status === 401) {
          setSessionToken(null);
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as {
            models?: AvailableModelOption[];
            providers?: ProviderDiagnostic[];
            recommendedDefaultModelId?: string;
            lastDiscoveryAt?: number;
            videoProvider?: VideoProviderStatus;
            ttsProvider?: CustomTtsStatus;
          };
          if (Array.isArray(data.models) && data.models.length > 0) {
            setModels(data.models);
          }
          if (Array.isArray(data.providers)) {
            setProviderDiagnostics(data.providers);
          }
          if (typeof data.lastDiscoveryAt === 'number') {
            setLastDiscoveryAt(data.lastDiscoveryAt);
          }
          if (typeof data.recommendedDefaultModelId === 'string' && data.recommendedDefaultModelId) {
            const nextDefault = data.recommendedDefaultModelId;
            setRecommendedDefaultModelId(nextDefault);
            setPersona((prev) => {
              const currentModel = data.models?.find((m) => m.id === prev.preferredModel);
              const needsAutoPick =
                !prev.preferredModel ||
                prev.preferredModel === 'gemini-4-hydrogen' ||
                !currentModel ||
                !currentModel.available ||
                currentModel.verifiedWithKey === false;
              if (needsAutoPick && prev.preferredModel !== nextDefault) {
                return { ...prev, preferredModel: nextDefault };
              }
              return prev;
            });
          }
          if (data.videoProvider) {
            setVideoProvider(data.videoProvider);
          }
          if (data.ttsProvider) {
            setTtsProvider(data.ttsProvider);
          }
        }
      } catch {
        // Keep cached options when offline
      } finally {
        setModelsLoading(false);
      }
    },
    [sessionToken]
  );

  useEffect(() => {
    void refreshServerModels(false);
  }, [refreshServerModels]);

  // Persist to LocalStorage automatically so offline mode always stays fresh
  useEffect(() => { saveLocalMemories(memories); }, [memories]);
  useEffect(() => { saveLocalConversations(conversations); }, [conversations]);
  useEffect(() => { saveLocalPersona(persona); }, [persona]);
  useEffect(() => { saveLocalMood(mood); }, [mood]);
  useEffect(() => { saveLocalNotes(notes); }, [notes]);
  useEffect(() => { saveLocalReminders(reminders); }, [reminders]);
  useEffect(() => { saveLocalGoals(goals); }, [goals]);
  useEffect(() => { saveLocalSkills(skills); }, [skills]);
  useEffect(() => { saveLocalAgents(agents); }, [agents]);
  useEffect(() => { saveLocalActivityLog(activityLog); }, [activityLog]);
  useEffect(() => { saveLocalKnowledgeDocs(knowledgeDocs); }, [knowledgeDocs]);
  useEffect(() => { saveLocalKnowledgeGraph(knowledgeGraph); }, [knowledgeGraph]);
  useEffect(() => { saveLocalEpisodicSummaries(episodicSummaries); }, [episodicSummaries]);
  useEffect(() => { saveLocalMemoryRetention(memoryRetention); }, [memoryRetention]);
  useEffect(() => { saveLocalPolicyMap(policyMap); }, [policyMap]);
  useEffect(() => { saveLocalLimitProof(limitProof); }, [limitProof]);
  useEffect(() => { saveLocalEvaluations(evaluations); }, [evaluations]);
  useEffect(() => { saveLocalPromptVersions(promptVersions); }, [promptVersions]);
  useEffect(() => { saveLocalSnapshots(snapshots); }, [snapshots]);
  useEffect(() => { saveLocalAndroidOptIn(androidOptIn); }, [androidOptIn]);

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
        const [cloudMemories, cloudPersona, cloudMood, cloudConvs] = await Promise.all([
          fetchFirestoreMemories(user.uid),
          fetchFirestorePersona(user.uid),
          fetchFirestoreMood(user.uid),
          fetchFirestoreConversations(user.uid),
        ]);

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

        if (cloudMood) {
          setMood(cloudMood);
        } else {
          await saveFirestoreMood(user.uid, loadLocalMood());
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

  const activeAgent = useMemo(
    () => (activeAgentId ? agents.find((a) => a.id === activeAgentId) ?? null : null),
    [agents, activeAgentId]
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
        // Ignore network errors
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

  // --- Persona & Mode Actions (with Wave C Prompt Versioning & Morph Animation) ---
  const handleSavePersona = async (next: PersonaConfig) => {
    if (next.mode !== persona.mode) {
      triggerModeMorph();
    }
    if (
      persona.systemPrompt.trim() &&
      next.systemPrompt.trim() &&
      persona.systemPrompt.trim() !== next.systemPrompt.trim()
    ) {
      setPromptVersions((prev) => [
        {
          id: makeSafeId('pv'),
          label: `Prompt before edit (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
          systemPrompt: persona.systemPrompt,
          createdAt: Date.now(),
        },
        ...prev,
      ].slice(0, 15));
    }

    const synced: PersonaConfig = {
      ...next,
      autoMemory: next.memoryAutoSave === 'auto',
    };
    setPersona(synced);
    if (firebaseUser) {
      try {
        await saveFirestorePersona(firebaseUser.uid, synced);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handlePreviewModeVoice = (targetMode: AssistantMode) => {
    speech.speakText(MODE_VOICE_SAMPLES[targetMode], `mode-preview-${targetMode}`, {
      mode: targetMode,
      forceSystemVoice: true,
    });
  };

  const handleTestCustomTts = () => {
    speech.speakText(MODE_VOICE_SAMPLES[persona.mode], `custom-tts-test-${Date.now()}`, {
      mode: persona.mode,
      forceCustomTts: true,
    });
  };

  const handleAddGoal = (title: string) => {
    const clean = title.trim().slice(0, 100);
    if (!clean) return;
    const now = Date.now();
    const item: GoalItem = {
      id: makeSafeId('goal'),
      title: clean,
      progress: 0,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    setGoals((prev) => [item, ...prev]);
  };

  const handleToggleGoal = (id: string) => {
    setGoals((prev) =>
      prev.map((g) => {
        if (g.id !== id) return g;
        const nextCompleted = g.status !== 'completed';
        return {
          ...g,
          status: nextCompleted ? 'completed' : 'active',
          progress: nextCompleted ? 100 : 25,
          updatedAt: Date.now(),
        };
      })
    );
  };

  // --- Wave B Knowledge Base, Graph, Episodic & Hygiene Handlers ---
  const handleAddKnowledgeDoc = async (
    title: string,
    source: string,
    content: string
  ): Promise<string> => {
    const id = makeSafeId('kb');
    const rawChunks = chunkKnowledgeText(id, content);
    const chunksWithEmb: Array<{ id: string; text: string; embedding?: number[] }> = [];
    let embeddedCount = 0;

    for (let i = 0; i < rawChunks.length; i += 1) {
      const c = rawChunks[i];
      let embedding: number[] | undefined;
      if (isOnline && sessionToken && memoryRetention.useEmbeddingsWhenAvailable && i < 6) {
        try {
          const res = await fetch('/api/embeddings', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({ text: c.text }),
          });
          if (res.ok) {
            const data = (await res.json()) as { embedding?: number[] | null };
            if (Array.isArray(data.embedding) && data.embedding.length > 0) {
              embedding = data.embedding;
              embeddedCount += 1;
            }
          }
        } catch {
          // Graceful BM25 fallback
        }
      }
      chunksWithEmb.push({ ...c, embedding });
    }

    const now = Date.now();
    const doc: KnowledgeDoc = {
      id,
      title,
      source,
      content,
      chunks: chunksWithEmb,
      createdAt: now,
      updatedAt: now,
    };
    setKnowledgeDocs((prev) => [doc, ...prev]);

    const newEdges = extractKnowledgeEdges(content, title, now);
    if (newEdges.length > 0) {
      setKnowledgeGraph((prev) => [...newEdges, ...prev].slice(0, 200));
    }

    return `Indexed "${title}" (${chunksWithEmb.length} chunks, ${
      embeddedCount > 0 ? `${embeddedCount} Gemini embeddings + BM25` : 'offline BM25'
    }).`;
  };

  const handleRebuildKnowledgeGraph = (): number => {
    const now = Date.now();
    const edges: KnowledgeGraphEdge[] = [];
    for (const doc of knowledgeDocs) {
      edges.push(...extractKnowledgeEdges(doc.content, doc.title, now));
    }
    for (const mem of memories) {
      edges.push(...extractKnowledgeEdges(mem.content, `Memory (${mem.category})`, now));
    }
    const deduped = edges.slice(0, 200);
    setKnowledgeGraph(deduped);
    return deduped.length;
  };

  const handleSummarizeActiveChat = async (): Promise<string> => {
    if (!activeConversation || activeConversation.messages.length < 2) {
      return 'Open a conversation with at least 2 messages first to create an episodic summary.';
    }
    if (!sessionToken || !isOnline) {
      return 'Summarizing requires an active online session.';
    }
    const transcript = activeConversation.messages
      .slice(-20)
      .map((m) => `${m.role === 'user' ? 'User' : 'SENTINEL'}: ${m.content.slice(0, 350)}`)
      .join('\n');

    try {
      const res = await fetch('/api/memories/summarize-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ title: activeConversation.title, transcript }),
      });
      if (!res.ok) return 'Could not summarize active chat right now.';
      const data = (await res.json()) as { summary: string; keyTopics: string[] };
      const summaryItem: EpisodicSummary = {
        id: makeSafeId('ep'),
        conversationId: activeConversation.id,
        title: activeConversation.title,
        summary: data.summary,
        keyTopics: Array.isArray(data.keyTopics) ? data.keyTopics : [],
        createdAt: Date.now(),
      };
      setEpisodicSummaries((prev) => [summaryItem, ...prev]);
      return `Saved episodic summary for "${activeConversation.title}".`;
    } catch {
      return 'Network error while summarizing conversation.';
    }
  };

  const handleConsolidateMemories = (): number => {
    const { consolidated, mergedCount } = consolidateMemories(memories);
    setMemories(consolidated);
    return mergedCount;
  };

  const handlePruneExpired = (): number => {
    const res = pruneExpiredMemories(memories, episodicSummaries, memoryRetention);
    setMemories(res.memories);
    setEpisodicSummaries(res.episodic);
    return res.removedCount;
  };

  // --- Wave C Reply Evaluation & Wave D Snapshots / Rollback ---
  const handleEvaluateMessage = (messageId: string, thumb: 'up' | 'down', modelUsed?: string) => {
    setConversations((prev) =>
      prev.map((c) => ({
        ...c,
        messages: c.messages.map((m) => (m.id === messageId ? { ...m, evaluation: thumb } : m)),
      }))
    );
    setEvaluations((prev) => [
      {
        messageId,
        thumb,
        score: thumb === 'up' ? 5 : 2,
        modelUsed,
        createdAt: Date.now(),
      },
      ...prev.filter((e) => e.messageId !== messageId),
    ]);
  };

  const handleCreateSnapshot = (label: string) => {
    const payload = {
      persona,
      memories,
      skills,
      agents,
      knowledgeDocs,
      policyMap,
      limitProof,
      memoryRetention,
    };
    const snap: SystemSnapshot = {
      id: makeSafeId('snap'),
      label,
      createdAt: Date.now(),
      summary: `${memories.length} mem · ${skills.length} skills · ${agents.length} agents · ${knowledgeDocs.length} KB`,
      payloadJson: JSON.stringify(payload),
    };
    setSnapshots((prev) => [snap, ...prev].slice(0, 8));
  };

  const handleRestoreSnapshot = (snap: SystemSnapshot) => {
    try {
      const parsed = JSON.parse(snap.payloadJson) as {
        persona?: PersonaConfig;
        memories?: MemoryItem[];
        skills?: Skill[];
        agents?: CustomAgent[];
        knowledgeDocs?: KnowledgeDoc[];
        policyMap?: PolicyMap;
        limitProof?: LimitProofConfig;
        memoryRetention?: MemoryRetentionConfig;
      };
      if (parsed.persona) setPersona(parsed.persona);
      if (Array.isArray(parsed.memories)) setMemories(parsed.memories);
      if (Array.isArray(parsed.skills)) setSkills(parsed.skills);
      if (Array.isArray(parsed.agents)) setAgents(parsed.agents);
      if (Array.isArray(parsed.knowledgeDocs)) setKnowledgeDocs(parsed.knowledgeDocs);
      if (parsed.policyMap) setPolicyMap(parsed.policyMap);
      if (parsed.limitProof) setLimitProof(parsed.limitProof);
      if (parsed.memoryRetention) setMemoryRetention(parsed.memoryRetention);
      appendActivityLog({
        kind: 'system',
        title: 'Snapshot Rollback',
        details: `Restored "${snap.label}"`,
        status: 'ok',
      });
    } catch {
      setNotice({ tone: 'warn', text: 'Could not parse snapshot data.' });
    }
  };

  const handleChangeMode = (mode: AssistantMode) => {
    void handleSavePersona({ ...persona, mode });
  };

  const handleResetMood = async () => {
    const fresh = createDefaultMoodState(Date.now());
    setMood(fresh);
    if (firebaseUser) {
      try {
        await saveFirestoreMood(firebaseUser.uid, fresh);
      } catch (err) {
        console.error(err);
      }
    }
  };

  // --- Memory, Notes & Reminders Actions ---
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

  const handleApprovePendingMemory = async (candidate: PendingMemoryCandidate) => {
    setPendingMemories((prev) => prev.filter((item) => item.id !== candidate.id));
    await handleAddMemory(candidate.content, candidate.category, 'auto');
    setNotice({ tone: 'info', text: 'Saved to your memory vault.' });
  };

  const handleDismissPendingMemory = (id: string) => {
    setPendingMemories((prev) => prev.filter((item) => item.id !== id));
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
    setPendingMemories([]);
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

  const applyToolStateMutation = useCallback((mutation: ToolStateMutation) => {
    if (mutation.type === 'add_note') {
      setNotes((prev) => [mutation.note, ...prev]);
    } else if (mutation.type === 'delete_note') {
      setNotes((prev) => prev.filter((n) => n.id !== mutation.id));
    } else if (mutation.type === 'add_reminder') {
      setReminders((prev) => [mutation.reminder, ...prev]);
    } else if (mutation.type === 'complete_reminder') {
      setReminders((prev) =>
        prev.map((r) => (r.id === mutation.id ? { ...r, completed: true } : r))
      );
    } else if (mutation.type === 'delete_reminder') {
      setReminders((prev) => prev.filter((r) => r.id !== mutation.id));
    }
  }, []);

  // --- Skills & Agents Actions ---
  const handleSaveSkill = (skill: Skill) => {
    setSkills((prev) => {
      const exists = prev.some((s) => s.id === skill.id);
      return exists ? prev.map((s) => (s.id === skill.id ? skill : s)) : [skill, ...prev];
    });
  };

  const handleToggleSkill = (id: string) => {
    setSkills((prev) =>
      prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled, updatedAt: Date.now() } : s))
    );
  };

  const handleDeleteSkill = (id: string) => {
    setSkills((prev) => prev.filter((s) => s.id !== id));
  };

  const handleImportSkills = (imported: Skill[]) => {
    setSkills((prev) => {
      const existingNames = new Set(prev.map((s) => s.name.toLowerCase()));
      const fresh = imported.filter((s) => !existingNames.has(s.name.toLowerCase()));
      return [...fresh, ...prev];
    });
  };

  const handleSaveAgent = (agent: CustomAgent) => {
    setAgents((prev) => {
      const exists = prev.some((a) => a.id === agent.id);
      return exists ? prev.map((a) => (a.id === agent.id ? agent : a)) : [agent, ...prev];
    });
  };

  const handleDeleteAgent = (id: string) => {
    setAgents((prev) => prev.filter((a) => a.id !== id));
    if (activeAgentId === id) {
      setActiveAgentId(null);
    }
  };

  const handleChatWithAgent = (agent: CustomAgent) => {
    setActiveAgentId(agent.id);
    setActiveConversationId(null);
    setActiveTab('chat');
  };

  // --- Phone Action Approve / Reject Gate (Step 7) ---
  const handleDecidePhoneAction = (
    messageId: string,
    action: ProposedPhoneAction,
    approved: boolean
  ) => {
    let nextStatus: ProposedPhoneAction['status'] = 'rejected';
    let resultMessage = 'Rejected by you. Action was not executed.';

    if (approved) {
      const exec = executeApprovedPhoneAction(action.type, action.target, action.extra ?? '');
      nextStatus = 'approved';
      resultMessage = exec.message;
      appendActivityLog({
        kind: 'action_approved',
        title: `Approved: ${PHONE_ACTION_LABELS[action.type] || action.type}`,
        details: `${action.target} — ${exec.message}`,
        status: exec.status,
      });
    } else {
      appendActivityLog({
        kind: 'action_rejected',
        title: `Rejected: ${PHONE_ACTION_LABELS[action.type] || action.type}`,
        details: `${action.target}${action.reason ? ` (${action.reason})` : ''}`,
        status: 'rejected',
      });
    }

    const decidedAt = Date.now();
    setConversations((prev) =>
      prev.map((conv) => ({
        ...conv,
        messages: conv.messages.map((msg) =>
          msg.id === messageId
            ? {
                ...msg,
                proposedActions: (msg.proposedActions ?? []).map((a) =>
                  a.id === action.id ? { ...a, status: nextStatus, resultMessage, decidedAt } : a
                ),
              }
            : msg
        ),
      }))
    );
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

  // --- Export / Import (v3 includes notes, reminders, skills, agents, activityLog, Voice Studio clips) ---
  const handleExportData = () => {
    void (async () => {
      const exportedVoiceClips = await exportVoiceClipsForBackup().catch(() => []);
      const bundle = buildExportBundle(persona, memories, conversations, mood, {
        notes,
        reminders,
        skills,
        agents,
        activityLog,
        voiceClips: exportedVoiceClips,
      });
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `sentinel-backup-${dateStamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
    })();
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
    if (result.notes.length > 0) {
      setNotes((prev) => [...result.notes, ...prev]);
    }
    if (result.reminders.length > 0) {
      setReminders((prev) => [...result.reminders, ...prev]);
    }
    if (result.skills.length > 0) {
      handleImportSkills(result.skills);
    }
    if (result.agents.length > 0) {
      setAgents((prev) => [...result.agents, ...prev]);
    }

    let restoredVoiceCount = 0;
    if (result.voiceClips.length > 0) {
      restoredVoiceCount = await importVoiceClipsFromBackup(result.voiceClips);
      setVoiceClips(await listVoiceClips());
    }

    if (result.persona) {
      await handleSavePersona(result.persona);
    }

    if (result.mood) {
      setMood(result.mood);
      if (firebaseUser) {
        try {
          await saveFirestoreMood(firebaseUser.uid, result.mood);
        } catch (err) {
          console.error(err);
        }
      }
    }

    const skippedText =
      result.blockedMemoriesCount > 0
        ? ` (${result.blockedMemoriesCount} sensitive item${result.blockedMemoriesCount === 1 ? '' : 's'} blocked for safety)`
        : '';
    const clipsText = restoredVoiceCount > 0 ? `, and ${restoredVoiceCount} voice clips` : '';
    return `Imported ${result.memories.length} memories, ${result.conversations.length} chats, ${result.notes.length} notes, ${result.skills.length} skills${clipsText}${skippedText}.`;
  };

  // --- Streaming Chat + Function Calling + Skills + Agent Forge + Vision + RAG + Plans ---
  const handleSendMessage = async (text: string, image?: AttachedChatImage | null) => {
    if (!sessionToken || isStreaming) return;
    setNotice(null);
    speech.stopListening();

    // Support voice/chat command: "switch to ULTRON", "switch to JARVIS", "switch to MIX"
    const switchedMode = detectModeSwitchCommand(text);
    const effectiveMode: AssistantMode = switchedMode ?? persona.mode;
    const thinkingClip = selectMatchingVoiceClip(voiceClips, 'thinking', effectiveMode);
    if (thinkingClip) {
      void speech.playVoiceClip(thinkingClip.id);
    }
    if (switchedMode && switchedMode !== persona.mode) {
      void handleSavePersona({ ...persona, mode: switchedMode });
      setNotice({
        tone: 'info',
        text: `Core shifted — ${MODE_META[switchedMode].alignment}.`,
      });
    }

    const now = Date.now();

    let lastUserMsgAt: number | null = null;
    for (const c of conversations) {
      for (let i = c.messages.length - 1; i >= 0; i -= 1) {
        if (c.messages[i].role === 'user') {
          if (lastUserMsgAt === null || c.messages[i].createdAt > lastUserMsgAt) {
            lastUserMsgAt = c.messages[i].createdAt;
          }
          break;
        }
      }
    }

    const updatedMood = applyConversationMoodShift(mood, text, lastUserMsgAt, now);
    setMood(updatedMood);
    if (firebaseUser) {
      void saveFirestoreMood(firebaseUser.uid, updatedMood).catch((err) => console.error(err));
    }

    const userMsg: ChatMessage = {
      id: makeSafeId('msg'),
      role: 'user',
      content: text,
      imageAttached: image ? { name: image.name, mimeType: image.mimeType } : undefined,
      createdAt: now,
    };
    const assistantMsgId = makeSafeId('msg');
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      agentName: activeAgent?.name,
      toolCalls: [],
      proposedActions: [],
      planSteps: [],
      createdAt: now + 1,
    };

    let convId = activeConversationId;
    let historyForModel: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    let convTitle = activeAgent ? `${activeAgent.name}: ${text.slice(0, 48)}` : text.slice(0, 64);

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
        agentId: activeAgent?.id,
        messages: [userMsg, assistantPlaceholder],
        createdAt: now,
        updatedAt: now,
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(convId);
    }

    const currentConvId = convId;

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

    // Wave B: Privacy-filtered memory selection + RAG Knowledge Base retrieval
    const eligibleMemories = filterMemoriesForModel(memories, memoryRetention);
    const relevant = selectRelevantMemories(text, eligibleMemories, 12).map((m) => ({
      content: m.content,
      category: m.category,
    }));

    let kbSnippets: Array<{ title: string; source: string; snippet: string }> = [];
    if (
      knowledgeDocs.length > 0 &&
      !memoryRetention.excludedCategories.includes('knowledge')
    ) {
      let queryEmb: number[] | undefined;
      if (isOnline && memoryRetention.useEmbeddingsWhenAvailable) {
        try {
          const embRes = await fetch('/api/embeddings', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({ text }),
          });
          if (embRes.ok) {
            const embData = (await embRes.json()) as { embedding?: number[] | null };
            if (Array.isArray(embData.embedding)) queryEmb = embData.embedding;
          }
        } catch {
          // Graceful BM25 fallback
        }
      }
      kbSnippets = retrieveKnowledgeSnippets(text, knowledgeDocs, queryEmb, 4).map((s) => ({
        title: s.title,
        source: s.source,
        snippet: s.snippet,
      }));
    }

    // Match relevant enabled skills (plus any skills explicitly linked to activeAgent)
    const matchedSkills = matchRelevantSkills(text, skills, activeAgent?.skillIds);

    // Memory extraction honoring Ask first / Auto / Off
    if (persona.memoryAutoSave !== 'off') {
      const saveMode = persona.memoryAutoSave;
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
            if (saveMode === 'ask') {
              const queued: PendingMemoryCandidate[] = extData.memories.map((cand) => ({
                id: makeSafeId('cand'),
                content: cand.content,
                category: cand.category,
              }));
              setPendingMemories((prev) => [...prev, ...queued]);
            } else if (saveMode === 'auto') {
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

    const updateAssistantMessage = (updater: (msg: ChatMessage) => ChatMessage) => {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === currentConvId
            ? {
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.map((m) => (m.id === assistantMsgId ? updater(m) : m)),
              }
            : c
        )
      );
    };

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
          image: image ? { mimeType: image.mimeType, base64: image.base64 } : null,
          model: persona.preferredModel,
          history: historyForModel,
          persona: {
            enabled: persona.enabled,
            mode: effectiveMode,
            workMode: persona.workMode,
            adaptiveStyle: persona.adaptiveStyle,
            matureMode: Boolean(persona.matureMode),
            name: persona.name,
            systemPrompt: persona.systemPrompt,
          },
          mood: updatedMood,
          memories: relevant,
          knowledgeSnippets: kbSnippets,
          policy: policyMap,
          limitProof,
          activeSkills: matchedSkills.map((s) => ({
            name: s.name,
            instructions: s.instructions,
          })),
          activeAgent: activeAgent
            ? {
                name: activeAgent.name,
                personality: activeAgent.personality,
                rules: activeAgent.rules,
              }
            : null,
          activeCharacters,
          allowedTools: activeAgent ? activeAgent.allowedTools : undefined,
          notes,
          reminders,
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
                id?: string;
                name?: string;
                args?: Record<string, unknown>;
                ok?: boolean;
                summary?: string;
                sources?: WebSource[];
                stateMutation?: ToolStateMutation;
                proposedAction?: ProposedPhoneAction;
                steps?: PlanStep[];
                text?: string;
                modelLabel?: string;
                fallbackFrom?: string;
                cachedReply?: boolean;
                localFallback?: boolean;
                skillsUsed?: string[];
                triggeredTaskTitles?: string[];
                error?: string;
              };

              if (currentEvent === 'meta') {
                resolvedModelLabel = payload.modelLabel || '';
                const usedSkills = Array.isArray(payload.skillsUsed) ? payload.skillsUsed : [];
                updateAssistantMessage((m) => ({
                  ...m,
                  modelUsed: resolvedModelLabel || m.modelUsed,
                  skillsUsed: usedSkills.length > 0 ? usedSkills : m.skillsUsed,
                  cachedReply: Boolean(payload.cachedReply),
                  localFallback: Boolean(payload.localFallback),
                }));
                if (payload.fallbackFrom) {
                  setNotice({
                    tone: 'info',
                    text: `${payload.fallbackFrom} was busy — switched automatically to ${resolvedModelLabel}.`,
                  });
                } else if (Array.isArray(payload.triggeredTaskTitles) && payload.triggeredTaskTitles.length > 0) {
                  setNotice({
                    tone: 'info',
                    text: `Triggered task(s): ${payload.triggeredTaskTitles.join(', ')}`,
                  });
                }
              } else if (currentEvent === 'plan' && Array.isArray(payload.steps)) {
                const planSteps = payload.steps;
                updateAssistantMessage((m) => ({
                  ...m,
                  planSteps,
                }));
              } else if (currentEvent === 'tool_call' && payload.id && payload.name) {
                const record: ToolCallRecord = {
                  id: payload.id,
                  name: payload.name,
                  args: payload.args ?? {},
                  status: 'running',
                  timestamp: Date.now(),
                };
                updateAssistantMessage((m) => ({
                  ...m,
                  toolCalls: [...(m.toolCalls ?? []), record],
                }));
              } else if (currentEvent === 'tool_result' && payload.id && payload.name) {
                const status = payload.ok ? 'ok' : 'error';
                const summary = payload.summary || (payload.ok ? 'Completed.' : 'Failed.');
                const toolMeta = TOOL_META[payload.name as ToolName];

                if (payload.stateMutation) {
                  applyToolStateMutation(payload.stateMutation);
                }

                appendActivityLog({
                  kind: 'tool_call',
                  title: `Tool: ${toolMeta?.label || payload.name}`,
                  details: summary,
                  status,
                });

                if (payload.proposedAction) {
                  appendActivityLog({
                    kind: 'action_proposed',
                    title: `Proposed: ${PHONE_ACTION_LABELS[payload.proposedAction.type] || payload.proposedAction.type}`,
                    details: `${payload.proposedAction.target} — ${payload.proposedAction.reason}`,
                    status: 'pending',
                  });
                }

                updateAssistantMessage((m) => ({
                  ...m,
                  toolCalls: (m.toolCalls ?? []).map((tc) =>
                    tc.id === payload.id
                      ? { ...tc, status, summary, sources: payload.sources }
                      : tc
                  ),
                  proposedActions: payload.proposedAction
                    ? [...(m.proposedActions ?? []), payload.proposedAction]
                    : m.proposedActions,
                }));
              } else if (currentEvent === 'chunk' && payload.text) {
                fullReply += payload.text;
                const snapshot = fullReply;
                const labelSnapshot = resolvedModelLabel;
                updateAssistantMessage((m) => ({
                  ...m,
                  content: snapshot,
                  modelUsed: labelSnapshot || m.modelUsed,
                }));
              } else if (currentEvent === 'error') {
                throw new Error(payload.error || 'Model returned an error.');
              }
            } catch (parseErr) {
              if (currentEvent === 'error') throw parseErr;
            }
          }
        }
      }

      if (fullReply) {
        const replyEvent = detectReplyVoiceEvent(fullReply, mood);
        const matchedClip = selectMatchingVoiceClip(voiceClips, replyEvent, effectiveMode);
        if (persona.voiceEnabled) {
          const leadChar = activeCharacters[0];
          speech.speakText(fullReply, assistantMsgId, {
            mode: effectiveMode,
            preClipId: matchedClip?.id,
            pitch: leadChar?.voicePreset.pitch,
            speechRate: leadChar?.voicePreset.rate,
            voiceName: leadChar?.voicePreset.voiceName,
          });
        } else if (matchedClip) {
          void speech.playVoiceClip(matchedClip.id);
        }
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

      // Refresh model health indicators in background
      void refreshServerModels();
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const message =
          err instanceof Error ? err.message : 'Unable to reach SENTINEL right now.';
        const errClip = selectMatchingVoiceClip(voiceClips, 'error', effectiveMode);
        if (errClip) {
          void speech.playVoiceClip(errClip.id);
        }
        updateAssistantMessage((m) => ({
          ...m,
          content: fullReply || `Could not complete this reply: ${message}`,
        }));
      }
    } finally {
      setIsStreaming(false);
      streamAbortRef.current = null;
    }
  };

  if (!authReady) {
    return (
      <div
        data-mode="mix"
        className="min-h-screen hud-canvas text-slate-400 flex items-center justify-center text-sm"
      >
        Initializing SENTINEL HUD...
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

  const allNavItems: Array<{
    id: TabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'mark2', label: 'Mark-2', icon: Shield },
    { id: 'connections', label: 'Connections', icon: PlugZap },
    { id: 'holo', label: 'Holo 3D', icon: Orbit },
    { id: 'skills', label: 'Skills', icon: Wrench },
    { id: 'agents', label: 'Agents', icon: Bot },
    { id: 'studio', label: 'Studio', icon: Clapperboard },
    { id: 'memory', label: 'Memory', icon: Brain },
    { id: 'ops', label: 'Ops Hub', icon: Cpu },
    { id: 'browser', label: 'Browser', icon: Globe },
    { id: 'evolve', label: 'Evolve', icon: Sparkles },
    { id: 'persona', label: 'Persona', icon: UserRound },
    { id: 'system', label: '184 Map', icon: Layers },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const mobilePrimaryNav: Array<{
    id: TabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'skills', label: 'Skills', icon: Wrench },
    { id: 'agents', label: 'Agents', icon: Bot },
    { id: 'studio', label: 'Studio', icon: Clapperboard },
  ];

  const mobileMoreNav = allNavItems.filter((item) => MORE_TABS.includes(item.id));
  const isMoreTabActive = MORE_TABS.includes(activeTab);

  const tabTitles: Record<TabId, string> = {
    chat: activeAgent ? activeAgent.name : activeConversation?.title || persona.name,
    mark2: 'Mark-2 Command Center',
    connections: 'Connections Manager',
    holo: '3D Holo Playground',
    memory: 'Memory & RAG Vault',
    skills: 'Skills',
    agents: 'Agent Forge',
    studio: 'Creator Studio',
    ops: 'Ops & Autonomy Hub',
    browser: 'Browser & Reader',
    evolve: 'Evolve',
    persona: 'Personality',
    system: '184-Module System Map',
    settings: 'Settings',
  };

  const openRemindersCount = reminders.filter((r) => !r.completed).length;
  const eligibleMemoriesCount = filterMemoriesForModel(memories, memoryRetention).length;
  const enabledSkillsCount = skills.filter((s) => s.enabled).length;

  const activeModelObj = models.find((m) => m.id === persona.preferredModel);
  const activeModelShortLabel = (activeModelObj?.label || persona.preferredModel || 'Gemini')
    .replace(/^Gemini\s+/i, 'GEM ')
    .slice(0, 22);

  const coreHeaderState = isStreaming
    ? 'thinking'
    : speech.isListening
      ? 'listening'
      : speech.isSpeaking
        ? 'speaking'
        : 'idle';

  const coreStatusWord = isStreaming
    ? 'THINKING'
    : speech.isListening
      ? 'LISTENING'
      : speech.isSpeaking
        ? 'SPEAKING'
        : isOnline
          ? 'ONLINE'
          : 'OFFLINE';

  return (
    <div
      data-mode={persona.mode}
      className="h-[100dvh] hud-canvas text-slate-100 flex flex-col lg:grid lg:grid-cols-[288px_1fr] overflow-hidden relative"
    >
      {/* Living Full-Screen Holographic Nebula + Parallax Particle Field */}
      <HoloBackground mode={persona.mode} stressCalm={mood.stressSupportActive} />

      {/* Subtle HUD scanline overlay */}
      <div className="fixed inset-0 hud-scanlines pointer-events-none z-[1]" aria-hidden="true" />

      {/* Animated Mode Color-Morph Flash */}
      {modeMorphing && (
        <div
          className="fixed inset-0 pointer-events-none z-40 mode-morph-flash"
          aria-hidden="true"
        />
      )}

      {/* Desktop Persistent HUD Sidebar (No visible mode names or top switcher) */}
      <aside className="relative z-10 hidden lg:flex flex-col h-full hud-glass border-y-0 border-l-0 p-4 min-h-0">
        <div className="flex items-center justify-between pb-3.5 mb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* 44px Header Frameless Orb — Long-press to open Mode Quick Picker */}
            <CoreLogo
              size={44}
              mode={persona.mode}
              state={coreHeaderState}
              stressCalm={mood.stressSupportActive}
              onLongPress={() => setModePickerOpen(true)}
            />
            <div className="min-w-0">
              <div className="holo-heading text-base font-bold tracking-wider text-white whitespace-nowrap truncate">
                {persona.name}
              </div>
              <div className="text-[10px] font-mono tracking-[0.16em] hud-accent-text">
                {coreStatusWord}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLockApp()}
            aria-label="Sign out and lock"
            title="Sign out and lock"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        {/* Desktop Primary Nav (All 11 Tabs) */}
        <nav
          aria-label="Main navigation"
          className="grid grid-cols-2 gap-1.5 pb-3.5 mb-3 border-b border-white/10"
        >
          {allNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[36px] px-2.5 text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap border ${
                  active
                    ? 'bg-[var(--hud-accent-soft)] border-[var(--hud-border-strong)] text-white'
                    : 'border-transparent text-slate-400 hover:text-white hover:bg-white/6'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${active ? 'hud-accent-text hud-icon-glow' : ''}`}
                />
                <span className="truncate">{item.label}</span>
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
              const target = conversations.find((c) => c.id === id);
              setActiveAgentId(target?.agentId ?? null);
              setActiveConversationId(id);
              setActiveTab('chat');
            }}
            onNewChat={handleNewChat}
            onDelete={(id) => void handleDeleteConversation(id)}
          />
        </div>

        <div className="pt-3 mt-2 border-t border-white/10 space-y-2">
          <PWAInstallButton compact />
          <div className="text-[11px] text-slate-400 font-mono tabular-nums px-1 truncate">
            {memories.length} mem · {knowledgeDocs.length} KB · {enabledSkillsCount} skills
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="relative z-10 flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* Minimal Mobile Top Bar: ONLY 44px Frameless Orb + Tiny Status (No Title Clutter or Mode Switch) */}
        <header className="lg:hidden sticky top-0 z-30 h-[52px] pt-safe px-2 flex items-center justify-between gap-2 shrink-0 bg-black/25 backdrop-blur-md border-b border-[var(--hud-border)]">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open chat history"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-slate-200 hover:text-white shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <CoreLogo
              size={44}
              mode={persona.mode}
              state={coreHeaderState}
              stressCalm={mood.stressSupportActive}
              onLongPress={() => setModePickerOpen(true)}
            />
            {activeTab === 'chat' ? (
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.2em] text-slate-300">
                <span className="w-1.5 h-1.5 rounded-full holo-ticker-dot" />
                <span className="hud-accent-text">{coreStatusWord}</span>
              </div>
            ) : (
              <span className="holo-heading text-xs font-semibold uppercase text-white truncate">
                {tabTitles[activeTab]}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={activeTab === 'chat' ? handleNewChat : () => setActiveTab('chat')}
            aria-label={activeTab === 'chat' ? 'Start new chat' : 'Back to chat'}
            className="min-h-[42px] min-w-[42px] flex items-center justify-center text-slate-200 hover:text-white shrink-0"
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
              mood={mood}
              activeAgent={activeAgent}
              onExitAgent={() => setActiveAgentId(null)}
              isStreaming={isStreaming}
              isOnline={isOnline}
              notice={notice}
              pendingMemories={pendingMemories}
              onApproveMemory={(cand) => void handleApprovePendingMemory(cand)}
              onDismissMemory={handleDismissPendingMemory}
              onDecidePhoneAction={handleDecidePhoneAction}
              onEvaluateMessage={handleEvaluateMessage}
              onDismissNotice={() => setNotice(null)}
              onSendMessage={(text, img) => void handleSendMessage(text, img)}
              onStopStreaming={() => streamAbortRef.current?.abort()}
              onOpenModePicker={() => setModePickerOpen(true)}
              sttSupported={speech.sttSupported}
              ttsSupported={speech.ttsSupported}
              isListening={speech.isListening}
              isSpeaking={speech.isSpeaking}
              speakingMessageId={speech.speakingMessageId}
              speechError={speech.speechError}
              onClearSpeechError={speech.clearSpeechError}
              onToggleListening={speech.toggleListening}
              onSpeakMessage={(text, id) => {
                const leadChar = activeCharacters[0];
                speech.speakText(text, id, {
                  pitch: leadChar?.voicePreset.pitch,
                  speechRate: leadChar?.voicePreset.rate,
                  voiceName: leadChar?.voicePreset.voiceName,
                });
              }}
              onStopSpeaking={speech.stopSpeaking}
              draftText={draftText}
              onDraftChange={setDraftText}
              activeModelShortLabel={activeModelShortLabel}
              goals={goals}
              onAddGoal={handleAddGoal}
              onToggleGoal={handleToggleGoal}
              reminders={reminders}
              openRemindersCount={openRemindersCount}
              notesCount={notes.length}
              knowledgeDocsCount={knowledgeDocs.length}
              activeMemoriesCount={eligibleMemoriesCount}
              enabledSkillsCount={enabledSkillsCount}
              excludedCategories={memoryRetention.excludedCategories}
              limitProof={limitProof}
              visionAllowed={policyMap.vision_upload !== 'deny'}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'mark2' && (
            <Mark2CommandCenter
              sessionToken={sessionToken}
              isOnline={isOnline}
              models={models}
              agents={agents}
              memoriesCount={memories.length}
              knowledgeDocsCount={knowledgeDocs.length}
              enabledSkillsCount={enabledSkillsCount}
              openRemindersCount={openRemindersCount}
              activityLog={activityLog}
              videoProvider={videoProvider}
              ttsProvider={ttsProvider}
              onChatWithAgent={handleChatWithAgent}
              onOpenSettingsTab={(sub) => {
                setSettingsSubTab(sub);
                setActiveTab('settings');
              }}
              onOpenOpsTab={() => setActiveTab('ops')}
              onLockApp={handleLockApp}
              onRevokeAllSessions={handleRevokeAllSessions}
              onLogActivity={(title, details, status) =>
                appendActivityLog({ kind: 'system', title, details, status })
              }
            />
          )}

          {activeTab === 'connections' && (
            <ConnectionsView
              sessionToken={sessionToken}
              isOnline={isOnline}
              onLogActivity={(title, details, status) =>
                appendActivityLog({ kind: 'system', title, details, status })
              }
            />
          )}

          {activeTab === 'holo' && (
            <HoloPlaygroundView sessionToken={sessionToken} isOnline={isOnline} />
          )}

          {activeTab === 'memory' && (
            <MemoryView
              memories={memories}
              notes={notes}
              reminders={reminders}
              knowledgeDocs={knowledgeDocs}
              knowledgeGraph={knowledgeGraph}
              episodicSummaries={episodicSummaries}
              memoryRetention={memoryRetention}
              storageLabel={storageLabel}
              memoryAutoSave={persona.memoryAutoSave}
              isOnline={isOnline}
              onAddMemory={(content, cat) => handleAddMemory(content, cat, 'manual')}
              onUpdateMemory={handleUpdateMemory}
              onDeleteMemory={handleDeleteMemory}
              onAddNote={(title, body) =>
                setNotes((prev) => [
                  {
                    id: makeSafeId('note'),
                    title,
                    body,
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                  },
                  ...prev,
                ])
              }
              onDeleteNote={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
              onAddReminder={(text, dueLabel) =>
                setReminders((prev) => [
                  {
                    id: makeSafeId('rem'),
                    text,
                    dueLabel,
                    completed: false,
                    createdAt: Date.now(),
                  },
                  ...prev,
                ])
              }
              onToggleReminder={(id) =>
                setReminders((prev) =>
                  prev.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r))
                )
              }
              onDeleteReminder={(id) => setReminders((prev) => prev.filter((r) => r.id !== id))}
              onAddKnowledgeDoc={handleAddKnowledgeDoc}
              onDeleteKnowledgeDoc={(id) =>
                setKnowledgeDocs((prev) => prev.filter((d) => d.id !== id))
              }
              onRebuildKnowledgeGraph={handleRebuildKnowledgeGraph}
              onSummarizeActiveChat={handleSummarizeActiveChat}
              onDeleteEpisodicSummary={(id) =>
                setEpisodicSummaries((prev) => prev.filter((e) => e.id !== id))
              }
              onConsolidateMemories={handleConsolidateMemories}
              onPruneExpired={handlePruneExpired}
              onUpdateMemoryRetention={setMemoryRetention}
              onExportData={handleExportData}
              onImportData={handleImportData}
            />
          )}

          {activeTab === 'skills' && (
            <SkillsView
              skills={skills}
              recentUserMessages={conversations
                .flatMap((c) => c.messages)
                .filter((m) => m.role === 'user')
                .slice(-15)
                .map((m) => m.content)}
              sessionToken={sessionToken}
              isOnline={isOnline}
              onSaveSkill={handleSaveSkill}
              onToggleSkill={handleToggleSkill}
              onDeleteSkill={handleDeleteSkill}
              onImportSkills={handleImportSkills}
            />
          )}

          {activeTab === 'agents' && (
            <AgentsView
              agents={agents}
              activeAgentId={activeAgentId}
              skills={skills}
              persona={persona}
              sessionToken={sessionToken}
              isOnline={isOnline}
              onSaveAgent={handleSaveAgent}
              onDeleteAgent={handleDeleteAgent}
              onChatWithAgent={handleChatWithAgent}
              onReturnToSentinel={() => {
                setActiveAgentId(null);
                setActiveTab('chat');
              }}
            />
          )}

          {activeTab === 'studio' && (
            <StudioView
              mode={persona.mode}
              sessionToken={sessionToken}
              isOnline={isOnline}
              videoProvider={videoProvider}
              onLogActivity={appendActivityLog}
              onOpenVideoSettings={() => {
                setSettingsSubTab('video');
                setActiveTab('settings');
              }}
            />
          )}

          {activeTab === 'ops' && (
            <OpsHubView
              initialSubTab={opsSubTab}
              sessionToken={sessionToken}
              policyMap={policyMap}
              limitProof={limitProof}
              androidOptIn={androidOptIn}
              snapshots={snapshots}
              evaluations={evaluations}
              openRemindersCount={openRemindersCount}
              notesCount={notes.length}
              onUpdatePolicy={setPolicyMap}
              onUpdateLimitProof={setLimitProof}
              onUpdateAndroidOptIn={setAndroidOptIn}
              onCreateSnapshot={handleCreateSnapshot}
              onRestoreSnapshot={handleRestoreSnapshot}
              onDeleteSnapshot={(id) => setSnapshots((prev) => prev.filter((s) => s.id !== id))}
              onLogActivity={(title, details, status) =>
                appendActivityLog({ kind: 'system', title, details, status })
              }
            />
          )}

          {activeTab === 'browser' && (
            <BrowserView sessionToken={sessionToken} isOnline={isOnline} />
          )}

          {activeTab === 'evolve' && (
            <EvolveView sessionToken={sessionToken} isOnline={isOnline} />
          )}

          {activeTab === 'persona' && (
            <PersonaView
              persona={persona}
              mood={mood}
              promptVersions={promptVersions}
              onSavePersona={handleSavePersona}
              onResetMood={handleResetMood}
              customCharacters={customCharacters}
              activeCharacterIds={activeCharacterIds}
              onSaveCustomCharacters={handleSaveCustomCharacters}
              onChangeActiveCharacterIds={handleChangeActiveCharacterIds}
              onPreviewCharacterVoice={(character) =>
                speech.speakText(
                  `Hey, I'm ${character.name}. Ready to keep things interesting?`,
                  `char_preview_${character.id}`,
                  {
                    forceSystemVoice: true,
                    pitch: character.voicePreset.pitch,
                    speechRate: character.voicePreset.rate,
                    voiceName: character.voicePreset.voiceName,
                  }
                )
              }
            />
          )}

          {activeTab === 'system' && <SystemMapView />}

          {activeTab === 'settings' && (
            <SettingsView
              initialSubTab={settingsSubTab}
              persona={persona}
              models={models}
              providerDiagnostics={providerDiagnostics}
              recommendedDefaultModelId={recommendedDefaultModelId}
              lastDiscoveryAt={lastDiscoveryAt}
              modelsLoading={modelsLoading}
              videoProvider={videoProvider}
              ttsProvider={ttsProvider}
              voiceClips={voiceClips}
              activityLog={activityLog}
              sessionToken={sessionToken}
              availableVoices={speech.availableVoices}
              ttsSupported={speech.ttsSupported}
              isSpeaking={speech.isSpeaking}
              speakingMessageId={speech.speakingMessageId}
              firebaseConfigured={isFirebaseConfigured}
              firebaseUserEmail={firebaseUser?.email ?? null}
              firebaseSyncStatus={firebaseSyncStatus}
              onUpdatePersona={handleSavePersona}
              onModelsUpdated={setModels}
              onVideoProviderUpdated={setVideoProvider}
              onTtsProviderUpdated={setTtsProvider}
              onVoiceClipsChanged={setVoiceClips}
              onRefreshModels={refreshServerModels}
              onClearActivityLog={() => setActivityLog([])}
              onTestVoice={() => handlePreviewModeVoice(persona.mode)}
              onPreviewModeVoice={handlePreviewModeVoice}
              onTestCustomTts={handleTestCustomTts}
              onPlayClip={(clipId) => speech.playVoiceClip(clipId)}
              onStopSpeaking={speech.stopSpeaking}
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

        {/* Floating Translucent Glass Mobile Bottom Nav Bar with Glowing Icons */}
        <div className="lg:hidden sticky bottom-0 z-30 px-2.5 pb-safe pt-1 shrink-0 pointer-events-none">
          <nav
            aria-label="Mobile navigation"
            className="holo-nav-float pointer-events-auto grid grid-cols-5 h-[56px]"
          >
            {mobilePrimaryNav.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id && !moreSheetOpen;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    try {
                      navigator.vibrate?.(8);
                    } catch {
                      // Ignore
                    }
                    setMoreSheetOpen(false);
                    setActiveTab(item.id);
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-all ${
                    active ? 'hud-accent-text' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className={`w-5 h-5 ${active ? 'hud-icon-glow scale-105' : ''}`} />
                  <span className="text-[10px] font-mono uppercase tracking-wider whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                try {
                  navigator.vibrate?.(8);
                } catch {
                  // Ignore
                }
                setMoreSheetOpen((v) => !v);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-all ${
                isMoreTabActive || moreSheetOpen
                  ? 'hud-accent-text'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MoreHorizontal
                className={`w-5 h-5 ${isMoreTabActive || moreSheetOpen ? 'hud-icon-glow' : ''}`}
              />
              <span className="text-[10px] font-mono uppercase tracking-wider whitespace-nowrap">
                More
              </span>
            </button>
          </nav>
        </div>
      </div>

      {/* Mobile "More" Holo Bottom Sheet */}
      {moreSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/65 backdrop-blur-sm flex items-end p-2.5"
          onClick={() => setMoreSheetOpen(false)}
        >
          <div
            className="w-full holo-panel-elevated p-5 pb-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="holo-heading text-xs uppercase text-slate-300">
                System Modules
              </span>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                aria-label="Close menu"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {mobileMoreNav.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      try {
                        navigator.vibrate?.(8);
                      } catch {
                        // Ignore
                      }
                      if (item.id === 'settings') setSettingsSubTab('general');
                      setActiveTab(item.id);
                      setMoreSheetOpen(false);
                    }}
                    className={`min-h-[48px] px-3.5 border flex items-center gap-2.5 text-sm font-semibold transition-all ${
                      active
                        ? 'bg-[var(--hud-accent-soft)] border-[var(--hud-border-strong)] text-white'
                        : 'border-white/10 bg-black/40 text-slate-200 hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'hud-accent-text hud-icon-glow' : 'text-slate-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Quick Mode Picker Modal (Long-press any Orb) */}
      <ModeQuickPicker
        open={modePickerOpen}
        currentMode={persona.mode}
        onSelectMode={handleChangeMode}
        onPreviewVoice={handlePreviewModeVoice}
        onClose={() => setModePickerOpen(false)}
      />

      {/* Mobile Slide-Over Chat History Drawer */}
      <HistoryDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        conversations={conversations}
        activeId={activeConversationId}
        onSelect={(id) => {
          const target = conversations.find((c) => c.id === id);
          setActiveAgentId(target?.agentId ?? null);
          setActiveConversationId(id);
          setActiveTab('chat');
        }}
        onNewChat={handleNewChat}
        onDelete={(id) => void handleDeleteConversation(id)}
      />
    </div>
  );
}
