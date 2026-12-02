/**
 * SENTINEL Voice Studio Panel (Settings > Voice — Part 2A).
 *
 * Includes:
 * 1. Mandatory Voice Rights Attestation ("I own or have the rights to every voice I import")
 * 2. In-App Voice Recorder with real-time level meter, preview, start/end trim (WAV), naming & save
 * 3. Clip Library (IndexedDB) + import (.wav/.mp3/.m4a/.ogg/.zip packs), replace, preview, export .zip, delete
 * 4. Per-Mode TTS Presets (JARVIS / MIX / ULTRON) defaulting to English & Japanese voices + Android TTS hint
 * 5. Custom TTS Provider Slot (OpenAI-compatible speech endpoint, encrypted server key, usage counter, auto-fallback)
 * 6. Optional On-Device Neural Voice (Piper .onnx + .json) local metadata checker (honestly marked Partial)
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  Mic,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MODE_META, type AssistantMode, type PersonaConfig } from '../../shared/persona';
import {
  DEFAULT_VOICE_PRESETS,
  VOICE_CLIP_EVENTS,
  type CustomTtsStatus,
  type VoiceClipEvent,
  type VoiceClipModeScope,
  type VoicePackClipMeta,
  type VoicePresetsByMode,
} from '../../shared/workflows';
import { isEnglishOrJapaneseVoice, type VoiceOption } from '../hooks/useSpeech';
import {
  deleteVoiceClip,
  exportVoicePackZip,
  importVoiceClipsFromFiles,
  listVoiceClips,
  measureAudioDuration,
  replaceVoiceClipAudio,
  saveVoiceClip,
  trimAudioBlobToWav,
  updateVoiceClipMeta,
} from '../lib/voiceStore';

interface VoiceStudioPanelProps {
  persona: PersonaConfig;
  sessionToken: string;
  availableVoices: VoiceOption[];
  ttsSupported: boolean;
  isSpeaking: boolean;
  speakingMessageId: string | null;
  voiceClips: VoicePackClipMeta[];
  ttsProvider: CustomTtsStatus;
  onUpdatePersona: (next: PersonaConfig) => Promise<void> | void;
  onVoiceClipsChanged: (clips: VoicePackClipMeta[]) => void;
  onTtsProviderUpdated: (status: CustomTtsStatus) => void;
  onPreviewModeVoice: (mode: AssistantMode) => void;
  onTestCustomTts: () => void;
  onPlayClip: (clipId: string) => Promise<boolean>;
  onStopSpeaking: () => void;
}

const EVENT_LABELS: Record<VoiceClipEvent, string> = {
  greeting: 'Greeting',
  happy: 'Happy',
  jealous: 'Jealous',
  'annoyed-cute': 'Annoyed (Cute)',
  sad: 'Sad',
  goodbye: 'Goodbye',
  thinking: 'Thinking',
  error: 'Error',
  teasing: 'Teasing',
  kind: 'Kind / Gentle',
};

const MODE_SCOPE_OPTIONS: Array<{ id: VoiceClipModeScope; label: string }> = [
  { id: 'all', label: 'All Modes' },
  { id: 'jarvis', label: 'JARVIS' },
  { id: 'mix', label: 'MIX' },
  { id: 'ultron', label: 'ULTRON' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const VoiceStudioPanel: React.FC<VoiceStudioPanelProps> = ({
  persona,
  sessionToken,
  availableVoices,
  ttsSupported,
  isSpeaking,
  speakingMessageId,
  voiceClips,
  ttsProvider,
  onUpdatePersona,
  onVoiceClipsChanged,
  onTtsProviderUpdated,
  onPreviewModeVoice,
  onTestCustomTts,
  onPlayClip,
  onStopSpeaking,
}) => {
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice list language filter (defaults to English + Japanese voices)
  const [showAllLanguages, setShowAllLanguages] = useState(false);

  // --- In-App Recorder & Trimmer State ---
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [draftBlob, setDraftBlob] = useState<Blob | null>(null);
  const [draftDuration, setDraftDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [draftName, setDraftName] = useState('');
  const [draftEvent, setDraftEvent] = useState<VoiceClipEvent>('greeting');
  const [draftMode, setDraftMode] = useState<VoiceClipModeScope>('mix');
  const [isPreviewingDraft, setIsPreviewingDraft] = useState(false);
  const [trimmingBusy, setTrimmingBusy] = useState(false);
  const [savingClipBusy, setSavingClipBusy] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const draftAudioRef = useRef<HTMLAudioElement | null>(null);
  const draftAudioUrlRef = useRef<string | null>(null);

  // --- Import / Replace File Inputs ---
  const [importEvent, setImportEvent] = useState<VoiceClipEvent>('happy');
  const [importMode, setImportMode] = useState<VoiceClipModeScope>('all');
  const [importBusy, setImportBusy] = useState(false);
  const [replaceClipId, setReplaceClipId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  // --- Custom TTS Provider Form ---
  const [ttsName, setTtsName] = useState(ttsProvider.name || 'Custom TTS API');
  const [ttsBaseUrl, setTtsBaseUrl] = useState(ttsProvider.baseUrl || '');
  const [ttsModel, setTtsModel] = useState(ttsProvider.model || 'tts-1');
  const [ttsVoice, setTtsVoice] = useState(ttsProvider.voice || 'alloy');
  const [ttsApiKey, setTtsApiKey] = useState('');
  const [ttsBusy, setTtsBusy] = useState(false);

  // --- Optional Piper ONNX Local Inspector (Honest Partial) ---
  const [piperModelInfo, setPiperModelInfo] = useState<{
    onnxName?: string;
    onnxSize?: number;
    jsonName?: string;
    sampleRate?: number;
    phonemeType?: string;
    language?: string;
    speakers?: number;
  } | null>(null);
  const piperInputRef = useRef<HTMLInputElement | null>(null);

  const rightsConfirmed = Boolean(persona.voiceRightsConfirmed);

  const voicePresets: VoicePresetsByMode = useMemo(
    () => ({
      jarvis: { ...DEFAULT_VOICE_PRESETS.jarvis, ...(persona.voicePresets?.jarvis ?? {}) },
      mix: { ...DEFAULT_VOICE_PRESETS.mix, ...(persona.voicePresets?.mix ?? {}) },
      ultron: { ...DEFAULT_VOICE_PRESETS.ultron, ...(persona.voicePresets?.ultron ?? {}) },
    }),
    [persona.voicePresets]
  );

  const filteredVoices = useMemo(() => {
    if (showAllLanguages) return availableVoices;
    const enJa = availableVoices.filter((v) => isEnglishOrJapaneseVoice(v.lang));
    return enJa.length > 0 ? enJa : availableVoices;
  }, [availableVoices, showAllLanguages]);

  const hasJapaneseVoice = useMemo(
    () => availableVoices.some((v) => /^ja\b/i.test(v.lang)),
    [availableVoices]
  );

  useEffect(() => {
    setTtsName(ttsProvider.name || 'Custom TTS API');
    setTtsBaseUrl(ttsProvider.baseUrl || '');
    setTtsModel(ttsProvider.model || 'tts-1');
    setTtsVoice(ttsProvider.voice || 'alloy');
  }, [ttsProvider.name, ttsProvider.baseUrl, ttsProvider.model, ttsProvider.voice]);

  const stopDraftPreview = () => {
    if (draftAudioRef.current) {
      try {
        draftAudioRef.current.pause();
        draftAudioRef.current.src = '';
      } catch {
        // Ignore
      }
      draftAudioRef.current = null;
    }
    if (draftAudioUrlRef.current) {
      URL.revokeObjectURL(draftAudioUrlRef.current);
      draftAudioUrlRef.current = null;
    }
    setIsPreviewingDraft(false);
  };

  const cleanupRecorderResources = () => {
    if (levelRafRef.current !== null) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setMicLevel(0);
  };

  useEffect(() => {
    return () => {
      cleanupRecorderResources();
      stopDraftPreview();
    };
  }, []);

  const refreshClipsFromDb = async () => {
    const next = await listVoiceClips();
    onVoiceClipsChanged(next);
  };

  // --- 1. Voice Recorder ---
  const handleStartRecording = async () => {
    setErrorMsg(null);
    setNotice(null);
    if (!rightsConfirmed) {
      setErrorMsg('Please confirm the voice rights checkbox at the top before recording.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('In-app audio recording is unavailable in this browser.');
      return;
    }

    onStopSpeaking();
    stopDraftPreview();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      // Live audio level meter
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const sampleLevel = () => {
          analyser.getByteTimeDomainData(dataArray);
          let sumSq = 0;
          for (let i = 0; i < dataArray.length; i += 1) {
            const v = (dataArray[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / dataArray.length);
          setMicLevel(Math.min(100, Math.round(rms * 320)));
          levelRafRef.current = requestAnimationFrame(sampleLevel);
        };
        levelRafRef.current = requestAnimationFrame(sampleLevel);
      }

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        cleanupRecorderResources();
        setIsRecording(false);
        const rawBlob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (rawBlob.size === 0) {
          setErrorMsg('Recording was empty. Try speaking closer to the microphone.');
          return;
        }
        const dur = await measureAudioDuration(rawBlob).catch(() => Math.max(0.5, recordSeconds));
        setDraftBlob(rawBlob);
        setDraftDuration(dur);
        setTrimStart(0);
        setTrimEnd(dur);
        setDraftName((prev) => prev || `My ${EVENT_LABELS[draftEvent]} clip`);
        setNotice('Recording ready! Preview, trim start/end if needed, and save.');
      };

      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setIsRecording(true);
      recorder.start(150);

      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        setRecordSeconds(elapsed);
        if (elapsed >= 30) {
          recorder.stop();
        }
      }, 100);
    } catch (err) {
      cleanupRecorderResources();
      setIsRecording(false);
      setErrorMsg(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow microphone access in browser settings.'
          : 'Could not start microphone recording.'
      );
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handlePreviewDraft = () => {
    if (!draftBlob) return;
    if (isPreviewingDraft) {
      stopDraftPreview();
      return;
    }
    onStopSpeaking();
    stopDraftPreview();

    const url = URL.createObjectURL(draftBlob);
    draftAudioUrlRef.current = url;
    const audio = new Audio(url);
    draftAudioRef.current = audio;

    audio.onloadedmetadata = () => {
      if (trimStart > 0 && trimStart < audio.duration) {
        try {
          audio.currentTime = trimStart;
        } catch {
          // Ignore
        }
      }
    };
    audio.ontimeupdate = () => {
      if (trimEnd > 0 && audio.currentTime >= trimEnd) {
        stopDraftPreview();
      }
    };
    audio.onended = () => stopDraftPreview();
    audio.onerror = () => stopDraftPreview();

    setIsPreviewingDraft(true);
    void audio.play().catch(() => stopDraftPreview());
  };

  const handleApplyTrim = async () => {
    if (!draftBlob || trimmingBusy) return;
    setTrimmingBusy(true);
    setErrorMsg(null);
    stopDraftPreview();
    try {
      const trimmed = await trimAudioBlobToWav(draftBlob, trimStart, trimEnd);
      setDraftBlob(trimmed.blob);
      setDraftDuration(trimmed.durationSec);
      setTrimStart(0);
      setTrimEnd(trimmed.durationSec);
      setNotice(`Trimmed cleanly to ${trimmed.durationSec.toFixed(2)}s WAV.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to trim audio.');
    } finally {
      setTrimmingBusy(false);
    }
  };

  const handleSaveDraftClip = async () => {
    if (!draftBlob || savingClipBusy) return;
    if (!rightsConfirmed) {
      setErrorMsg('Please confirm the voice rights checkbox before saving clips.');
      return;
    }
    setSavingClipBusy(true);
    setErrorMsg(null);
    stopDraftPreview();
    try {
      let finalBlob = draftBlob;
      let finalDuration = draftDuration;
      const needsTrim = trimStart > 0.05 || (draftDuration > 0 && trimEnd < draftDuration - 0.05);
      if (needsTrim) {
        const trimmed = await trimAudioBlobToWav(draftBlob, trimStart, trimEnd);
        finalBlob = trimmed.blob;
        finalDuration = trimmed.durationSec;
      }

      await saveVoiceClip(
        {
          name: draftName.trim() || `${EVENT_LABELS[draftEvent]} clip`,
          event: draftEvent,
          mode: draftMode,
          durationSec: finalDuration,
        },
        finalBlob
      );
      await refreshClipsFromDb();
      setDraftBlob(null);
      setDraftDuration(0);
      setTrimStart(0);
      setTrimEnd(0);
      setDraftName('');
      setNotice('Voice clip saved to IndexedDB! It will also be included in JSON backups.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save voice clip.');
    } finally {
      setSavingClipBusy(false);
    }
  };

  // --- 2. Import / Replace / Export / Delete Clips ---
  const handleImportClips = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    if (!rightsConfirmed) {
      setErrorMsg('Please confirm the voice rights checkbox before importing audio clips or packs.');
      return;
    }
    setImportBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await importVoiceClipsFromFiles(files, importEvent, importMode);
      await refreshClipsFromDb();
      if (res.imported.length > 0) {
        setNotice(
          `Imported ${res.imported.length} clip${res.imported.length > 1 ? 's' : ''}.${
            res.skipped.length > 0 ? ` Skipped: ${res.skipped.join(', ')}` : ''
          }`
        );
      } else {
        setErrorMsg(
          res.skipped.length > 0
            ? `No clips imported. ${res.skipped.join('; ')}`
            : 'No supported audio files found.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImportBusy(false);
    }
  };

  const handleReplaceClipFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !replaceClipId) return;
    if (!rightsConfirmed) {
      setErrorMsg('Please confirm the voice rights checkbox first.');
      return;
    }
    setErrorMsg(null);
    try {
      await replaceVoiceClipAudio(replaceClipId, file);
      await refreshClipsFromDb();
      setNotice('Clip audio replaced.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not replace audio.');
    } finally {
      setReplaceClipId(null);
    }
  };

  const handleExportVoicePack = async () => {
    if (voiceClips.length === 0) return;
    setErrorMsg(null);
    try {
      const zipBlob = await exportVoicePackZip(voiceClips);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sentinel-voice-pack-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${voiceClips.length} voice clip(s) as a .zip voice pack.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not export voice pack.');
    }
  };

  // --- 3. Per-Mode TTS Presets ---
  const updateModePreset = (
    modeKey: AssistantMode,
    patch: Partial<{ voiceName: string; pitch: number; rate: number }>
  ) => {
    const nextPresets: VoicePresetsByMode = {
      ...voicePresets,
      [modeKey]: {
        ...voicePresets[modeKey],
        ...patch,
      },
    };
    void onUpdatePersona({
      ...persona,
      voicePresets: nextPresets,
    });
  };

  // --- 4. Custom TTS Provider ---
  const handleSaveCustomTts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ttsBusy) return;
    setTtsBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await fetch('/api/providers/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          name: ttsName.trim(),
          baseUrl: ttsBaseUrl.trim(),
          model: ttsModel.trim(),
          voice: ttsVoice.trim(),
          apiKey: ttsApiKey.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ttsProvider?: CustomTtsStatus;
        error?: string;
      };
      if (!res.ok || !data.ttsProvider) {
        throw new Error(data.error || 'Could not configure Custom TTS provider.');
      }
      onTtsProviderUpdated(data.ttsProvider);
      setTtsApiKey('');
      setNotice('Custom TTS provider saved securely (API key encrypted server-side).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save Custom TTS provider.');
    } finally {
      setTtsBusy(false);
    }
  };

  const handleDisableCustomTts = async () => {
    setTtsBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/providers/tts', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as { ttsProvider?: CustomTtsStatus };
      if (res.ok && data.ttsProvider) {
        onTtsProviderUpdated(data.ttsProvider);
        setNotice('Custom TTS disabled. Using free system voice.');
      }
    } finally {
      setTtsBusy(false);
    }
  };

  // --- 5. Optional Piper ONNX Local Inspector (Honest Partial) ---
  const handleInspectPiperFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const nextInfo: NonNullable<typeof piperModelInfo> = { ...(piperModelInfo ?? {}) };
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.onnx')) {
        nextInfo.onnxName = file.name;
        nextInfo.onnxSize = file.size;
      } else if (file.name.toLowerCase().endsWith('.json')) {
        nextInfo.jsonName = file.name;
        try {
          const parsed = JSON.parse(await file.text()) as {
            audio?: { sample_rate?: number };
            phoneme_type?: string;
            language?: { code?: string; name_english?: string };
            num_speakers?: number;
          };
          nextInfo.sampleRate = parsed.audio?.sample_rate;
          nextInfo.phonemeType = parsed.phoneme_type;
          nextInfo.language = parsed.language?.name_english || parsed.language?.code;
          nextInfo.speakers = parsed.num_speakers;
        } catch {
          setErrorMsg('Could not parse Piper .onnx.json metadata file.');
        }
      }
    }
    setPiperModelInfo(nextInfo);
    setNotice(
      'Piper voice package inspected locally. Full on-device Piper synthesis is marked Partial in the System Map (requires native espeak-ng phonemization).'
    );
  };

  return (
    <div className="space-y-5">
      {/* Feedback Banners */}
      {notice && (
        <div className="holo-panel-elevated px-4 py-3 text-xs sm:text-sm text-slate-100 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs text-slate-400 hover:text-white shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="border border-rose-500/40 bg-rose-950/35 px-4 py-3 text-xs sm:text-sm text-rose-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs text-rose-300 hover:text-white shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. Mandatory Voice Rights Attestation */}
      <section className="holo-panel p-4 sm:p-5 space-y-3 border border-[var(--hud-border-strong)]">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 hud-accent-text shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="holo-heading text-sm font-bold text-white uppercase">
              Voice Rights &amp; Consent
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Only record your own voice or import clips/packs you legally own or have permission to
              use. Never clone or impersonate another person&apos;s voice without consent.
            </p>
          </div>
        </div>

        <label className="flex items-start gap-3 p-3 bg-black/40 border border-white/10 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={rightsConfirmed}
            onChange={(e) =>
              void onUpdatePersona({ ...persona, voiceRightsConfirmed: e.target.checked })
            }
            className="mt-0.5 w-4 h-4 accent-[var(--hud-accent)] shrink-0"
          />
          <span className="text-xs sm:text-sm text-slate-100 font-medium">
            I own or have the rights to every voice I import
          </span>
        </label>
      </section>

      {/* 2. In-App Voice Recorder & Trimmer */}
      <section className="holo-panel p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="holo-heading text-sm font-bold text-white uppercase">
              Record My Own Voice
            </h2>
            <p className="text-xs text-slate-400">
              Record short reactions (up to 30s), trim start/end, preview, and map to a mood or event.
            </p>
          </div>
          {isSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="min-h-[34px] px-2.5 border border-rose-400/40 bg-rose-500/20 text-rose-200 text-xs flex items-center gap-1 shrink-0"
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          )}
        </div>

        {/* Mic Controls + Real-Time Level Meter */}
        <div className="flex flex-wrap items-center gap-3">
          {!isRecording ? (
            <button
              type="button"
              disabled={!rightsConfirmed}
              onClick={() => void handleStartRecording()}
              className="min-h-[44px] px-4 hud-accent-btn text-xs font-display font-bold uppercase tracking-wider flex items-center gap-2 disabled:opacity-40"
            >
              <Mic className="w-4 h-4" />
              <span>Start Recording</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopRecording}
              className="min-h-[44px] px-4 bg-rose-600 hover:bg-rose-500 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-2"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop ({recordSeconds.toFixed(1)}s)</span>
            </button>
          )}

          {/* Level meter bar */}
          <div className="flex-1 min-w-[140px] space-y-1">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
              <span>INPUT LEVEL</span>
              <span className="tabular-nums">{isRecording ? `${micLevel}%` : 'IDLE'}</span>
            </div>
            <div className="h-2.5 bg-black/55 border border-white/10 overflow-hidden">
              <div
                className="h-full transition-all duration-75"
                style={{
                  width: `${isRecording ? Math.max(4, micLevel) : 0}%`,
                  background:
                    micLevel > 80
                      ? '#FF1744'
                      : 'linear-gradient(90deg, var(--hud-accent), var(--hud-accent-2))',
                }}
              />
            </div>
          </div>
        </div>

        {/* Draft Preview + Trim + Save */}
        {draftBlob && (
          <div className="p-3.5 bg-black/45 border border-[var(--hud-border-strong)] space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-mono hud-accent-text">
                RECORDING READY · {draftDuration.toFixed(2)}s · {formatBytes(draftBlob.size)}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePreviewDraft}
                  className="min-h-[34px] px-3 border border-white/15 bg-white/6 hover:bg-white/12 text-xs text-white flex items-center gap-1.5"
                >
                  {isPreviewingDraft ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{isPreviewingDraft ? 'Stop' : 'Preview'}</span>
                </button>
                <button
                  type="button"
                  disabled={trimmingBusy || draftDuration <= 0.2}
                  onClick={() => void handleApplyTrim()}
                  className="min-h-[34px] px-3 border border-white/15 bg-white/6 hover:bg-white/12 text-xs text-slate-200 flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>{trimmingBusy ? 'Trimming…' : 'Apply Trim'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopDraftPreview();
                    setDraftBlob(null);
                  }}
                  className="min-h-[34px] px-2.5 border border-rose-500/35 text-rose-300 text-xs"
                  aria-label="Discard draft recording"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Trim Start / End Sliders */}
            {draftDuration > 0.2 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono text-slate-400">
                    <span>TRIM START</span>
                    <span className="hud-accent-text">{trimStart.toFixed(2)}s</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.1, draftDuration - 0.15)}
                    step={0.05}
                    value={trimStart}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setTrimStart(val);
                      if (val >= trimEnd - 0.1) {
                        setTrimEnd(Math.min(draftDuration, val + 0.15));
                      }
                    }}
                    className="w-full accent-[var(--hud-accent)]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono text-slate-400">
                    <span>TRIM END</span>
                    <span className="hud-accent-text">{trimEnd.toFixed(2)}s</span>
                  </div>
                  <input
                    type="range"
                    min={Math.min(draftDuration, trimStart + 0.1)}
                    max={draftDuration}
                    step={0.05}
                    value={trimEnd}
                    onChange={(e) => setTrimEnd(Number(e.target.value))}
                    className="w-full accent-[var(--hud-accent)]"
                  />
                </label>
              </div>
            )}

            {/* Name + Event + Mode + Save */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Clip name (e.g. Ohayo senpai)"
                className="min-h-[42px] bg-black/50 border border-white/12 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
              />
              <select
                value={draftEvent}
                onChange={(e) => setDraftEvent(e.target.value as VoiceClipEvent)}
                aria-label="Clip mood or event"
                className="min-h-[42px] bg-black/50 border border-white/12 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
              >
                {VOICE_CLIP_EVENTS.map((ev) => (
                  <option key={ev} value={ev}>
                    Event: {EVENT_LABELS[ev]}
                  </option>
                ))}
              </select>
              <select
                value={draftMode}
                onChange={(e) => setDraftMode(e.target.value as VoiceClipModeScope)}
                aria-label="Clip mode scope"
                className="min-h-[42px] bg-black/50 border border-white/12 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
              >
                {MODE_SCOPE_OPTIONS.map((m) => (
                  <option key={m.id} value={m.id}>
                    Mode: {m.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={savingClipBusy || !rightsConfirmed}
              onClick={() => void handleSaveDraftClip()}
              className="min-h-[42px] px-4 hud-accent-btn text-xs font-display font-bold uppercase tracking-wider disabled:opacity-40"
            >
              {savingClipBusy ? 'Saving to IndexedDB…' : 'Save Clip'}
            </button>
          </div>
        )}
      </section>

      {/* 3. Voice Clip Library & Pack Import / Export */}
      <section className="holo-panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="holo-heading text-sm font-bold text-white uppercase">
              Voice Clips &amp; Packs ({voiceClips.length})
            </h2>
            <p className="text-xs text-slate-400">
              Import <span className="font-mono">.wav/.mp3/.m4a/.ogg</span> clips or{' '}
              <span className="font-mono">.zip</span> voice packs. SENTINEL plays a matching clip with
              her reply when the mood/event and mode match. Stored in IndexedDB &amp; included in JSON
              backups.
            </p>
          </div>
          {voiceClips.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExportVoicePack()}
              className="min-h-[38px] px-3 border border-white/15 bg-white/6 hover:bg-white/12 text-xs text-slate-100 flex items-center gap-1.5 shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .zip Pack</span>
            </button>
          )}
        </div>

        {/* Default Mapping + Import Button */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={importEvent}
            onChange={(e) => setImportEvent(e.target.value as VoiceClipEvent)}
            aria-label="Default event for imported clips"
            className="min-h-[40px] bg-black/50 border border-white/12 px-2.5 text-xs text-slate-200"
          >
            {VOICE_CLIP_EVENTS.map((ev) => (
              <option key={ev} value={ev}>
                Default: {EVENT_LABELS[ev]}
              </option>
            ))}
          </select>
          <select
            value={importMode}
            onChange={(e) => setImportMode(e.target.value as VoiceClipModeScope)}
            aria-label="Default mode for imported clips"
            className="min-h-[40px] bg-black/50 border border-white/12 px-2.5 text-xs text-slate-200"
          >
            {MODE_SCOPE_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>
                Mode: {m.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!rightsConfirmed || importBusy}
            onClick={() => importInputRef.current?.click()}
            className="min-h-[40px] px-3.5 hud-accent-btn text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{importBusy ? 'Importing…' : 'Import Audio / .zip Pack'}</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            multiple
            accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.zip,application/zip"
            onChange={handleImportClips}
            className="hidden"
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
            onChange={handleReplaceClipFile}
            className="hidden"
          />
        </div>

        {/* Clip Cards */}
        {voiceClips.length === 0 ? (
          <div className="p-4 bg-black/35 border border-white/10 text-xs text-slate-400">
            No voice clips saved yet. Record your own above or import audio files / a{' '}
            <span className="font-mono">.zip</span> voice pack.
          </div>
        ) : (
          <div className="space-y-2.5">
            {voiceClips.map((clip) => {
              const playing = speakingMessageId === `clip:${clip.id}`;
              return (
                <div
                  key={clip.id}
                  className="p-3 bg-black/40 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void onPlayClip(clip.id)}
                      aria-label={playing ? `Stop ${clip.name}` : `Play ${clip.name}`}
                      className={`w-9 h-9 flex items-center justify-center shrink-0 border transition-colors ${
                        playing
                          ? 'border-[var(--hud-accent)] bg-[var(--hud-accent-soft)] hud-accent-text'
                          : 'border-white/15 bg-white/5 text-white hover:bg-white/12'
                      }`}
                    >
                      {playing ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-medium text-white truncate">
                        {clip.name}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {clip.durationSec ? `${clip.durationSec.toFixed(1)}s · ` : ''}
                        {formatBytes(clip.sizeBytes)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={clip.event}
                      aria-label={`Event for ${clip.name}`}
                      onChange={async (e) => {
                        await updateVoiceClipMeta(clip.id, {
                          event: e.target.value as VoiceClipEvent,
                        });
                        await refreshClipsFromDb();
                      }}
                      className="min-h-[34px] bg-black/55 border border-white/12 px-2 text-[11px] text-slate-200"
                    >
                      {VOICE_CLIP_EVENTS.map((ev) => (
                        <option key={ev} value={ev}>
                          {EVENT_LABELS[ev]}
                        </option>
                      ))}
                    </select>

                    <select
                      value={clip.mode}
                      aria-label={`Mode for ${clip.name}`}
                      onChange={async (e) => {
                        await updateVoiceClipMeta(clip.id, {
                          mode: e.target.value as VoiceClipModeScope,
                        });
                        await refreshClipsFromDb();
                      }}
                      className="min-h-[34px] bg-black/55 border border-white/12 px-2 text-[11px] text-slate-200"
                    >
                      {MODE_SCOPE_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={!rightsConfirmed}
                      title="Replace audio file"
                      onClick={() => {
                        setReplaceClipId(clip.id);
                        replaceInputRef.current?.click();
                      }}
                      className="min-h-[34px] px-2.5 border border-white/12 bg-white/5 hover:bg-white/10 text-[11px] text-slate-300 flex items-center gap-1 disabled:opacity-40"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Replace</span>
                    </button>

                    <button
                      type="button"
                      title="Delete clip"
                      onClick={async () => {
                        await deleteVoiceClip(clip.id);
                        await refreshClipsFromDb();
                        setNotice(`Deleted "${clip.name}".`);
                      }}
                      className="min-h-[34px] px-2 border border-rose-500/30 text-rose-300 hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Per-Mode TTS Presets (JARVIS / MIX / ULTRON) */}
      <section className="holo-panel p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="holo-heading text-sm font-bold text-white uppercase">
              Per-Mode System Voice Presets
            </h2>
            <p className="text-xs text-slate-400">
              Give JARVIS, MIX, and ULTRON distinct system voices, pitch, and speed (100% free).
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={persona.voiceEnabled}
            aria-label="Auto-speak replies"
            onClick={() => void onUpdatePersona({ ...persona, voiceEnabled: !persona.voiceEnabled })}
            className="min-h-[40px] min-w-[52px] flex items-center justify-end shrink-0"
          >
            <span
              className={`w-12 h-7 rounded-full transition-colors flex items-center px-1 ${
                persona.voiceEnabled ? 'bg-[var(--hud-accent-strong)]' : 'bg-slate-700'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  persona.voiceEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>

        {/* Language filter + Android Japanese TTS install hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[11px] text-slate-400">
            Showing {filteredVoices.length} voice{filteredVoices.length === 1 ? '' : 's'} (
            {showAllLanguages ? 'All languages' : 'English & Japanese default'})
          </span>
          <button
            type="button"
            onClick={() => setShowAllLanguages((prev) => !prev)}
            className="min-h-[32px] px-2.5 border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] text-slate-200"
          >
            {showAllLanguages ? 'Filter to EN / JA only' : 'Show all languages'}
          </button>
        </div>

        <div className="p-3 bg-black/40 border border-white/10 text-[11px] text-slate-300 leading-relaxed space-y-1">
          <div className="font-mono uppercase tracking-wider hud-accent-text">
            {hasJapaneseVoice
              ? 'Japanese TTS voice detected on this device'
              : 'Tip: Install Japanese voice data on Android'}
          </div>
          <p className="text-slate-400">
            For richer Japanese/anime pronunciation on Android, open{' '}
            <strong className="text-slate-200">
              Android Settings → System / Accessibility → Text-to-speech output → Speech Services by
              Google → Install voice data → Japanese
            </strong>
            , then reload SENTINEL.
          </p>
        </div>

        <div className="space-y-3">
          {(['jarvis', 'mix', 'ultron'] as AssistantMode[]).map((modeKey) => {
            const meta = MODE_META[modeKey];
            const preset = voicePresets[modeKey];
            return (
              <div
                key={modeKey}
                className="p-3.5 bg-black/40 border space-y-3"
                style={{ borderColor: `${meta.accentHex}44` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="font-display text-xs font-bold tracking-wider uppercase"
                      style={{ color: meta.accentHex }}
                    >
                      {meta.label}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">{meta.alignment}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!ttsSupported}
                      onClick={() => onPreviewModeVoice(modeKey)}
                      className="min-h-[32px] px-2.5 border border-white/15 bg-white/6 hover:bg-white/12 text-[11px] text-white flex items-center gap-1 disabled:opacity-40"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateModePreset(modeKey, DEFAULT_VOICE_PRESETS[modeKey])}
                      title={`Reset ${meta.label} voice preset`}
                      className="min-h-[32px] px-2 border border-white/10 text-slate-400 hover:text-white"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <select
                  value={preset.voiceName}
                  disabled={!ttsSupported}
                  aria-label={`${meta.label} system voice`}
                  onChange={(e) => updateModePreset(modeKey, { voiceName: e.target.value })}
                  className="w-full min-h-[40px] bg-black/55 border border-white/12 px-3 text-xs text-slate-100 focus:outline-none focus:border-[var(--hud-accent)] disabled:opacity-50"
                >
                  <option value="">Auto ({meta.label} default EN/JA voice)</option>
                  {filteredVoices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono text-slate-400">
                      <span>PITCH</span>
                      <span style={{ color: meta.accentHex }}>{preset.pitch.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.8}
                      step={0.02}
                      value={preset.pitch}
                      onChange={(e) => updateModePreset(modeKey, { pitch: Number(e.target.value) })}
                      className="w-full accent-[var(--hud-accent)]"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono text-slate-400">
                      <span>SPEED</span>
                      <span style={{ color: meta.accentHex }}>{preset.rate.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.02}
                      value={preset.rate}
                      onChange={(e) => updateModePreset(modeKey, { rate: Number(e.target.value) })}
                      className="w-full accent-[var(--hud-accent)]"
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Custom TTS Provider Slot (OpenAI-compatible / BYO) */}
      <section className="holo-panel p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <h2 className="holo-heading text-sm font-bold text-white uppercase">
            Custom TTS Provider Slot (Optional)
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Connect any OpenAI-compatible <span className="font-mono">/audio/speech</span> endpoint.
            API keys are encrypted server-side (AES-256-GCM) and never returned in plaintext. If the
            endpoint errors or hits quota limits, SENTINEL falls back automatically to your free
            system voice.
          </p>
        </div>

        {ttsProvider.configured && (
          <div className="p-3.5 bg-black/45 border border-[var(--hud-border-strong)] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 hud-accent-text shrink-0" />
                <span className="text-xs sm:text-sm font-semibold text-white">
                  {ttsProvider.name}
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] hud-accent-text">
                  ACTIVE · AUTO-FALLBACK ON
                </span>
              </div>
              <span className="text-xs font-mono text-slate-300">
                Usage: <strong className="hud-accent-text">{ttsProvider.usageCount}</strong> calls
              </span>
            </div>

            <div className="text-[11px] font-mono text-slate-400 break-all">
              {ttsProvider.baseUrl} · model={ttsProvider.model} · voice={ttsProvider.voice} · key=
              {ttsProvider.maskedKey}
            </div>

            {ttsProvider.lastError && (
              <div className="text-[11px] text-rose-200 bg-rose-950/40 border border-rose-500/30 px-2.5 py-1.5">
                Last error (fell back to system voice): {ttsProvider.lastError}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onTestCustomTts}
                className="min-h-[36px] px-3 hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Test Custom TTS</span>
              </button>
              <button
                type="button"
                disabled={ttsBusy}
                onClick={() => void handleDisableCustomTts()}
                className="min-h-[36px] px-3 border border-rose-500/35 text-rose-300 hover:bg-rose-950/40 text-xs"
              >
                Disable Custom TTS
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSaveCustomTts} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={ttsName}
              onChange={(e) => setTtsName(e.target.value)}
              placeholder="Provider name (e.g. Kokoro / OpenAI TTS)"
              className="min-h-[42px] bg-black/50 border border-white/12 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
            />
            <input
              type="url"
              value={ttsBaseUrl}
              onChange={(e) => setTtsBaseUrl(e.target.value)}
              placeholder="Base URL (https://.../v1)"
              required
              className="min-h-[42px] bg-black/50 border border-white/12 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
            />
            <input
              type="text"
              value={ttsModel}
              onChange={(e) => setTtsModel(e.target.value)}
              placeholder="Model (e.g. tts-1 or kokoro)"
              required
              className="min-h-[42px] bg-black/50 border border-white/12 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
            />
            <input
              type="text"
              value={ttsVoice}
              onChange={(e) => setTtsVoice(e.target.value)}
              placeholder="Voice ID (e.g. alloy, af_bella)"
              required
              className="min-h-[42px] bg-black/50 border border-white/12 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
            />
          </div>

          <input
            type="password"
            value={ttsApiKey}
            onChange={(e) => setTtsApiKey(e.target.value)}
            placeholder={
              ttsProvider.configured
                ? `API Key (leave blank to keep ${ttsProvider.maskedKey})`
                : 'API Key (optional for keyless public endpoints; encrypted server-side)'
            }
            className="w-full min-h-[42px] bg-black/50 border border-white/12 px-3 text-xs text-white focus:outline-none focus:border-[var(--hud-accent)]"
          />

          <button
            type="submit"
            disabled={ttsBusy}
            className="min-h-[42px] px-4 hud-accent-btn text-xs font-display font-bold uppercase tracking-wider disabled:opacity-40"
          >
            {ttsBusy ? 'Saving…' : ttsProvider.configured ? 'Update Custom TTS' : 'Enable Custom TTS'}
          </button>
        </form>
      </section>

      {/* 6. Optional On-Device Neural Voice (Piper .onnx + .json) — Honest Partial */}
      <section className="holo-panel p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <Cpu className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <h2 className="holo-heading text-sm font-bold text-white uppercase">
                On-Device Neural Voice (Piper .onnx + .json)
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Marked <strong className="text-amber-300">Partial</strong> in the 184-Module System
                Map: you can validate a Piper <span className="font-mono">.onnx</span> +{' '}
                <span className="font-mono">.onnx.json</span> voice package locally here, while full
                in-browser phonemization (<span className="font-mono">espeak-ng</span>) + ONNX
                synthesis requires native binaries or a self-hosted Piper server connected via the
                Custom TTS slot above.
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 border border-amber-400/40 bg-amber-500/15 text-amber-200 shrink-0">
            PARTIAL
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => piperInputRef.current?.click()}
            className="min-h-[38px] px-3 border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Inspect .onnx / .onnx.json</span>
          </button>
          <input
            ref={piperInputRef}
            type="file"
            multiple
            accept=".onnx,.json,application/json"
            onChange={handleInspectPiperFiles}
            className="hidden"
          />
        </div>

        {piperModelInfo && (
          <div className="p-3 bg-black/40 border border-amber-400/30 text-[11px] font-mono text-slate-300 space-y-1">
            <div className="flex items-center gap-1.5 text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Piper package validated locally (inference requires native/self-hosted runtime)</span>
            </div>
            {piperModelInfo.onnxName && (
              <div>
                Model: {piperModelInfo.onnxName} ({formatBytes(piperModelInfo.onnxSize ?? 0)})
              </div>
            )}
            {piperModelInfo.jsonName && (
              <div>
                Config: {piperModelInfo.jsonName} · lang={piperModelInfo.language || 'unknown'} ·
                rate={piperModelInfo.sampleRate || '?'}Hz · phonemes=
                {piperModelInfo.phonemeType || 'espeak'} · speakers={piperModelInfo.speakers ?? 1}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
