import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Mic,
  MicOff,
  Square,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import type { PersonaConfig } from '../../shared/persona';
import type { ChatMessage } from '../../shared/phases';
import { SafeMarkdown } from './SafeMarkdown';
import { SentinelAvatar } from './SentinelAvatar';

interface ChatViewProps {
  messages: ChatMessage[];
  persona: PersonaConfig;
  isStreaming: boolean;
  isOnline: boolean;
  notice: { tone: 'info' | 'warn'; text: string } | null;
  onDismissNotice: () => void;
  onSendMessage: (text: string) => void;
  onStopStreaming: () => void;
  sttSupported: boolean;
  ttsSupported: boolean;
  isListening: boolean;
  speakingMessageId: string | null;
  speechError: string | null;
  onClearSpeechError: () => void;
  onToggleListening: () => void;
  onSpeakMessage: (text: string, id: string) => void;
  draftText: string;
  onDraftChange: (value: string) => void;
}

const STARTER_PROMPTS = [
  'Help me plan a realistic schedule for tomorrow.',
  'Point out the weak spots in my habit of staying up past 2 AM.',
  'Remember that I prefer short, direct answers with clear steps.',
];

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  persona,
  isStreaming,
  isOnline,
  notice,
  onDismissNotice,
  onSendMessage,
  onStopStreaming,
  sttSupported,
  ttsSupported,
  isListening,
  speakingMessageId,
  speechError,
  onClearSpeechError,
  onToggleListening,
  onSpeakMessage,
  draftText,
  onDraftChange,
}) => {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isStreaming, messages[messages.length - 1]?.content]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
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

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Scrollable Message Feed */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {messages.length === 0 ? (
            <div className="pt-6 sm:pt-12 pb-6 flex flex-col items-center text-center space-y-6">
              <SentinelAvatar size="lg" />
              <div className="space-y-2 max-w-md">
                <h2 className="text-2xl font-bold tracking-tight text-white">
                  {persona.enabled ? `${persona.name} is watching, ne~` : persona.name}
                </h2>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  {persona.enabled
                    ? 'Finally decided to talk to me? Good. Ask me anything, test my memory, or tap the mic to speak.'
                    : 'Plain assistant mode is active. Ask a question, save preferences to memory, or use voice input.'}
                </p>
              </div>

              <div className="w-full max-w-lg grid gap-2.5 pt-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={!isOnline}
                    onClick={() => onSendMessage(prompt)}
                    className="w-full min-h-[48px] text-left rounded-2xl bg-[#13131A] hover:bg-[#1A1A24] border border-white/8 px-4 py-3 text-sm text-zinc-200 transition-colors disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSpeaking = speakingMessageId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && <SentinelAvatar size="sm" className="mt-1" />}

                  <div
                    className={`max-w-[85%] sm:max-w-[78%] space-y-1.5 ${
                      isUser ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={
                        isUser
                          ? 'rounded-2xl rounded-br-md bg-rose-600/90 text-white px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap break-words'
                          : 'rounded-2xl rounded-bl-md bg-[#14141C] border border-white/8 px-4 py-3.5'
                      }
                    >
                      {isUser ? (
                        msg.content
                      ) : msg.content ? (
                        <SafeMarkdown content={msg.content} />
                      ) : (
                        <span className="text-sm text-zinc-400">Thinking...</span>
                      )}
                    </div>

                    <div
                      className={`flex items-center gap-2 text-xs text-zinc-500 px-1 ${
                        isUser ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      <span className="tabular-nums">{formatTime(msg.createdAt)}</span>
                      {!isUser && msg.modelUsed && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{msg.modelUsed}</span>
                        </>
                      )}
                      {!isUser && ttsSupported && msg.content && (
                        <button
                          type="button"
                          onClick={() => onSpeakMessage(msg.content, msg.id)}
                          aria-label={isSpeaking ? 'Stop reading message' : 'Read message aloud'}
                          className="ml-1 inline-flex items-center gap-1 min-h-[32px] px-1.5 text-zinc-400 hover:text-zinc-100 transition-colors"
                        >
                          {isSpeaking ? (
                            <>
                              <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                              <span className="text-rose-400">Stop</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Notices & Offline Warning */}
      <div className="px-4 sm:px-6 max-w-3xl w-full mx-auto space-y-2">
        {!isOnline && (
          <div className="rounded-xl bg-amber-950/60 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              You are offline. You can browse saved chats, edit memories, and export backups; sending
              new replies resumes once reconnected.
            </span>
          </div>
        )}

        {speechError && (
          <div className="rounded-xl bg-rose-950/60 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{speechError}</span>
            <button
              type="button"
              onClick={onClearSpeechError}
              className="text-rose-300 hover:text-white font-medium shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {notice && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 border ${
              notice.tone === 'warn'
                ? 'bg-rose-950/60 border-rose-500/30 text-rose-200'
                : 'bg-[#15151E] border-white/10 text-zinc-300'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={onDismissNotice}
              className="text-zinc-400 hover:text-white font-medium shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Thumb-Zone Composer Bar */}
      <div className="px-3 sm:px-6 pt-2 pb-3 bg-[#0A0A0E]/95 border-t border-white/8">
        <form
          onSubmit={handleSubmit}
          className={`max-w-3xl mx-auto flex items-end gap-2 rounded-2xl bg-[#13131A] border p-1.5 transition-colors ${
            composerFocused ? 'border-rose-500/60' : 'border-white/10'
          }`}
        >
          <button
            type="button"
            onClick={onToggleListening}
            disabled={!sttSupported && !isListening}
            aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
            title={
              sttSupported
                ? isListening
                  ? 'Stop listening'
                  : 'Speak your message'
                : 'Voice input unavailable in this browser'
            }
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              isListening
                ? 'bg-rose-600 text-white'
                : 'text-zinc-300 hover:text-white hover:bg-white/8 disabled:opacity-40'
            }`}
          >
            {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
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
                  : `Message ${persona.name}...`
            }
            disabled={!isOnline}
            className="flex-1 bg-transparent resize-none py-2.5 px-1 text-base text-white placeholder:text-zinc-500 focus:outline-none max-h-36 leading-snug"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStopStreaming}
              aria-label="Stop response"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-zinc-700 hover:bg-zinc-600 text-white flex items-center justify-center shrink-0 transition-colors"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!draftText.trim() || !isOnline}
              aria-label="Send message"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white flex items-center justify-center shrink-0 transition-colors"
            >
              <ArrowUp className="w-5 h-5" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
