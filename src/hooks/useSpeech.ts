/**
 * Browser Speech-to-Text (Web Speech Recognition) and Text-to-Speech (SpeechSynthesis)
 * with voice selection, playback speed control, and instant stop support.
 * Zero paid APIs required — runs natively on Android Chrome & desktop browsers.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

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

export function useSpeech(
  onTranscript: (text: string) => void,
  options?: { voiceName?: string; speechRate?: number }
) {
  const [isListening, setIsListening] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [availableVoices, setAvailableVoices] = useState<VoiceOption[]>([]);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const voiceNameRef = useRef(options?.voiceName ?? '');
  const speechRateRef = useRef(options?.speechRate ?? 1.0);
  voiceNameRef.current = options?.voiceName ?? '';
  speechRateRef.current = options?.speechRate ?? 1.0;

  const sttSupported = Boolean(getSpeechRecognitionCtor());
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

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
      if (ttsSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [ttsSupported]);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechError('Voice input is not supported in this browser. Try Chrome on Android or desktop.');
      return;
    }

    setSpeechError(null);
    if (ttsSupported) {
      window.speechSynthesis.cancel();
      setSpeakingMessageId(null);
    }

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
  }, [ttsSupported]);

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

  const stopSpeaking = useCallback(() => {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setSpeakingMessageId(null);
  }, [ttsSupported]);

  const speakText = useCallback(
    (text: string, messageId: string, override?: { voiceName?: string; speechRate?: number }) => {
      if (!ttsSupported) return;

      if (speakingMessageId === messageId) {
        window.speechSynthesis.cancel();
        setSpeakingMessageId(null);
        return;
      }

      window.speechSynthesis.cancel();
      const cleaned = stripMarkdownForSpeech(text);
      if (!cleaned) return;

      const utterance = new SpeechSynthesisUtterance(cleaned);
      const rate = override?.speechRate ?? speechRateRef.current;
      utterance.rate = Math.max(0.5, Math.min(2.0, rate || 1.0));
      utterance.pitch = 1.04;

      const voices = window.speechSynthesis.getVoices();
      const desiredName = override?.voiceName ?? voiceNameRef.current;
      const chosen =
        (desiredName ? voices.find((v) => v.name === desiredName) : undefined) ??
        voices.find(
          (v) =>
            /en/i.test(v.lang) &&
            /(female|samantha|victoria|google us english|aria|jenny|kyoko|zira)/i.test(v.name)
        ) ??
        voices.find((v) => /en/i.test(v.lang));

      if (chosen) {
        utterance.voice = chosen;
      }

      utterance.onend = () => setSpeakingMessageId(null);
      utterance.onerror = () => setSpeakingMessageId(null);

      setSpeakingMessageId(messageId);
      window.speechSynthesis.speak(utterance);
    },
    [speakingMessageId, ttsSupported]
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
    stopSpeaking,
  };
}
