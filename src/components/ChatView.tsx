import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Square,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type { MoodState } from '../../shared/mood';
import type { AssistantMode, PersonaConfig } from '../../shared/persona';
import type { ChatMessage, MemoryCategory } from '../../shared/phases';
import { CoreOrb } from './CoreOrb';
import { ModeSwitcher } from './ModeSwitcher';
import { MoodReadout } from './MoodReadout';
import { SafeMarkdown } from './SafeMarkdown';
import { SentinelAvatar } from './SentinelAvatar';

export interface PendingMemoryCandidate {
  id: string;
  content: string;
  category: MemoryCategory;
}

interface ChatViewProps {
  messages: ChatMessage[];
  persona: PersonaConfig;
  mood: MoodState;
  isStreaming: boolean;
  isOnline: boolean;
  notice: { tone: 'info' | 'warn'; text: string } | null;
  pendingMemories: PendingMemoryCandidate[];
  onApproveMemory: (candidate: PendingMemoryCandidate) => void;
  onDismissMemory: (id: string) => void;
  onDismissNotice: () => void;
  onSendMessage: (text: string) => void;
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
}

const STARTER_PROMPTS_BY_MODE: Record<AssistantMode, string[]> = {
  mix: [
    'Help me organize my day—and tell me honestly where I waste time.',
    'You did a great job earlier, thanks SENTINEL.',
    'Remember that I prefer short, structured answers.',
  ],
  jarvis: [
    'Draft a crisp morning briefing schedule for a busy workday.',
    'Compare two ways to learn a new skill faster.',
    'Remember that I prefer concise bullet summaries.',
  ],
  ultron: [
    'Critique my bad habit of staying up past 2 AM—be brutally honest.',
    'Give me a sharp, no-excuses plan to finish my hardest task today.',
    'Why do humans procrastinate even when they know better?',
  ],
};

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  persona,
  mood,
  isStreaming,
  isOnline,
  notice,
  pendingMemories,
  onApproveMemory,
  onDismissMemory,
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
}) => {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [moodExpanded, setMoodExpanded] = useState(true);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isStreaming, messages[messages.length - 1]?.content, pendingMemories.length]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [draftText]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = draftText.trim();
    if (!cleaned || isStreaming || !isOnline) return;
    onSendMessage(cleaned);
    onDraftChange('');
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
    <div className="flex flex-col flex-1 min-h-0">
      {/* Top Sci-Fi Core Orb, Mode Switch & Mood Bars HUD Deck */}
      <div className="px-3 sm:px-6 pt-3 pb-2 shrink-0">
        <div className="max-w-3xl mx-auto hud-glass rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <CoreOrb
              mode={persona.mode}
              mood={mood}
              isThinking={isStreaming}
              isSpeaking={isSpeaking}
              isListening={isListening}
              onStopSpeaking={onStopSpeaking}
              size="sm"
            />

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex-1 sm:w-52">
                <ModeSwitcher mode={persona.mode} onChange={onChangeMode} compact />
              </div>
              <button
                type="button"
                onClick={() => setMoodExpanded((prev) => !prev)}
                aria-label={moodExpanded ? 'Hide mood bars' : 'Show mood bars'}
                aria-expanded={moodExpanded}
                className="min-h-[38px] min-w-[38px] rounded-xl border border-white/10 bg-black/35 hover:bg-white/8 text-slate-300 flex items-center justify-center shrink-0 transition-colors"
              >
                {moodExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {moodExpanded && (
            <div className="pt-2 border-t border-white/8">
              <MoodReadout mood={mood} mode={persona.mode} compact />
            </div>
          )}
        </div>
      </div>

      {/* Scrollable HUD Message Readouts */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-3 sm:py-4">
        <div className="max-w-3xl mx-auto space-y-4">
          {messages.length === 0 ? (
            <div className="pt-4 sm:pt-8 pb-4 flex flex-col items-center text-center space-y-5">
              <div className="p-1 rounded-full border border-[var(--hud-border-strong)] shadow-[0_0_24px_var(--hud-accent-glow)]">
                <SentinelAvatar size="lg" />
              </div>
              <div className="space-y-1.5 max-w-md">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  {!persona.enabled
                    ? persona.name
                    : persona.mode === 'jarvis'
                      ? 'At your service.'
                      : persona.mode === 'ultron'
                        ? 'Still waiting for something impressive.'
                        : `${persona.name} is watching, ne~`}
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  {!persona.enabled
                    ? 'Plain mode active. Type or tap the mic button below to begin.'
                    : persona.mode === 'jarvis'
                      ? 'Calm, precise assistance ready. Switch modes above anytime or tap the mic to speak.'
                      : persona.mode === 'ultron'
                        ? 'Theatrical sarcasm engaged—strictly words only. Same safety rules, sharper commentary.'
                        : 'Devoted, dramatic, and sharp. Ask anything, test how my mood shifts, or tap the mic to speak.'}
                </p>
              </div>

              <div className="w-full max-w-lg grid gap-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={!isOnline}
                    onClick={() => onSendMessage(prompt)}
                    className="w-full min-h-[48px] text-left rounded-2xl hud-glass hover:border-[var(--hud-border-strong)] px-4 py-3 text-sm text-slate-100 transition-colors disabled:opacity-50"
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
                  {!isUser && <SentinelAvatar size="sm" className="mt-1 border-[var(--hud-border-strong)]" />}

                  <div
                    className={`max-w-[88%] sm:max-w-[80%] space-y-1.5 ${
                      isUser ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={
                        isUser
                          ? 'rounded-2xl rounded-br-sm hud-readout-user text-white px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap break-words'
                          : 'rounded-2xl rounded-bl-sm hud-readout-assistant px-4 py-3.5 space-y-2.5'
                      }
                    >
                      {!isUser && (
                        <div className="flex items-center justify-between gap-3 pb-1.5 border-b border-white/8 text-[11px] text-slate-400">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold hud-accent-text truncate">
                              {persona.name}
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

                          {ttsSupported && msg.content && (
                            <button
                              type="button"
                              onClick={() => onSpeakMessage(msg.content, msg.id)}
                              aria-label={
                                isThisSpeaking ? 'Stop reading reply' : 'Read reply aloud'
                              }
                              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors ${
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
                      )}

                      {isUser ? (
                        msg.content
                      ) : msg.content ? (
                        <SafeMarkdown content={msg.content} />
                      ) : (
                        <span className="text-sm text-slate-400">Processing response...</span>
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

      {/* Memory "Save this?" Confirm Card + Notices */}
      <div className="px-3 sm:px-6 max-w-3xl w-full mx-auto space-y-2 pb-1.5">
        {activePending && (
          <div className="hud-glass-elevated rounded-2xl px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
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
                className="min-h-[40px] px-3 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-300 flex items-center gap-1 whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Skip</span>
              </button>
              <button
                type="button"
                onClick={() => onApproveMemory(activePending)}
                className="min-h-[40px] px-3.5 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        )}

        {!isOnline && (
          <div className="rounded-xl bg-amber-950/70 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              Offline mode — browse history, edit memories, and export backups freely. Sending new
              messages resumes once back online.
            </span>
          </div>
        )}

        {speechError && (
          <div className="rounded-xl bg-red-950/70 border border-red-500/35 px-3.5 py-2.5 text-xs text-red-200 flex items-center justify-between gap-3">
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
            className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 border ${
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

      {/* Thumb-Zone HUD Composer with Big Mic Button */}
      <div className="px-3 sm:px-6 pt-2 pb-2.5 bg-black/45 backdrop-blur-md border-t border-[var(--hud-border)]">
        <form
          onSubmit={handleSubmit}
          className="max-w-3xl mx-auto flex items-end gap-2"
        >
          {/* Prominent Big Mic Button */}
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
            className={`min-h-[52px] min-w-[52px] rounded-2xl flex items-center justify-center shrink-0 border transition-all ${
              isListening
                ? 'bg-red-600 border-red-400 text-white shadow-[0_0_20px_rgba(239,68,68,0.5)] scale-[1.03]'
                : 'hud-glass border-[var(--hud-border-strong)] hud-accent-text hover:bg-white/10 disabled:opacity-40'
            }`}
          >
            {isListening ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
          </button>

          {/* Glass Text Input + Send/Stop */}
          <div
            className={`flex-1 flex items-end gap-1.5 rounded-2xl hud-glass p-1.5 transition-colors ${
              composerFocused ? 'border-[var(--hud-border-strong)]' : ''
            }`}
          >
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
                    : `Message ${persona.name}...`
              }
              disabled={!isOnline}
              className="flex-1 bg-transparent resize-none py-2.5 px-2 text-base text-white placeholder:text-slate-500 focus:outline-none max-h-36 leading-snug"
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
                disabled={!draftText.trim() || !isOnline}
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
