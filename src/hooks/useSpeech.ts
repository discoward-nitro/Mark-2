/**
 * SENTINEL Speech Engine (Part 2A Upgrade):
 * - Browser Speech-to-Text (Web Speech Recognition)
 * - Per-mode System Text-to-Speech (SpeechSynthesis) with EN/JA voice defaults, pitch & speed
 * - Optional Custom TTS Provider (/api/tts/speak) with live usage counter & automatic fallback
 *   to free system voice on any error or rate limit
 * - Voice Studio Clip playback from IndexedDB (matched by mood/event + mode)
 * - Instant stop across speechSynthesis, HTMLAudioElement, and pending network requests
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssistantMode } from '../../shared/persona';
import {
  DEFAULT_VOICE_PRESETS,
  type CustomTtsStatus,
  type VoicePresetsByMode,
} from '../../shared/workflows';
import { getVoiceClipBlob } from '../lib/voiceStore';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface VoiceOption {
  name: string;
  lang: string;
  localService: boolean;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstanceLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isEnglishOrJapaneseVoice(lang: string): boolean {
  return /^(en|ja)\b/i.test(lang.trim());
}

export function useSpeech(
  onTranscript: (text: string) => void,
  options?: {
    voiceName?: string;
    speechRate?: number;
    mode?: AssistantMode;
    voicePresets?: VoicePresetsByMode;
    customTts?: CustomTtsStatus;
    sessionToken?: string;
    onCustomTtsUsage?: (usageCount: number) => void;
    onCustomTtsFallback?: (reason: string) => void;
  }
) {
  const [isListening, setIsListening] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [availableVoices, setAvailableVoices] = useState<VoiceOption[]>([]);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const playbackSeqRef = useRef(0);

  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const optsRef = useRef({
    voiceName: options?.voiceName ?? '',
    speechRate: options?.speechRate ?? 1.0,
    mode: options?.mode ?? ('mix' as AssistantMode),
    voicePresets: options?.voicePresets ?? DEFAULT_VOICE_PRESETS,
    customTts: options?.customTts,
    sessionToken: options?.sessionToken ?? '',
    onCustomTtsUsage: options?.onCustomTtsUsage,
    onCustomTtsFallback: options?.onCustomTtsFallback,
  });
  optsRef.current = {
    voiceName: options?.voiceName ?? '',
    speechRate: options?.speechRate ?? 1.0,
    mode: options?.mode ?? 'mix',
    voicePresets: options?.voicePresets ?? DEFAULT_VOICE_PRESETS,
    customTts: options?.customTts,
    sessionToken: options?.sessionToken ?? '',
    onCustomTtsUsage: options?.onCustomTtsUsage,
    onCustomTtsFallback: options?.onCustomTtsFallback,
  };

  const sttSupported = Boolean(getSpeechRecognitionCtor());
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const cleanupAudioElement = useCallback(() => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      } catch {
        // Ignore cleanup errors
      }
      activeAudioRef.current = null;
    }
    if (activeAudioUrlRef.current) {
      URL.revokeObjectURL(activeAudioUrlRef.current);
      activeAudioUrlRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    playbackSeqRef.current += 1;
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    cleanupAudioElement();
    if (ttsSupported) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }, [cleanupAudioElement, ttsSupported]);

  useEffect(() => {
    if (!ttsSupported) return;

    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      const deduped: VoiceOption[] = [];
      const seen = new Set<string>();
      for (const v of voices) {
        if (seen.has(v.name)) continue;
        seen.add(v.name);
        deduped.push({ name: v.name, lang: v.lang, localService: v.localService });
      }
      // Sort EN/JA voices first for convenience
      deduped.sort((a, b) => {
        const aPref = isEnglishOrJapaneseVoice(a.lang) ? 0 : 1;
        const bPref = isEnglishOrJapaneseVoice(b.lang) ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        return a.name.localeCompare(b.name);
      });
      setAvailableVoices(deduped);
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [ttsSupported]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      ttsAbortRef.current?.abort();
      cleanupAudioElement();
      if (ttsSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [cleanupAudioElement, ttsSupported]);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechError('Voice input is not supported in this browser. Try Chrome on Android or desktop.');
      return;
    }

    setSpeechError(null);
    stopSpeaking();

    try {
      const recognition = new Ctor();
      recognition.lang = navigator.language || 'en-US';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i][0].transcript;
        }
        if (combined.trim()) {
          onTranscriptRef.current(combined.trim());
        }
      };

      recognition.onerror = (event) => {
        if (event.error === 'not-allowed') {
          setSpeechError('Microphone permission denied. Allow microphone access in browser settings.');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          setSpeechError(`Voice input error: ${event.error}`);
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setSpeechError('Could not start microphone listening.');
      setIsListening(false);
    }
  }, [stopSpeaking]);

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    setIsListening(false);
  }, []);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  const playBlobInternal = useCallback(
    (blob: Blob, labelId: string, seq: number, trimStartSec?: number, trimEndSec?: number): Promise<boolean> => {
      return new Promise((resolve) => {
        if (seq !== playbackSeqRef.current) {
          resolve(false);
          return;
        }
        cleanupAudioElement();
        const url = URL.createObjectURL(blob);
        activeAudioUrlRef.current = url;
        const audio = new Audio(url);
        activeAudioRef.current = audio;

        let finished = false;
        const finish = (ok: boolean) => {
          if (finished) return;
          finished = true;
          cleanupAudioElement();
          if (seq === playbackSeqRef.current) {
            setSpeakingMessageId(null);
          }
          resolve(ok);
        };

        audio.onended = () => finish(true);
        audio.onerror = () => finish(false);

        if (typeof trimEndSec === 'number' && trimEndSec > 0) {
          audio.ontimeupdate = () => {
            if (audio.currentTime >= trimEndSec) {
              finish(true);
            }
          };
        }

        audio.onloadedmetadata = () => {
          if (typeof trimStartSec === 'number' && trimStartSec > 0 && trimStartSec < audio.duration) {
            try {
              audio.currentTime = trimStartSec;
            } catch {
              // Ignore seek errors on streaming formats
            }
          }
        };

        setSpeakingMessageId(labelId);
        void audio.play().catch(() => finish(false));
      });
    },
    [cleanupAudioElement]
  );

  const speakWithSystemVoice = useCallback(
    (
      cleaned: string,
      messageId: string,
      seq: number,
      override?: { voiceName?: string; speechRate?: number; pitch?: number; mode?: AssistantMode }
    ) => {
      if (!ttsSupported || seq !== playbackSeqRef.current) return;
      window.speechSynthesis.cancel();

      const activeMode = override?.mode ?? optsRef.current.mode;
      const modePreset =
        optsRef.current.voicePresets?.[activeMode] ?? DEFAULT_VOICE_PRESETS[activeMode];

      const utterance = new SpeechSynthesisUtterance(cleaned);
      const baseRate = override?.speechRate ?? modePreset.rate ?? optsRef.current.speechRate;
      const basePitch = override?.pitch ?? modePreset.pitch ?? 1.04;
      utterance.rate = Math.max(0.5, Math.min(2.0, baseRate || 1.0));
      utterance.pitch = Math.max(0.5, Math.min(2.0, basePitch || 1.04));

      const voices = window.speechSynthesis.getVoices();
      const desiredName = override?.voiceName || modePreset.voiceName || optsRef.current.voiceName;

      const modeVoiceHint =
        activeMode === 'ultron'
          ? /(daniel|google uk english male|david|mark|alex|male|guy)/i
          : activeMode === 'jarvis'
            ? /(google uk english|daniel|arthur|oliver|serena|samantha|aria)/i
            : /(kyoko|o-ren|haruka|nanami|female|samantha|victoria|google us english|aria|jenny|zira)/i;

      const chosen =
        (desiredName ? voices.find((v) => v.name === desiredName) : undefined) ??
        voices.find((v) => isEnglishOrJapaneseVoice(v.lang) && modeVoiceHint.test(v.name)) ??
        voices.find((v) => isEnglishOrJapaneseVoice(v.lang));

      if (chosen) {
        utterance.voice = chosen;
        utterance.lang = chosen.lang;
      }

      utterance.onend = () => {
        if (seq === playbackSeqRef.current) setSpeakingMessageId(null);
      };
      utterance.onerror = () => {
        if (seq === playbackSeqRef.current) setSpeakingMessageId(null);
      };

      setSpeakingMessageId(messageId);
      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported]
  );

  const playVoiceClip = useCallback(
    async (
      clipId: string,
      options?: { trimStartSec?: number; trimEndSec?: number }
    ): Promise<boolean> => {
      const labelId = `clip:${clipId}`;
      if (speakingMessageId === labelId) {
        stopSpeaking();
        return false;
      }
      stopSpeaking();
      const seq = playbackSeqRef.current;
      const blob = await getVoiceClipBlob(clipId);
      if (!blob || seq !== playbackSeqRef.current) return false;
      return await playBlobInternal(blob, labelId, seq, options?.trimStartSec, options?.trimEndSec);
    },
    [playBlobInternal, speakingMessageId, stopSpeaking]
  );

  const speakText = useCallback(
    (
      text: string,
      messageId: string,
      override?: {
        voiceName?: string;
        speechRate?: number;
        pitch?: number;
        mode?: AssistantMode;
        forceSystemVoice?: boolean;
        forceCustomTts?: boolean;
        preClipId?: string;
      }
    ) => {
      if (speakingMessageId === messageId) {
        stopSpeaking();
        return;
      }

      stopSpeaking();
      const seq = playbackSeqRef.current;
      const cleaned = stripMarkdownForSpeech(text);
      if (!cleaned && !override?.preClipId) return;

      const runPlayback = async () => {
        // 1) Play optional matched Voice Studio clip first (if provided)
        if (override?.preClipId) {
          const clipBlob = await getVoiceClipBlob(override.preClipId);
          if (clipBlob && seq === playbackSeqRef.current) {
            await playBlobInternal(clipBlob, messageId, seq);
          }
        }

        if (!cleaned || seq !== playbackSeqRef.current) return;

        // 2) Try Custom TTS provider if configured (unless caller forced system voice)
        const customTts = optsRef.current.customTts;
        const sessionToken = optsRef.current.sessionToken;
        const shouldUseCustom =
          Boolean(customTts?.configured && sessionToken) && !override?.forceSystemVoice;

        if (shouldUseCustom) {
          const activeMode = override?.mode ?? optsRef.current.mode;
          const modePreset =
            optsRef.current.voicePresets?.[activeMode] ?? DEFAULT_VOICE_PRESETS[activeMode];
          const speed = override?.speechRate ?? modePreset.rate ?? optsRef.current.speechRate;

          const controller = new AbortController();
          ttsAbortRef.current = controller;
          setSpeakingMessageId(messageId);

          try {
            const res = await fetch('/api/tts/speak', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${sessionToken}`,
              },
              signal: controller.signal,
              body: JSON.stringify({
                text: cleaned.slice(0, 1400),
                speed,
              }),
            });

            if (seq !== playbackSeqRef.current) return;

            if (res.ok && !(res.headers.get('content-type') || '').includes('application/json')) {
              const usageHeader = Number(res.headers.get('x-sentinel-tts-usage') || 0);
              if (usageHeader > 0) {
                optsRef.current.onCustomTtsUsage?.(usageHeader);
              }
              const audioBlob = await res.blob();
              if (seq !== playbackSeqRef.current) return;
              const played = await playBlobInternal(audioBlob, messageId, seq);
              if (played) return;
            } else {
              const errData = (await res.json().catch(() => ({}))) as { error?: string };
              const reason = errData.error || `Custom TTS HTTP ${res.status}`;
              optsRef.current.onCustomTtsFallback?.(reason);
              if (override?.forceCustomTts) {
                setSpeechError(`Custom TTS failed (${reason}). Fell back to system voice.`);
              }
            }
          } catch (err) {
            if (seq !== playbackSeqRef.current) return;
            if (!(err instanceof Error && err.name === 'AbortError')) {
              const reason = err instanceof Error ? err.message : 'Custom TTS network error';
              optsRef.current.onCustomTtsFallback?.(reason);
            }
          } finally {
            if (ttsAbortRef.current === controller) {
              ttsAbortRef.current = null;
            }
          }
        }

        // 3) Free browser system voice (default or automatic fallback)
        if (seq === playbackSeqRef.current) {
          speakWithSystemVoice(cleaned, messageId, seq, override);
        }
      };

      void runPlayback();
    },
    [playBlobInternal, speakWithSystemVoice, speakingMessageId, stopSpeaking]
  );

  return {
    sttSupported,
    ttsSupported,
    availableVoices,
    isListening,
    speakingMessageId,
    isSpeaking: speakingMessageId !== null,
    speechError,
    clearSpeechError: () => setSpeechError(null),
    toggleListening,
    stopListening,
    speakText,
    playVoiceClip,
    stopSpeaking,
  };
}
