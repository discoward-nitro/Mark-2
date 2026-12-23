import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Bell,
  BookmarkPlus,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  Eye,
  ImagePlus,
  ListChecks,
  Mic,
  MicOff,
  Plus,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Square,
  Target,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import type { CustomAgent } from '../../shared/agents';
import type { MoodState } from '../../shared/mood';
import { detectCharacterExpression, EXPRESSION_META } from '../../shared/characters';
import type { AssistantMode, PersonaConfig } from '../../shared/persona';
import { PHONE_ACTION_LABELS, type ProposedPhoneAction } from '../../shared/phoneActions';
import type { ChatMessage, MemoryCategory } from '../../shared/phases';
import type { LimitProofConfig } from '../../shared/policy';
import { TOOL_META, type ReminderItem, type ToolName } from '../../shared/tools';
import type { GoalItem } from '../../shared/workflows';
import { isAndroidNativeBridgeAvailable } from '../lib/phoneBridge';
import { CoreLogo, type CoreActivityState } from './CoreLogo';
import { MoodReadout } from './MoodReadout';
import { SafeMarkdown } from './SafeMarkdown';

export interface PendingMemoryCandidate {
  id: string;
  content: string;
  category: MemoryCategory;
}

export interface AttachedChatImage {
  name: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  base64: string;
  previewUrl: string;
}

interface ChatViewProps {
  messages: ChatMessage[];
  persona: PersonaConfig;
  mood: MoodState;
  activeAgent: CustomAgent | null;
  onExitAgent: () => void;
  isStreaming: boolean;
  isOnline: boolean;
  notice: { tone: 'info' | 'warn'; text: string } | null;
  pendingMemories: PendingMemoryCandidate[];
  onApproveMemory: (candidate: PendingMemoryCandidate) => void;
  onDismissMemory: (id: string) => void;
  onDecidePhoneAction: (messageId: string, action: ProposedPhoneAction, approved: boolean) => void;
  onEvaluateMessage: (messageId: string, thumb: 'up' | 'down', modelUsed?: string) => void;
  onDismissNotice: () => void;
  onSendMessage: (text: string, image?: AttachedChatImage | null) => void;
  onStopStreaming: () => void;
  onOpenModePicker: () => void;
  sttSupported: boolean;
  ttsSupported: boolean;
  isListening: boolean;
  isSpeaking: boolean;
  speakingMessageId: string | null;
  speechError: string | null;
  onClearSpeechError: () => void;
  onToggleListening: () => void;
  onSpeakMessage: (text: string, id: string) => void;
  onStopSpeaking: () => void;
  draftText: string;
  onDraftChange: (value: string) => void;
  // Telemetry & Swipeable Holo Rails data
  activeModelShortLabel: string;
  goals: GoalItem[];
  onAddGoal: (title: string) => void;
  onToggleGoal: (id: string) => void;
  reminders: ReminderItem[];
  openRemindersCount: number;
  notesCount: number;
  knowledgeDocsCount: number;
  activeMemoriesCount: number;
  enabledSkillsCount: number;
  excludedCategories: string[];
  limitProof: LimitProofConfig;
  visionAllowed: boolean;
  onNavigateTab: (tab: 'memory' | 'ops' | 'skills') => void;
}

const STARTER_PROMPTS_BY_MODE: Record<AssistantMode, string[]> = {
  mix: [
    'Research the latest free open-source video editing tools and compare them.',
    'Calculate (1850 * 0.18) + 420 and add a reminder to review my budget tonight.',
    'Write a 45-second YouTube Shorts script about building a personal AI assistant.',
  ],
  jarvis: [
    'What is the current date and time, and what are my saved notes?',
    'Research how Progressive Web Apps work offline with clickable sources.',
    'Draft a WhatsApp message to my friend asking if they are free for coffee.',
  ],
  ultron: [
    'Critique my bad habit of staying up past 2 AM—be brutally honest.',
    'Research why humans procrastinate and give me a no-excuses action plan.',
    'Calculate how many hours I waste per year if I scroll 3.5 hours every day.',
  ],
};

function hapticTap(ms = 8): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Ignore on desktop / unsupported browsers
  }
}

function formatMsgTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatClock(now: Date): string {
  return now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatShortDate(now: Date): string {
  return now
    .toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
    .toUpperCase();
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  persona,
  mood,
  activeAgent,
  onExitAgent,
  isStreaming,
  isOnline,
  notice,
  pendingMemories,
  onApproveMemory,
  onDismissMemory,
  onDecidePhoneAction,
  onEvaluateMessage,
  onDismissNotice,
  onSendMessage,
  onStopStreaming,
  onOpenModePicker,
  sttSupported,
  ttsSupported,
  isListening,
  isSpeaking,
  speakingMessageId,
  speechError,
  onClearSpeechError,
  onToggleListening,
  onSpeakMessage,
  onStopSpeaking,
  draftText,
  onDraftChange,
  activeModelShortLabel,
  goals,
  onAddGoal,
  onToggleGoal,
  reminders,
  openRemindersCount,
  notesCount,
  knowledgeDocsCount,
  activeMemoriesCount,
  enabledSkillsCount,
  excludedCategories,
  limitProof,
  visionAllowed,
  onNavigateTab,
}) => {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);

  const [now, setNow] = useState(() => new Date());
  const [sheetExpanded, setSheetExpanded] = useState(() => messages.length > 0);
  const [composerFocused, setComposerFocused] = useState(false);
  const [hudInspector, setHudInspector] = useState<'none' | 'mood' | 'privacy'>('none');
  const [attachedImage, setAttachedImage] = useState<AttachedChatImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [addingGoal, setAddingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');

  // Hero orb >= 60% of viewport width (cleanly scaled on desktop & tall phones)
  const [heroSize, setHeroSize] = useState(() => {
    if (typeof window === 'undefined') return 260;
    const byWidth = window.innerWidth * 0.66;
    const byHeight = window.innerHeight * 0.38;
    return Math.round(Math.min(Math.max(Math.min(byWidth, byHeight), 215), 350));
  });

  useEffect(() => {
    const onResize = () => {
      const byWidth = window.innerWidth * 0.66;
      const byHeight = window.innerHeight * 0.38;
      setHeroSize(Math.round(Math.min(Math.max(Math.min(byWidth, byHeight), 215), 350)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Live HUD clock tick (1s)
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-open sheet when a chat starts or streams; collapse neatly when starting a fresh chat
  const prevMsgLenRef = useRef(messages.length);
  useEffect(() => {
    if (messages.length > 0 && prevMsgLenRef.current === 0) {
      setSheetExpanded(true);
    } else if (messages.length === 0 && prevMsgLenRef.current > 0) {
      setSheetExpanded(false);
    }
    prevMsgLenRef.current = messages.length;
  }, [messages.length]);

  const hasMessages = messages.length > 0;
  const androidBridgeReady = isAndroidNativeBridgeAvailable();

  const coreState: CoreActivityState = isSpeaking
    ? 'speaking'
    : isListening
      ? 'listening'
      : isStreaming
        ? 'thinking'
        : 'idle';

  useEffect(() => {
    if (sheetExpanded) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [
    sheetExpanded,
    messages.length,
    isStreaming,
    messages[messages.length - 1]?.content,
    pendingMemories.length,
  ]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draftText]);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImageError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validMimes = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!validMimes.has(file.type)) {
      setImageError('Please select a PNG, JPEG, or WebP photo/screenshot.');
      return;
    }
    if (file.size > 3.5 * 1024 * 1024) {
      setImageError('Image is larger than 3.5 MB. Please choose a smaller photo or screenshot.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      if (comma < 0) return;
      const base64 = dataUrl.slice(comma + 1);
      setAttachedImage({
        name: file.name.slice(0, 60),
        mimeType: file.type as AttachedChatImage['mimeType'],
        base64,
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned =
      draftText.trim() || (attachedImage ? 'Analyze this image and tell me what you see.' : '');
    if (!cleaned || isStreaming || !isOnline) return;
    hapticTap(10);
    setSheetExpanded(true);
    onSendMessage(cleaned, attachedImage);
    onDraftChange('');
    setAttachedImage(null);
    setImageError(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleSheetPointerDown = (e: React.PointerEvent) => {
    dragStartYRef.current = e.clientY;
  };

  const handleSheetPointerUp = (e: React.PointerEvent) => {
    if (dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    if (dy < -24) {
      hapticTap(8);
      setSheetExpanded(true);
    } else if (dy > 24) {
      hapticTap(8);
      setSheetExpanded(false);
    }
  };

  const handleGoalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = goalDraft.trim();
    if (!trimmed) return;
    hapticTap(8);
    onAddGoal(trimmed);
    setGoalDraft('');
    setAddingGoal(false);
  };

  const starterPrompts = STARTER_PROMPTS_BY_MODE[persona.mode];
  const activePending = pendingMemories[0] ?? null;

  const activeGoals = goals.filter((g) => g.status !== 'completed');
  const completedGoalsCount = goals.length - activeGoals.length;
  const topGoal = activeGoals[0] ?? goals[0] ?? null;
  const nextReminder = reminders.find((r) => !r.completed) ?? null;

  const statusTickerText = isSpeaking
    ? 'VOICE SYNTHESIS ACTIVE · TAP CORE TO STOP'
    : isListening
      ? 'AUDIO RECEPTOR LIVE · SPEAK COMMAND'
      : isStreaming
        ? 'NEURAL ENGINE COMPUTING · STREAMING FEED'
        : !isOnline
          ? 'OFFLINE VAULT MODE · LOCAL MEMORY & BM25 READY'
          : `CORE NOMINAL · ${enabledSkillsCount} SKILLS ARMED · ${activeMemoriesCount} MEMORIES INDEXED`;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* ================= LAYER 1: FULL-SCREEN HOLOGRAPHIC COMMAND SCENE ================= */}
      <div className="flex-1 min-h-0 flex flex-col justify-between px-3 sm:px-6 pt-1.5 pb-2 overflow-hidden">
        {/* Top Monospace Telemetry Readouts + Slim Status Ticker */}
        <div className="max-w-3xl w-full mx-auto space-y-1.5 shrink-0 z-10">
          <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-mono tracking-wider uppercase text-slate-400">
            {/* Left Telemetry: Link + Model */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isOnline ? 'holo-ticker-dot' : 'bg-rose-500'
                  }`}
                />
                <span className={isOnline ? 'hud-accent-text' : 'text-rose-300'}>
                  {isOnline ? 'ONLINE' : 'OFFLINE'}
                </span>
              </span>
              <span className="text-white/20">|</span>
              <span className="truncate text-slate-300 max-w-[115px] sm:max-w-[180px]">
                {activeModelShortLabel}
              </span>
            </div>

            {/* Center Telemetry: Clock */}
            <div className="hidden sm:flex items-center gap-2 text-slate-200 tabular-nums shrink-0">
              <span className="hud-accent-text font-semibold">{formatClock(now)}</span>
              <span className="text-slate-500">{formatShortDate(now)}</span>
            </div>

            {/* Right Telemetry: Mood & Privacy Inspector Toggles */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  hapticTap(6);
                  setHudInspector((prev) => (prev === 'mood' ? 'none' : 'mood'));
                }}
                className={`px-2 py-1 border text-[10px] uppercase tracking-wider transition-colors ${
                  hudInspector === 'mood'
                    ? 'border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white'
                    : 'border-white/10 bg-black/30 text-slate-300 hover:text-white'
                }`}
                title="Inspect core mood"
              >
                MOOD: <span className="hud-accent-text">{mood.dominantMood}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  hapticTap(6);
                  setHudInspector((prev) => (prev === 'privacy' ? 'none' : 'privacy'));
                }}
                aria-label="Inspect privacy payload"
                title="Privacy Payload Inspector"
                className={`w-7 h-7 border flex items-center justify-center transition-colors ${
                  hudInspector === 'privacy'
                    ? 'border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white'
                    : 'border-white/10 bg-black/30 text-slate-300 hover:text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Mobile Clock + Slim Status Ticker */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 border-y border-[var(--hud-border)] bg-black/25 backdrop-blur-sm text-[10px] font-mono tracking-[0.14em] text-slate-300">
            <div className="flex items-center gap-2 min-w-0 truncate">
              <span className="w-1.5 h-1.5 rounded-full holo-ticker-dot shrink-0" />
              <span className="truncate">{statusTickerText}</span>
            </div>
            <span className="sm:hidden tabular-nums hud-accent-text shrink-0">
              {formatClock(now)}
            </span>
          </div>

          {/* Active Custom Agent Return Strip */}
          {activeAgent && (
            <div className="holo-panel px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Bot className="w-3.5 h-3.5 hud-accent-text shrink-0" />
                <span className="font-mono uppercase tracking-wider text-slate-200 truncate">
                  AGENT ACTIVE · {activeAgent.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  hapticTap(8);
                  onExitAgent();
                }}
                className="text-[11px] font-mono uppercase hud-accent-text hover:underline shrink-0"
              >
                Return to Core
              </button>
            </div>
          )}

          {/* Optional Floating Inspector Popover (Hidden by default) */}
          {hudInspector === 'mood' && (
            <div className="holo-panel-elevated p-3">
              <MoodReadout mood={mood} mode={persona.mode} compact />
            </div>
          )}

          {hudInspector === 'privacy' && (
            <div className="holo-panel-elevated p-3 text-xs text-slate-300 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs uppercase tracking-wider text-white">
                  Privacy Payload Inspector
                </span>
                <span className="font-mono text-[10px] hud-accent-text">ZERO SECRETS SENT</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-mono">
                <div className="bg-black/45 border border-white/8 px-2 py-1.5">
                  MEM: <span className="text-white">{activeMemoriesCount}</span>
                </div>
                <div className="bg-black/45 border border-white/8 px-2 py-1.5">
                  KB: <span className="text-white">{knowledgeDocsCount}</span>
                </div>
                <div className="bg-black/45 border border-white/8 px-2 py-1.5">
                  LIMIT-PROOF: <span className="text-white">{limitProof.enabled ? 'ON' : 'OFF'}</span>
                </div>
                <div className="bg-black/45 border border-white/8 px-2 py-1.5 truncate">
                  EXCL:{' '}
                  <span className="text-white">
                    {excludedCategories.length > 0 ? excludedCategories.join(',') : 'NONE'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Centerpiece: Big Free-Floating Frameless 3D Particle Sphere */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center relative select-none">
          <div
            onClick={() => {
              if (isSpeaking) {
                hapticTap(8);
                onStopSpeaking();
              }
            }}
            className="flex items-center justify-center"
          >
            <CoreLogo
              mode={persona.mode}
              state={coreState}
              size={heroSize}
              stressCalm={mood.stressSupportActive}
              onLongPress={() => {
                hapticTap(16);
                onOpenModePicker();
              }}
              label="SENTINEL Neural Core — Long-press to shift mode"
            />
          </div>
          {isSpeaking && (
            <button
              type="button"
              onClick={() => {
                hapticTap(8);
                onStopSpeaking();
              }}
              className="mt-1 px-3 py-1 holo-panel text-[11px] font-mono uppercase tracking-widest hud-accent-text flex items-center gap-1.5"
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>Tap to mute voice</span>
            </button>
          )}
        </div>

        {/* Swipeable Holo Card Rails Under the Orb (Goals, Tasks, Reminders, Memory) */}
        <div className="max-w-3xl w-full mx-auto shrink-0 z-10 pb-1">
          <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar py-1">
            {/* Rail Card 1: GOALS */}
            <div className="holo-panel snap-start shrink-0 w-[212px] sm:w-[224px] p-3 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 hud-accent-text" />
                  <span className="hud-label text-[11px] font-semibold text-white">Goals</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap(6);
                    setAddingGoal((v) => !v);
                  }}
                  aria-label="Add goal"
                  className="w-6 h-6 border border-white/12 bg-white/5 hover:bg-white/12 flex items-center justify-center text-slate-200"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {addingGoal ? (
                <form onSubmit={handleGoalSubmit} className="flex items-center gap-1">
                  <input
                    type="text"
                    value={goalDraft}
                    onChange={(e) => setGoalDraft(e.target.value)}
                    placeholder="New goal..."
                    autoFocus
                    maxLength={80}
                    className="flex-1 min-w-0 bg-black/55 border border-[var(--hud-border-strong)] px-2 py-1 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 hud-accent-btn text-[10px] font-mono uppercase"
                  >
                    Add
                  </button>
                </form>
              ) : topGoal ? (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap(8);
                    onToggleGoal(topGoal.id);
                  }}
                  className="text-left space-y-1.5"
                >
                  <div className="text-xs text-slate-100 truncate">
                    {topGoal.status === 'completed' ? '✓ ' : '▸ '}
                    {topGoal.title}
                  </div>
                  <div className="h-1 w-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${
                          goals.length > 0
                            ? Math.max(12, Math.round((completedGoalsCount / goals.length) * 100))
                            : 0
                        }%`,
                        backgroundColor: 'var(--hud-accent)',
                      }}
                    />
                  </div>
                  <div className="text-[10px] font-mono text-slate-400">
                    {activeGoals.length} active · {completedGoalsCount} done
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap(6);
                    setAddingGoal(true);
                  }}
                  className="text-left text-xs text-slate-400 hover:text-slate-200"
                >
                  Tap + to pin your primary mission goal.
                </button>
              )}
            </div>

            {/* Rail Card 2: TASKS & OPS */}
            <button
              type="button"
              onClick={() => {
                hapticTap(8);
                onNavigateTab('ops');
              }}
              className="holo-panel snap-start shrink-0 w-[188px] sm:w-[200px] p-3 text-left flex flex-col justify-between gap-2 hover:border-[var(--hud-border-strong)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 hud-accent-text" />
                  <span className="hud-label text-[11px] font-semibold text-white">Tasks</span>
                </div>
                <span className="text-[10px] font-mono hud-accent-text">{notesCount} NOTES</span>
              </div>
              <div className="space-y-0.5">
                <div className="text-xs text-slate-200 truncate">
                  {enabledSkillsCount} active skills armed
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  Open Ops &amp; Scheduler →
                </div>
              </div>
            </button>

            {/* Rail Card 3: REMINDERS */}
            <button
              type="button"
              onClick={() => {
                hapticTap(8);
                onNavigateTab('memory');
              }}
              className="holo-panel snap-start shrink-0 w-[204px] sm:w-[216px] p-3 text-left flex flex-col justify-between gap-2 hover:border-[var(--hud-border-strong)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 hud-accent-text" />
                  <span className="hud-label text-[11px] font-semibold text-white">Reminders</span>
                </div>
                <span className="text-[10px] font-mono hud-accent-text tabular-nums">
                  {openRemindersCount} OPEN
                </span>
              </div>
              <div className="space-y-0.5">
                <div className="text-xs text-slate-200 truncate">
                  {nextReminder ? nextReminder.text : 'No pending reminders'}
                </div>
                <div className="text-[10px] font-mono text-slate-400 truncate">
                  {nextReminder?.dueLabel || 'Ask SENTINEL to set one'}
                </div>
              </div>
            </button>

            {/* Rail Card 4: MEMORY VAULT */}
            <button
              type="button"
              onClick={() => {
                hapticTap(8);
                onNavigateTab('memory');
              }}
              className="holo-panel snap-start shrink-0 w-[194px] sm:w-[208px] p-3 text-left flex flex-col justify-between gap-2 hover:border-[var(--hud-border-strong)]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Brain className="w-3.5 h-3.5 hud-accent-text" />
                  <span className="hud-label text-[11px] font-semibold text-white">Memory</span>
                </div>
                <span className="text-[10px] font-mono hud-accent-text tabular-nums">
                  {activeMemoriesCount}
                </span>
              </div>
              <div className="space-y-0.5">
                <div className="text-xs text-slate-200 truncate">
                  {knowledgeDocsCount} RAG knowledge doc{knowledgeDocsCount === 1 ? '' : 's'}
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  Vault &amp; Graph online →
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* ================= LAYER 2: PULL-UP HOLO CHAT SHEET ================= */}
      <section
        aria-label="Holographic communication sheet"
        className={`holo-sheet z-20 flex flex-col shrink-0 ${
          sheetExpanded
            ? 'absolute inset-x-0 bottom-0 h-[82%] sm:h-[84%]'
            : 'relative w-full'
        }`}
      >
        {/* Glowing Sheet Drag / Toggle Handle */}
        <button
          type="button"
          onPointerDown={handleSheetPointerDown}
          onPointerUp={handleSheetPointerUp}
          onClick={() => {
            hapticTap(8);
            setSheetExpanded((prev) => !prev);
          }}
          className="w-full px-4 pt-2 pb-1.5 flex flex-col items-center gap-1 select-none cursor-pointer shrink-0 group"
          aria-expanded={sheetExpanded}
          aria-label={sheetExpanded ? 'Collapse chat sheet to reveal orb' : 'Expand chat sheet'}
        >
          <span
            className="w-12 h-1 rounded-full transition-all group-hover:w-16"
            style={{
              backgroundColor: 'var(--hud-accent)',
              boxShadow: '0 0 12px var(--hud-accent-glow)',
            }}
          />
          <div className="w-full max-w-3xl mx-auto flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.18em] text-slate-400">
            <span className="flex items-center gap-1.5">
              {sheetExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 hud-accent-text" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 hud-accent-text" />
              )}
              <span>
                {sheetExpanded
                  ? 'COLLAPSE TO CORE'
                  : hasMessages
                    ? `COMMS FEED · ${messages.length} MSG`
                    : 'PULL UP COMMS SHEET'}
              </span>
            </span>
            <span className="hud-accent-text">
              {isStreaming ? 'STREAMING' : hasMessages ? 'LIVE' : 'STANDBY'}
            </span>
          </div>
        </button>

        {/* Scrollable Open-Text Holographic Feed (Visible when Expanded) */}
        {sheetExpanded && (
          <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-2">
            <div className="max-w-3xl mx-auto space-y-4 pb-3">
              {!hasMessages ? (
                <div className="py-4 space-y-3">
                  <div className="text-center space-y-1">
                    <div className="holo-heading text-xs uppercase text-white">
                      Quick Command Uplinks
                    </div>
                    <p className="text-xs text-slate-400">
                      Tap a prompt or speak below. Long-press the orb anytime to shift core mode.
                    </p>
                  </div>

                  {(openRemindersCount > 0 || notesCount > 0 || knowledgeDocsCount > 0) && (
                    <div className="holo-panel px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Sparkles className="w-4 h-4 hud-accent-text shrink-0" />
                        <span className="text-slate-200 truncate font-mono text-[11px]">
                          {openRemindersCount} reminder{openRemindersCount === 1 ? '' : 's'} ·{' '}
                          {notesCount} note{notesCount === 1 ? '' : 's'} · {knowledgeDocsCount} KB
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => {
                          hapticTap(8);
                          onSendMessage(
                            'Give me a short, sharp daily briefing based on my open reminders and notes.'
                          );
                        }}
                        className="hud-accent-text hover:underline font-mono text-[11px] uppercase shrink-0 disabled:opacity-40"
                      >
                        Brief me
                      </button>
                    </div>
                  )}

                  <div className="grid gap-2">
                    {starterPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={!isOnline}
                        onClick={() => {
                          hapticTap(8);
                          onSendMessage(prompt);
                        }}
                        className="holo-panel w-full min-h-[44px] text-left px-4 py-2.5 text-sm text-slate-100 hover:border-[var(--hud-border-strong)] disabled:opacity-50"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  const isLast = idx === messages.length - 1;
                  const isActivelyStreaming = !isUser && isLast && isStreaming;
                  const isThisSpeaking = speakingMessageId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-2.5 sm:gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && (
                        <div className="mt-0.5 shrink-0">
                          {/* 32px frameless chat avatar */}
                          <CoreLogo
                            mode={persona.mode}
                            state={isActivelyStreaming ? 'thinking' : isThisSpeaking ? 'speaking' : 'idle'}
                            size={32}
                            stressCalm={mood.stressSupportActive}
                            onLongPress={() => {
                              hapticTap(14);
                              onOpenModePicker();
                            }}
                          />
                        </div>
                      )}

                      <div
                        className={`max-w-[90%] sm:max-w-[85%] space-y-1.5 ${
                          isUser ? 'items-end' : 'items-start flex-1'
                        }`}
                      >
                        {/* Open-Text Line with Thin Glowing Accent Bar (No Boxed Bubbles) */}
                        <div className={isUser ? 'holo-msg-user' : 'holo-msg-assistant space-y-2.5'}>
                          {!isUser && (
                            <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span className="font-semibold hud-accent-text truncate">
                                  {msg.agentName || persona.name}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{formatMsgTime(msg.createdAt)}</span>
                                {msg.modelUsed && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate text-slate-500">{msg.modelUsed}</span>
                                  </>
                                )}
                                {msg.content && (() => {
                                  const expr = detectCharacterExpression(msg.content);
                                  if (expr === 'neutral') return null;
                                  const em = EXPRESSION_META[expr];
                                  return (
                                    <span
                                      className={`px-1.5 py-0.5 rounded border text-[9px] font-mono uppercase tracking-wider leading-none ${em.motionClass}`}
                                      style={{ borderColor: `${em.colorHex}66`, color: em.colorHex, backgroundColor: `${em.colorHex}14` }}
                                    >
                                      {em.label}
                                    </span>
                                  );
                                })()}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {msg.content && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        hapticTap(6);
                                        onEvaluateMessage(msg.id, 'up', msg.modelUsed);
                                      }}
                                      aria-label="Helpful reply"
                                      className={`w-7 h-7 border flex items-center justify-center transition-colors ${
                                        msg.evaluation === 'up'
                                          ? 'border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] hud-accent-text'
                                          : 'border-white/10 bg-black/30 hover:bg-white/10 text-slate-400'
                                      }`}
                                    >
                                      <ThumbsUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        hapticTap(6);
                                        onEvaluateMessage(msg.id, 'down', msg.modelUsed);
                                      }}
                                      aria-label="Needs improvement"
                                      className={`w-7 h-7 border flex items-center justify-center transition-colors ${
                                        msg.evaluation === 'down'
                                          ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                                          : 'border-white/10 bg-black/30 hover:bg-white/10 text-slate-400'
                                      }`}
                                    >
                                      <ThumbsDown className="w-3 h-3" />
                                    </button>
                                  </>
                                )}

                                {ttsSupported && msg.content && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      hapticTap(6);
                                      onSpeakMessage(msg.content, msg.id);
                                    }}
                                    aria-label={isThisSpeaking ? 'Stop reading reply' : 'Read reply aloud'}
                                    className={`h-7 px-2 border text-[10px] font-mono inline-flex items-center gap-1 shrink-0 transition-colors ${
                                      isThisSpeaking
                                        ? 'border-red-400/50 bg-red-500/20 text-red-200'
                                        : 'border-white/12 bg-black/30 hover:bg-white/10 text-slate-200'
                                    }`}
                                  >
                                    {isThisSpeaking ? (
                                      <>
                                        <VolumeX className="w-3 h-3" />
                                        <span>STOP</span>
                                      </>
                                    ) : (
                                      <>
                                        <Volume2 className="w-3 h-3" />
                                        <span>SPEAK</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {/* User Image Attachment Badge */}
                          {isUser && msg.imageAttached && (
                            <div className="inline-flex items-center gap-1.5 text-[11px] bg-black/45 border border-white/15 px-2 py-0.5 hud-accent-text mb-1">
                              <ImagePlus className="w-3 h-3" />
                              <span>{msg.imageAttached.name}</span>
                            </div>
                          )}

                          {/* Visible Execution Plan Card */}
                          {!isUser && msg.planSteps && msg.planSteps.length > 0 && (
                            <div className="holo-panel px-3 py-2 space-y-1 text-[11px]">
                              <div className="flex items-center gap-1.5 font-mono uppercase text-slate-200">
                                <ListChecks className="w-3.5 h-3.5 hud-accent-text" />
                                <span>Execution Plan</span>
                              </div>
                              {msg.planSteps.map((step) => (
                                <div
                                  key={step.id}
                                  className="flex items-center justify-between gap-2 text-slate-300"
                                >
                                  <span className="truncate">
                                    {step.index}. {step.title}
                                  </span>
                                  <span className="font-mono text-[10px] uppercase text-slate-400 shrink-0">
                                    {step.status}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Active Skills Line */}
                          {!isUser && msg.skillsUsed && msg.skillsUsed.length > 0 && (
                            <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                              <Sparkles className="w-3 h-3 hud-accent-text shrink-0" />
                              <span>Skills: {msg.skillsUsed.join(', ')}</span>
                            </div>
                          )}

                          {/* Tool Call Cards */}
                          {!isUser && msg.toolCalls && msg.toolCalls.length > 0 && (
                            <div className="space-y-1.5">
                              {msg.toolCalls.map((tc) => {
                                const meta = TOOL_META[tc.name as ToolName];
                                return (
                                  <div
                                    key={tc.id}
                                    className="holo-panel px-3 py-2 space-y-1 text-xs"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 font-medium text-slate-200 min-w-0">
                                        <Wrench className="w-3.5 h-3.5 hud-accent-text shrink-0" />
                                        <span className="truncate">{meta?.label || tc.name}</span>
                                      </div>
                                      <span
                                        className={`font-mono text-[10px] uppercase shrink-0 ${
                                          tc.status === 'error'
                                            ? 'text-red-300'
                                            : tc.status === 'running'
                                              ? 'hud-accent-text'
                                              : 'text-slate-400'
                                        }`}
                                      >
                                        {tc.status === 'running'
                                          ? 'Running...'
                                          : tc.status === 'error'
                                            ? 'Failed'
                                            : 'Done'}
                                      </span>
                                    </div>
                                    {tc.summary && (
                                      <p className="text-slate-300 leading-snug">{tc.summary}</p>
                                    )}
                                    {tc.sources && tc.sources.length > 0 && (
                                      <div className="pt-1 border-t border-white/8 space-y-1">
                                        {tc.sources.slice(0, 4).map((src) => (
                                          <a
                                            key={src.url}
                                            href={src.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="flex items-center gap-1.5 hud-accent-text hover:underline truncate"
                                          >
                                            <ExternalLink className="w-3 h-3 shrink-0" />
                                            <span className="truncate">{src.title}</span>
                                          </a>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Phone Action Approve / Reject Cards */}
                          {!isUser && msg.proposedActions && msg.proposedActions.length > 0 && (
                            <div className="space-y-2">
                              {msg.proposedActions.map((act) => (
                                <div
                                  key={act.id}
                                  className="holo-panel-elevated p-3 space-y-2 text-xs"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-1.5 font-semibold text-white">
                                      <Smartphone className="w-4 h-4 hud-accent-text shrink-0" />
                                      <span>{PHONE_ACTION_LABELS[act.type]}</span>
                                    </div>
                                    <span className="font-mono text-[10px] text-slate-400 uppercase">
                                      {act.status}
                                    </span>
                                  </div>

                                  <div className="space-y-1 text-slate-300">
                                    {act.target && (
                                      <div className="break-all">
                                        <span className="text-slate-400">Target: </span>
                                        <span className="font-mono text-slate-100">{act.target}</span>
                                      </div>
                                    )}
                                    {act.extra && (
                                      <div className="break-words">
                                        <span className="text-slate-400">Draft: </span>
                                        <span className="text-slate-100">{act.extra}</span>
                                      </div>
                                    )}
                                    {act.reason && <p className="text-slate-400">{act.reason}</p>}
                                  </div>

                                  {!androidBridgeReady && act.status === 'pending' && (
                                    <div className="flex items-center gap-1.5 text-[11px] text-slate-300 bg-white/5 px-2.5 py-1.5">
                                      <ShieldAlert className="w-3.5 h-3.5 hud-accent-text shrink-0" />
                                      <span>
                                        Android bridge not detected here — Use the Android app to execute.
                                      </span>
                                    </div>
                                  )}

                                  {act.status === 'pending' ? (
                                    <div className="flex items-center gap-2 pt-0.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          hapticTap(8);
                                          onDecidePhoneAction(msg.id, act, false);
                                        }}
                                        className="min-h-[38px] flex-1 border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 font-medium flex items-center justify-center gap-1.5"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        <span>Reject</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          hapticTap(12);
                                          onDecidePhoneAction(msg.id, act, true);
                                        }}
                                        className="min-h-[38px] flex-1 hud-accent-btn font-semibold flex items-center justify-center gap-1.5"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Approve</span>
                                      </button>
                                    </div>
                                  ) : (
                                    act.resultMessage && (
                                      <p className="text-[11px] text-slate-300 border-t border-white/10 pt-1.5">
                                        {act.resultMessage}
                                      </p>
                                    )
                                  )}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Message Body with Light Scan / Glitch Typing Effect */}
                          {isUser ? (
                            <div className="text-[15px] text-white leading-relaxed whitespace-pre-wrap break-words">
                              {msg.content}
                            </div>
                          ) : msg.content ? (
                            <div
                              className={
                                isActivelyStreaming ? 'holo-streaming-text' : 'holo-glitch-reveal'
                              }
                            >
                              <SafeMarkdown content={msg.content} />
                              {isActivelyStreaming && <span className="holo-cursor" aria-hidden="true" />}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-400">
                              <span>
                                {msg.toolCalls && msg.toolCalls.length > 0
                                  ? 'Synthesizing tool telemetry'
                                  : 'Decrypting neural reply'}
                              </span>
                              <span className="holo-cursor" aria-hidden="true" />
                            </div>
                          )}
                        </div>

                        {isUser && (
                          <div className="flex items-center justify-end gap-1.5 text-[10px] text-slate-500 px-1 font-mono tabular-nums uppercase">
                            <span>YOU</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatMsgTime(msg.createdAt)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={scrollEndRef} />
            </div>
          </div>
        )}

        {/* Memory "Save this?" Confirm Card, Image Preview & Notices */}
        <div className="px-3 sm:px-6 max-w-3xl w-full mx-auto space-y-1.5 pb-1 shrink-0">
          {attachedImage && (
            <div className="holo-panel px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={attachedImage.previewUrl}
                  alt="Attached preview"
                  className="w-9 h-9 object-cover border border-white/15 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">
                    {attachedImage.name}
                  </div>
                  <div className="text-[10px] font-mono hud-accent-text uppercase">
                    Vision payload ready
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                aria-label="Remove image"
                className="min-h-[32px] min-w-[32px] bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {imageError && (
            <div className="bg-red-950/75 border border-red-500/40 px-3 py-2 text-xs text-red-200 flex items-center justify-between gap-3">
              <span>{imageError}</span>
              <button
                type="button"
                onClick={() => setImageError(null)}
                className="text-red-300 hover:text-white font-medium shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {activePending && (
            <div className="holo-panel-elevated px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <BookmarkPlus className="w-4 h-4 hud-accent-text shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">
                    Save this to memory?
                    {pendingMemories.length > 1 && (
                      <span className="ml-1.5 text-slate-400 font-normal font-mono tabular-nums">
                        (1 of {pendingMemories.length})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 break-words mt-0.5">
                    {activePending.content}{' '}
                    <span className="text-slate-500">· {activePending.category}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    hapticTap(6);
                    onDismissMemory(activePending.id);
                  }}
                  className="min-h-[36px] px-3 border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 flex items-center gap-1 whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Skip</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap(10);
                    onApproveMemory(activePending);
                  }}
                  className="min-h-[36px] px-3.5 hud-accent-btn text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {!isOnline && (
            <div className="holo-panel px-3 py-1.5 text-[11px] font-mono text-slate-200 flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 hud-accent-text shrink-0" />
              <span className="truncate">
                OFFLINE — History, Memory, BM25 KB, Sandbox &amp; Video Maker active.
              </span>
            </div>
          )}

          {speechError && (
            <div className="bg-red-950/75 border border-red-500/40 px-3 py-1.5 text-xs text-red-200 flex items-center justify-between gap-3">
              <span>{speechError}</span>
              <button
                type="button"
                onClick={onClearSpeechError}
                className="text-red-300 hover:text-white font-medium shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {notice && (
            <div
              className={`px-3 py-1.5 text-xs flex items-center justify-between gap-3 border ${
                notice.tone === 'warn'
                  ? 'bg-red-950/75 border-red-500/40 text-red-200'
                  : 'holo-panel text-slate-200'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={onDismissNotice}
                className="text-slate-400 hover:text-white font-medium shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        {/* Always-Visible Holographic Thumb-Zone Composer */}
        <div className="px-3 sm:px-6 pt-1 pb-2.5 shrink-0">
          <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex items-end gap-2">
            <button
              type="button"
              onClick={() => {
                hapticTap(10);
                onToggleListening();
              }}
              disabled={!sttSupported && !isListening}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              title={
                sttSupported
                  ? isListening
                    ? 'Stop listening'
                    : 'Speak to SENTINEL'
                  : 'Voice input unavailable in this browser'
              }
              className={`min-h-[48px] min-w-[48px] flex items-center justify-center shrink-0 transition-all ${
                isListening
                  ? 'bg-red-600 border border-red-400 text-white shadow-[0_0_22px_rgba(239,68,68,0.55)] scale-[1.04]'
                  : 'holo-panel hud-accent-text hover:border-[var(--hud-border-strong)] disabled:opacity-40'
              }`}
            >
              {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImagePick}
              className="hidden"
            />

            <div
              className={`holo-panel flex-1 flex items-end gap-1.5 p-1 transition-all ${
                composerFocused ? 'border-[var(--hud-border-strong)]' : ''
              }`}
            >
              <button
                type="button"
                disabled={!visionAllowed || !isOnline}
                onClick={() => {
                  hapticTap(6);
                  imageInputRef.current?.click();
                }}
                aria-label="Attach photo or screenshot for Vision"
                title={
                  visionAllowed ? 'Attach photo or screenshot (Vision)' : 'Vision disabled in Policy'
                }
                className="min-h-[42px] min-w-[38px] text-slate-300 hover:text-white hover:bg-white/8 disabled:opacity-35 flex items-center justify-center shrink-0 transition-colors"
              >
                <ImagePlus className="w-5 h-5" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={draftText}
                onChange={(e) => onDraftChange(e.target.value)}
                onKeyDown={handleKeyDown}
                onFocus={() => setComposerFocused(true)}
                onBlur={() => setComposerFocused(false)}
                placeholder={
                  isListening
                    ? 'Listening... speak command'
                    : !isOnline
                      ? 'Offline — reconnect to chat'
                      : attachedImage
                        ? 'Ask about this image...'
                        : `Transmit to ${activeAgent ? activeAgent.name : persona.name}...`
                }
                disabled={!isOnline}
                className="flex-1 bg-transparent resize-none py-2 px-1 text-[15px] text-white placeholder:text-slate-500 focus:outline-none max-h-28 leading-snug"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap(10);
                    onStopStreaming();
                  }}
                  aria-label="Stop response"
                  className="min-h-[42px] min-w-[42px] bg-slate-700 hover:bg-slate-600 text-white flex items-center justify-center shrink-0 transition-colors"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={(!draftText.trim() && !attachedImage) || !isOnline}
                  aria-label="Send message"
                  className="min-h-[42px] min-w-[42px] hud-accent-btn disabled:opacity-35 disabled:shadow-none flex items-center justify-center shrink-0"
                >
                  <ArrowUp className="w-5 h-5" />
                </button>
              )}
            </div>
          </form>
        </div>
      </section>
    </div>
  );
};
