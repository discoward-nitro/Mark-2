import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BookmarkPlus,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  ImagePlus,
  ListChecks,
  Mic,
  MicOff,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Square,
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
import type { AssistantMode, PersonaConfig } from '../../shared/persona';
import { PHONE_ACTION_LABELS, type ProposedPhoneAction } from '../../shared/phoneActions';
import type { ChatMessage, MemoryCategory } from '../../shared/phases';
import type { LimitProofConfig } from '../../shared/policy';
import { TOOL_META, type ToolName } from '../../shared/tools';
import { isAndroidNativeBridgeAvailable } from '../lib/phoneBridge';
import { CoreLogo, type CoreActivityState } from './CoreLogo';
import { CoreOrb } from './CoreOrb';
import { ModeSwitcher } from './ModeSwitcher';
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
  onChangeMode: (mode: AssistantMode) => void;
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
  // Wave A/B/C Briefing & Privacy Inspector context
  openRemindersCount: number;
  notesCount: number;
  knowledgeDocsCount: number;
  activeMemoriesCount: number;
  excludedCategories: string[];
  limitProof: LimitProofConfig;
  visionAllowed: boolean;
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

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
  onChangeMode,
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
  openRemindersCount,
  notesCount,
  knowledgeDocsCount,
  activeMemoriesCount,
  excludedCategories,
  limitProof,
  visionAllowed,
}) => {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [moodExpanded, setMoodExpanded] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [attachedImage, setAttachedImage] = useState<AttachedChatImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  // Wave 0 Spec: Welcome hero CoreLogo >= 60% screen width (capped cleanly on wide desktop)
  const [heroSize, setHeroSize] = useState(() => {
    if (typeof window === 'undefined') return 240;
    return Math.round(Math.min(Math.max(window.innerWidth * 0.62, 210), 320));
  });

  useEffect(() => {
    const onResize = () => {
      setHeroSize(Math.round(Math.min(Math.max(window.innerWidth * 0.62, 210), 320)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isStreaming, messages[messages.length - 1]?.content, pendingMemories.length]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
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
    const cleaned = draftText.trim() || (attachedImage ? 'Analyze this image and tell me what you see.' : '');
    if (!cleaned || isStreaming || !isOnline) return;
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

  const starterPrompts = STARTER_PROMPTS_BY_MODE[persona.mode];
  const activePending = pendingMemories[0] ?? null;

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* Compact Top Core HUD Deck — Mood bars hidden by default until expanded */}
      <div className="px-3 sm:px-6 pt-2 pb-1.5 shrink-0">
        <div className="max-w-3xl mx-auto hud-glass rounded-2xl px-3 py-2 sm:px-3.5 sm:py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <CoreOrb
              mode={persona.mode}
              mood={mood}
              isThinking={isStreaming}
              isSpeaking={isSpeaking}
              isListening={isListening}
              onStopSpeaking={onStopSpeaking}
              size="sm"
              titleOverride={activeAgent ? activeAgent.name : persona.name}
            />

            <div className="flex items-center gap-1.5 shrink-0">
              {activeAgent ? (
                <button
                  type="button"
                  onClick={onExitAgent}
                  className="min-h-[36px] px-2.5 rounded-xl border border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Bot className="w-3.5 h-3.5 hud-accent-text" />
                  <span>Back to {persona.name}</span>
                </button>
              ) : (
                <div className="w-36 sm:w-44">
                  <ModeSwitcher mode={persona.mode} onChange={onChangeMode} compact />
                </div>
              )}

              <button
                type="button"
                onClick={() => setPrivacyOpen((prev) => !prev)}
                aria-label="Inspect what gets sent to AI"
                title="Privacy Payload Inspector"
                className={`min-h-[36px] min-w-[36px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  privacyOpen
                    ? 'border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white'
                    : 'border-white/10 bg-black/35 hover:bg-white/8 text-slate-300'
                }`}
              >
                <Eye className="w-4 h-4" />
              </button>

              {!activeAgent && (
                <button
                  type="button"
                  onClick={() => setMoodExpanded((prev) => !prev)}
                  aria-label={moodExpanded ? 'Hide mood bars' : 'Expand mood bars'}
                  aria-expanded={moodExpanded}
                  title={moodExpanded ? 'Hide mood meters' : 'Show mood meters'}
                  className="min-h-[36px] min-w-[36px] rounded-xl border border-white/10 bg-black/35 hover:bg-white/8 text-slate-300 flex items-center justify-center shrink-0 transition-colors"
                >
                  {moodExpanded ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>
          </div>

          {moodExpanded && !activeAgent && (
            <div className="pt-2 border-t border-white/8">
              <MoodReadout mood={mood} mode={persona.mode} compact />
            </div>
          )}

          {/* Wave B Privacy Payload Inspector */}
          {privacyOpen && (
            <div className="pt-2 border-t border-white/8 text-xs text-slate-300 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Privacy Payload Inspector (Next Turn)</span>
                <span className="font-mono text-[11px] hud-accent-text">Zero keys/secrets sent</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
                <div className="rounded-lg bg-black/45 px-2.5 py-1.5">
                  Memories eligible: <span className="font-mono text-white">{activeMemoriesCount}</span>
                </div>
                <div className="rounded-lg bg-black/45 px-2.5 py-1.5">
                  KB RAG docs: <span className="font-mono text-white">{knowledgeDocsCount}</span>
                </div>
                <div className="rounded-lg bg-black/45 px-2.5 py-1.5">
                  Limit-Proof:{' '}
                  <span className="font-mono text-white">{limitProof.enabled ? 'ON' : 'OFF'}</span>
                </div>
                <div className="rounded-lg bg-black/45 px-2.5 py-1.5">
                  Excluded:{' '}
                  <span className="font-mono text-white">
                    {excludedCategories.length > 0 ? excludedCategories.join(',') : 'None'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Scrollable HUD Message Readouts (shrinks hero immediately once a chat starts) */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-2.5 sm:py-4">
        <div className="max-w-3xl mx-auto space-y-4">
          {!hasMessages ? (
            <div className="pt-2 sm:pt-4 pb-4 flex flex-col items-center text-center space-y-4">
              {/* Wave 0 Spec: Large Animated Canvas Core Hero >= 60% screen width */}
              <CoreLogo
                mode={persona.mode}
                state={coreState}
                size={heroSize}
                stressCalm={mood.stressSupportActive}
                label="SENTINEL Animated Neural Core"
              />

              <div className="space-y-1 max-w-md">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  {activeAgent
                    ? activeAgent.name
                    : !persona.enabled
                      ? persona.name
                      : persona.mode === 'jarvis'
                        ? 'At your service.'
                        : persona.mode === 'ultron'
                          ? 'Still waiting for something impressive.'
                          : `${persona.name} Core Online`}
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  {activeAgent
                    ? activeAgent.tagline
                    : !persona.enabled
                      ? 'Plain mode active. Ask anything, upload a photo, run tools, or research the web.'
                      : persona.mode === 'jarvis'
                        ? 'Calm precision with live math, notes, reminders, web research, vision, and creator tools.'
                        : persona.mode === 'ultron'
                          ? 'Theatrical sarcasm engaged—words only. Same strict approval gates and safety rules.'
                          : 'Devoted, sharp-tongued, and equipped with Vision, RAG Knowledge Base, live tools, skills, and studio workflows.'}
                </p>
              </div>

              {/* Wave A Proactive In-App Briefing Strip (only if user has items) */}
              {(openRemindersCount > 0 || notesCount > 0 || knowledgeDocsCount > 0) && (
                <div className="w-full max-w-lg hud-glass rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-4 h-4 hud-accent-text shrink-0" />
                    <span className="text-slate-200 truncate">
                      Briefing: {openRemindersCount} open reminder{openRemindersCount === 1 ? '' : 's'} ·{' '}
                      {notesCount} note{notesCount === 1 ? '' : 's'} · {knowledgeDocsCount} KB doc
                      {knowledgeDocsCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() =>
                      onSendMessage(
                        'Give me a short, sharp daily briefing based on my open reminders and notes.'
                      )
                    }
                    className="text-sky-300 hover:underline font-semibold shrink-0 disabled:opacity-40"
                  >
                    Brief me
                  </button>
                </div>
              )}

              <div className="w-full max-w-lg grid gap-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={!isOnline}
                    onClick={() => onSendMessage(prompt)}
                    className="w-full min-h-[46px] text-left rounded-2xl hud-glass hover:border-[var(--hud-border-strong)] px-4 py-2.5 text-sm text-slate-100 transition-colors disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isThisSpeaking = speakingMessageId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`flex gap-2.5 sm:gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="mt-1 shrink-0">
                      {/* Wave 0 Spec: 32px chat avatar */}
                      <CoreLogo
                        mode={persona.mode}
                        state={isStreaming && msg === messages[messages.length - 1] ? 'thinking' : 'idle'}
                        size={32}
                        showBrackets={false}
                        stressCalm={mood.stressSupportActive}
                      />
                    </div>
                  )}

                  <div
                    className={`max-w-[88%] sm:max-w-[82%] space-y-2 ${
                      isUser ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={
                        isUser
                          ? 'rounded-2xl rounded-br-sm hud-readout-user text-white px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap break-words space-y-2'
                          : 'rounded-2xl rounded-bl-sm hud-readout-assistant px-4 py-3.5 space-y-3'
                      }
                    >
                      {!isUser && (
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/8 text-[11px] text-slate-400">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-semibold hud-accent-text truncate">
                              {msg.agentName || persona.name}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{formatTime(msg.createdAt)}</span>
                            {msg.modelUsed && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{msg.modelUsed}</span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {/* Wave C Self-Evaluation Thumbs */}
                            {msg.content && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onEvaluateMessage(msg.id, 'up', msg.modelUsed)}
                                  aria-label="Helpful reply"
                                  className={`min-h-[32px] min-w-[32px] rounded-lg border flex items-center justify-center transition-colors ${
                                    msg.evaluation === 'up'
                                      ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                                      : 'border-white/10 bg-white/5 hover:bg-white/10 text-slate-400'
                                  }`}
                                >
                                  <ThumbsUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEvaluateMessage(msg.id, 'down', msg.modelUsed)}
                                  aria-label="Needs improvement"
                                  className={`min-h-[32px] min-w-[32px] rounded-lg border flex items-center justify-center transition-colors ${
                                    msg.evaluation === 'down'
                                      ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                                      : 'border-white/10 bg-white/5 hover:bg-white/10 text-slate-400'
                                  }`}
                                >
                                  <ThumbsDown className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {ttsSupported && msg.content && (
                              <button
                                type="button"
                                onClick={() => onSpeakMessage(msg.content, msg.id)}
                                aria-label={isThisSpeaking ? 'Stop reading reply' : 'Read reply aloud'}
                                className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                                  isThisSpeaking
                                    ? 'border-red-400/50 bg-red-500/20 text-red-200'
                                    : 'border-white/12 bg-white/5 hover:bg-white/10 text-slate-200'
                                }`}
                              >
                                {isThisSpeaking ? (
                                  <>
                                    <VolumeX className="w-3.5 h-3.5" />
                                    <span>Stop</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="w-3.5 h-3.5" />
                                    <span>Speak</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Wave C User Image Attachment Badge */}
                      {isUser && msg.imageAttached && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] bg-black/35 border border-white/15 rounded-lg px-2 py-1 text-sky-200">
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>Attached image: {msg.imageAttached.name}</span>
                        </div>
                      )}

                      {/* Wave A Visible Planning Engine Card */}
                      {!isUser && msg.planSteps && msg.planSteps.length > 0 && (
                        <div className="rounded-xl bg-black/40 border border-white/10 px-3 py-2 space-y-1 text-[11px]">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                            <ListChecks className="w-3.5 h-3.5 hud-accent-text" />
                            <span>Execution Plan (depth &le; 3)</span>
                          </div>
                          {msg.planSteps.map((step) => (
                            <div key={step.id} className="flex items-center justify-between gap-2 text-slate-300">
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
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <Sparkles className="w-3.5 h-3.5 hud-accent-text shrink-0" />
                          <span>Skills used: {msg.skillsUsed.join(', ')}</span>
                        </div>
                      )}

                      {/* Tool Call HUD Cards */}
                      {!isUser && msg.toolCalls && msg.toolCalls.length > 0 && (
                        <div className="space-y-2">
                          {msg.toolCalls.map((tc) => {
                            const meta = TOOL_META[tc.name as ToolName];
                            return (
                              <div
                                key={tc.id}
                                className="rounded-xl bg-black/45 border border-[var(--hud-border)] px-3 py-2.5 space-y-1.5 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 font-medium text-slate-200 min-w-0">
                                    <Wrench className="w-3.5 h-3.5 hud-accent-text shrink-0" />
                                    <span className="truncate">{meta?.label || tc.name}</span>
                                  </div>
                                  <span
                                    className={`font-mono text-[11px] shrink-0 ${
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
                              className="rounded-xl bg-black/55 border border-[var(--hud-border-strong)] p-3 space-y-2.5 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-1.5 font-semibold text-white">
                                  <Smartphone className="w-4 h-4 hud-accent-text shrink-0" />
                                  <span>{PHONE_ACTION_LABELS[act.type]}</span>
                                </div>
                                <span className="font-mono text-[11px] text-slate-400 uppercase">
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
                                <div className="flex items-center gap-1.5 text-[11px] text-slate-300 bg-white/5 rounded-lg px-2.5 py-1.5">
                                  <ShieldAlert className="w-3.5 h-3.5 hud-accent-text shrink-0" />
                                  <span>Android bridge not detected here — Use the Android app to execute.</span>
                                </div>
                              )}

                              {act.status === 'pending' ? (
                                <div className="flex items-center gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => onDecidePhoneAction(msg.id, act, false)}
                                    className="min-h-[40px] flex-1 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 font-medium flex items-center justify-center gap-1.5"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    <span>Reject</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDecidePhoneAction(msg.id, act, true)}
                                    className="min-h-[40px] flex-1 rounded-xl hud-accent-btn font-semibold flex items-center justify-center gap-1.5"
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

                      {isUser ? (
                        <div>{msg.content}</div>
                      ) : msg.content ? (
                        <SafeMarkdown content={msg.content} />
                      ) : (
                        <span className="text-sm text-slate-400">
                          {msg.toolCalls && msg.toolCalls.length > 0
                            ? 'Synthesizing tool results...'
                            : 'Processing response...'}
                        </span>
                      )}
                    </div>

                    {isUser && (
                      <div className="flex items-center justify-end gap-1.5 text-[11px] text-slate-500 px-1 font-mono tabular-nums">
                        <span>You</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatTime(msg.createdAt)}</span>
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

      {/* Memory "Save this?" Confirm Card, Attached Image Preview & Notices */}
      <div className="px-3 sm:px-6 max-w-3xl w-full mx-auto space-y-1.5 pb-1 shrink-0">
        {attachedImage && (
          <div className="hud-glass rounded-2xl px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={attachedImage.previewUrl}
                alt="Attached preview"
                className="w-10 h-10 rounded-lg object-cover border border-white/15 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">{attachedImage.name}</div>
                <div className="text-[11px] text-sky-300">Ready for Vision analysis</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAttachedImage(null)}
              aria-label="Remove image"
              className="min-h-[34px] min-w-[34px] rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {imageError && (
          <div className="rounded-xl bg-red-950/70 border border-red-500/35 px-3.5 py-2 text-xs text-red-200 flex items-center justify-between gap-3">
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
          <div className="hud-glass-elevated rounded-2xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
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
                onClick={() => onDismissMemory(activePending.id)}
                className="min-h-[38px] px-3 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 flex items-center gap-1 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Skip</span>
              </button>
              <button
                type="button"
                onClick={() => onApproveMemory(activePending)}
                className="min-h-[38px] px-3.5 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        )}

        {!isOnline && (
          <div className="rounded-xl hud-glass border-[var(--hud-border-strong)] px-3.5 py-2 text-xs text-slate-200 flex items-center gap-2">
            <WifiOff className="w-4 h-4 hud-accent-text shrink-0" />
            <span>
              Offline mode — browse history, edit memories, search Knowledge Base (BM25), run Code
              Sandbox, and use the Video Maker. Chatting resumes once back online.
            </span>
          </div>
        )}

        {speechError && (
          <div className="rounded-xl bg-red-950/70 border border-red-500/35 px-3.5 py-2 text-xs text-red-200 flex items-center justify-between gap-3">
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
            className={`rounded-xl px-3.5 py-2 text-xs flex items-center justify-between gap-3 border ${
              notice.tone === 'warn'
                ? 'bg-red-950/70 border-red-500/35 text-red-200'
                : 'hud-glass text-slate-200'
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

      {/* Always-Visible Thumb-Zone HUD Composer with Big Mic & Vision Photo Upload */}
      <div className="px-3 sm:px-6 pt-2 pb-2 bg-black/55 backdrop-blur-md border-t border-[var(--hud-border)] shrink-0">
        <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex items-end gap-2">
          <button
            type="button"
            onClick={onToggleListening}
            disabled={!sttSupported && !isListening}
            aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
            title={
              sttSupported
                ? isListening
                  ? 'Stop listening'
                  : 'Speak to SENTINEL'
                : 'Voice input unavailable in this browser'
            }
            className={`min-h-[50px] min-w-[50px] rounded-2xl flex items-center justify-center shrink-0 border transition-all ${
              isListening
                ? 'bg-red-600 border-red-400 text-white shadow-[0_0_20px_rgba(239,68,68,0.5)] scale-[1.03]'
                : 'hud-glass border-[var(--hud-border-strong)] hud-accent-text hover:bg-white/10 disabled:opacity-40'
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
            className={`flex-1 flex items-end gap-1.5 rounded-2xl hud-glass p-1.5 transition-colors ${
              composerFocused ? 'border-[var(--hud-border-strong)]' : ''
            }`}
          >
            <button
              type="button"
              disabled={!visionAllowed || !isOnline}
              onClick={() => imageInputRef.current?.click()}
              aria-label="Attach photo or screenshot for Vision"
              title={visionAllowed ? 'Attach photo or screenshot (Vision)' : 'Vision disabled in Policy Engine'}
              className="min-h-[44px] min-w-[40px] rounded-xl text-slate-300 hover:text-white hover:bg-white/8 disabled:opacity-35 flex items-center justify-center shrink-0 transition-colors"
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
                  ? 'Listening... speak now'
                  : !isOnline
                    ? 'Offline — reconnect to chat'
                    : attachedImage
                      ? 'Ask about this image...'
                      : `Message ${activeAgent ? activeAgent.name : persona.name}...`
              }
              disabled={!isOnline}
              className="flex-1 bg-transparent resize-none py-2 px-1 text-base text-white placeholder:text-slate-500 focus:outline-none max-h-32 leading-snug"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop response"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-700 hover:bg-slate-600 text-white flex items-center justify-center shrink-0 transition-colors"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={(!draftText.trim() && !attachedImage) || !isOnline}
                aria-label="Send message"
                className="min-h-[44px] min-w-[44px] rounded-xl hud-accent-btn disabled:opacity-35 disabled:shadow-none flex items-center justify-center shrink-0"
              >
                <ArrowUp className="w-5 h-5" />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
