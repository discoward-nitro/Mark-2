/**
 * SENTINEL Voice Studio IndexedDB Store, Audio Trimmer, ZIP Pack Importer/Exporter,
 * Backup Serializer & Mood/Event Matcher (Part 2A).
 *
 * - Stores user-recorded and user-imported voice clips (audio Blob + metadata) in IndexedDB.
 * - Trims recorded audio cleanly to 16-bit PCM WAV using Web Audio API.
 * - Imports individual audio files (.wav, .mp3, .m4a, .ogg, .webm) and .zip voice packs.
 * - Exports voice packs as .zip archives and serializes clips for SENTINEL's JSON backup.
 * - Never sends user audio anywhere; everything stays local on device.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { MoodState } from '../../shared/mood';
import type { AssistantMode } from '../../shared/persona';
import {
  VOICE_CLIP_EVENTS,
  type VoiceClipEvent,
  type VoiceClipModeScope,
  type VoicePackClipMeta,
} from '../../shared/workflows';

const DB_NAME = 'sentinel_voice_studio_v1';
const DB_VERSION = 1;
const STORE_NAME = 'clips';

const MAX_CLIP_BYTES = 6 * 1024 * 1024; // 6 MB per clip
const MAX_ZIP_BYTES = 18 * 1024 * 1024; // 18 MB per voice pack zip
const MAX_ZIP_FILES = 120;
const MAX_BACKUP_TOTAL_BYTES = 16 * 1024 * 1024; // 16 MB total audio in JSON backup

export interface StoredVoiceClipRecord extends VoicePackClipMeta {
  blob: Blob;
}

export interface SerializedVoiceClipBackup extends VoicePackClipMeta {
  dataBase64: string;
}

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  webm: 'audio/webm',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

const EXT_BY_MIME: Record<string, string> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
};

function openVoiceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open Voice Studio database.'));
  });
}

function normalizeClipMeta(raw: Partial<VoicePackClipMeta> & { id: string }): VoicePackClipMeta {
  const validEvent = VOICE_CLIP_EVENTS.includes(raw.event as VoiceClipEvent)
    ? (raw.event as VoiceClipEvent)
    : 'happy';
  const validMode: VoiceClipModeScope =
    raw.mode === 'jarvis' || raw.mode === 'mix' || raw.mode === 'ultron' || raw.mode === 'all'
      ? raw.mode
      : 'all';
  return {
    id: raw.id,
    name: (raw.name || 'Voice Clip').trim().slice(0, 80) || 'Voice Clip',
    event: validEvent,
    mode: validMode,
    mimeType: typeof raw.mimeType === 'string' && raw.mimeType ? raw.mimeType : 'audio/webm',
    sizeBytes: typeof raw.sizeBytes === 'number' && raw.sizeBytes >= 0 ? Math.round(raw.sizeBytes) : 0,
    durationSec:
      typeof raw.durationSec === 'number' && Number.isFinite(raw.durationSec) && raw.durationSec > 0
        ? Math.round(raw.durationSec * 100) / 100
        : undefined,
    trimStartSec:
      typeof raw.trimStartSec === 'number' && Number.isFinite(raw.trimStartSec) && raw.trimStartSec >= 0
        ? Math.round(raw.trimStartSec * 100) / 100
        : undefined,
    trimEndSec:
      typeof raw.trimEndSec === 'number' && Number.isFinite(raw.trimEndSec) && raw.trimEndSec > 0
        ? Math.round(raw.trimEndSec * 100) / 100
        : undefined,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
  };
}

export async function listVoiceClips(): Promise<VoicePackClipMeta[]> {
  try {
    const db = await openVoiceDb();
    return await new Promise<VoicePackClipMeta[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredVoiceClipRecord[]) || [];
        const metas = rows
          .map((row) =>
            normalizeClipMeta({
              id: row.id,
              name: row.name,
              event: row.event,
              mode: row.mode,
              mimeType: row.mimeType || row.blob?.type || 'audio/webm',
              sizeBytes: row.sizeBytes || row.blob?.size || 0,
              durationSec: row.durationSec,
              trimStartSec: row.trimStartSec,
              trimEndSec: row.trimEndSec,
              createdAt: row.createdAt,
            })
          )
          .sort((a, b) => b.createdAt - a.createdAt);
        resolve(metas);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getVoiceClipRecord(id: string): Promise<StoredVoiceClipRecord | null> {
  try {
    const db = await openVoiceDb();
    return await new Promise<StoredVoiceClipRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredVoiceClipRecord) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function getVoiceClipBlob(id: string): Promise<Blob | null> {
  const rec = await getVoiceClipRecord(id);
  return rec?.blob ?? null;
}

export async function saveVoiceClip(
  input: {
    id?: string;
    name: string;
    event: VoiceClipEvent;
    mode: VoiceClipModeScope;
    durationSec?: number;
    trimStartSec?: number;
    trimEndSec?: number;
    createdAt?: number;
  },
  blob: Blob
): Promise<VoicePackClipMeta> {
  if (blob.size > MAX_CLIP_BYTES) {
    throw new Error(`Audio clip exceeds the ${Math.round(MAX_CLIP_BYTES / (1024 * 1024))} MB limit.`);
  }
  const durationSec = input.durationSec ?? (await measureAudioDuration(blob).catch(() => undefined));
  const id = input.id || `vclip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const meta = normalizeClipMeta({
    id,
    name: input.name,
    event: input.event,
    mode: input.mode,
    mimeType: blob.type || 'audio/wav',
    sizeBytes: blob.size,
    durationSec,
    trimStartSec: input.trimStartSec,
    trimEndSec: input.trimEndSec,
    createdAt: input.createdAt ?? Date.now(),
  });
  const record: StoredVoiceClipRecord = { ...meta, blob };
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return meta;
}

export async function updateVoiceClipMeta(
  id: string,
  patch: Partial<Pick<VoicePackClipMeta, 'name' | 'event' | 'mode' | 'trimStartSec' | 'trimEndSec'>>
): Promise<VoicePackClipMeta | null> {
  const existing = await getVoiceClipRecord(id);
  if (!existing) return null;
  const updated: StoredVoiceClipRecord = {
    ...normalizeClipMeta({ ...existing, ...patch, id }),
    blob: existing.blob,
  };
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const { blob: _b, ...meta } = updated;
  return meta;
}

export async function replaceVoiceClipAudio(id: string, blob: Blob): Promise<VoicePackClipMeta | null> {
  const existing = await getVoiceClipRecord(id);
  if (!existing) return null;
  if (blob.size > MAX_CLIP_BYTES) {
    throw new Error(`Replacement audio exceeds the ${Math.round(MAX_CLIP_BYTES / (1024 * 1024))} MB limit.`);
  }
  const durationSec = await measureAudioDuration(blob).catch(() => existing.durationSec);
  const updated: StoredVoiceClipRecord = {
    ...normalizeClipMeta({
      ...existing,
      id,
      mimeType: blob.type || existing.mimeType || 'audio/wav',
      sizeBytes: blob.size,
      durationSec,
      trimStartSec: undefined,
      trimEndSec: undefined,
    }),
    blob,
  };
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  const { blob: _b, ...meta } = updated;
  return meta;
}

export async function deleteVoiceClip(id: string): Promise<void> {
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Audio Decoding, Duration & Real WAV Trimmer ---
export async function measureAudioDuration(blob: Blob): Promise<number> {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const arr = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr.slice(0));
        return Math.round(decoded.duration * 100) / 100;
      } finally {
        void ctx.close().catch(() => undefined);
      }
    }
  } catch {
    // Fallback to <audio> element metadata probe
  }

  return await new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    const cleanup = () => URL.revokeObjectURL(url);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? Math.round(audio.duration * 100) / 100 : 0;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      cleanup();
      reject(new Error('Could not read audio duration.'));
    };
    audio.src = url;
  });
}

function encodeAudioBufferToWav(buffer: AudioBuffer, startSample: number, endSample: number): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const frameCount = Math.max(1, endSample - startSample);
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = frameCount * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch += 1) {
    channelData.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < frameCount; i += 1) {
    const sampleIdx = startSample + i;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[ch][sampleIdx] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([out], { type: 'audio/wav' });
}

export async function trimAudioBlobToWav(
  blob: Blob,
  startSec: number,
  endSec: number
): Promise<{ blob: Blob; durationSec: number }> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is unavailable for audio trimming in this browser.');
  }
  const ctx = new AudioCtx();
  try {
    const arr = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    const safeStart = Math.max(0, Math.min(decoded.duration - 0.1, startSec));
    const safeEnd = Math.max(safeStart + 0.1, Math.min(decoded.duration, endSec || decoded.duration));
    const startSample = Math.floor(safeStart * decoded.sampleRate);
    const endSample = Math.min(decoded.length, Math.ceil(safeEnd * decoded.sampleRate));
    const wavBlob = encodeAudioBufferToWav(decoded, startSample, endSample);
    return {
      blob: wavBlob,
      durationSec: Math.round((safeEnd - safeStart) * 100) / 100,
    };
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

// --- Filename Guessing & ZIP Pack Import / Export ---
function inferEventFromFilename(filename: string, fallback: VoiceClipEvent): VoiceClipEvent {
  const lower = filename.toLowerCase();
  if (/greet|hello|hi_|welcome|ohayo|konnichi/.test(lower)) return 'greeting';
  if (/jealous|possessive|mine|hmph/.test(lower)) return 'jealous';
  if (/annoy|baka|mou|tsun|scold/.test(lower)) return 'annoyed-cute';
  if (/sad|sorry|cry|lonely/.test(lower)) return 'sad';
  if (/bye|goodbye|night|see_you|mata/.test(lower)) return 'goodbye';
  if (/think|hmm|analy|load/.test(lower)) return 'thinking';
  if (/error|fail|oops|warn/.test(lower)) return 'error';
  if (/teas|fufu|ara|smug/.test(lower)) return 'teasing';
  if (/kind|soft|gentle|care|sweet/.test(lower)) return 'kind';
  if (/happy|yay|glad|cheer|smile/.test(lower)) return 'happy';
  return fallback;
}

function inferModeFromFilename(filename: string, fallback: VoiceClipModeScope): VoiceClipModeScope {
  const lower = filename.toLowerCase();
  if (/(^|[_\-\/\s])jarvis([_\-\.\s]|$)/.test(lower)) return 'jarvis';
  if (/(^|[_\-\/\s])ultron([_\-\.\s]|$)/.test(lower)) return 'ultron';
  if (/(^|[_\-\/\s])mix([_\-\.\s]|$)/.test(lower)) return 'mix';
  return fallback;
}

function extFromName(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

function cleanBaseName(pathStr: string): string {
  const base = pathStr.split('/').pop() || pathStr;
  return base.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 70) || 'Voice Clip';
}

export async function importVoiceClipsFromFiles(
  files: File[],
  defaultEvent: VoiceClipEvent,
  defaultMode: VoiceClipModeScope
): Promise<{ imported: VoicePackClipMeta[]; skipped: string[] }> {
  const imported: VoicePackClipMeta[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const ext = extFromName(file.name);
    if (ext === 'zip' || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
      if (file.size > MAX_ZIP_BYTES) {
        skipped.push(`${file.name} (exceeds 18 MB ZIP cap)`);
        continue;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const entries = unzipSync(bytes);
        const names = Object.keys(entries);
        if (names.length > MAX_ZIP_FILES) {
          skipped.push(`${file.name} (too many files in ZIP — max ${MAX_ZIP_FILES})`);
          continue;
        }

        // Optional manifest.json mapping file -> { name, event, mode }
        let manifestMap = new Map<string, { name?: string; event?: VoiceClipEvent; mode?: VoiceClipModeScope }>();
        const manifestKey = names.find((k) => k.toLowerCase().endsWith('manifest.json'));
        if (manifestKey) {
          try {
            const parsed = JSON.parse(strFromU8(entries[manifestKey])) as {
              clips?: Array<{ file?: string; name?: string; event?: VoiceClipEvent; mode?: VoiceClipModeScope }>;
            };
            if (Array.isArray(parsed.clips)) {
              for (const item of parsed.clips) {
                if (item.file) {
                  manifestMap.set(item.file.toLowerCase(), item);
                }
              }
            }
          } catch {
            // Ignore malformed manifest
          }
        }

        for (const entryPath of names) {
          if (entryPath.endsWith('/') || entryPath.includes('..') || entryPath.startsWith('__MACOSX/')) {
            continue;
          }
          const eExt = extFromName(entryPath);
          const mime = AUDIO_MIME_BY_EXT[eExt];
          if (!mime) continue;
          const data = entries[entryPath];
          if (!data || data.byteLength === 0 || data.byteLength > MAX_CLIP_BYTES) {
            skipped.push(`${entryPath} (empty or >6 MB)`);
            continue;
          }
          const baseFile = entryPath.split('/').pop() || entryPath;
          const manifestMeta =
            manifestMap.get(entryPath.toLowerCase()) || manifestMap.get(baseFile.toLowerCase());
          const clipBlob = new Blob([new Uint8Array(data)], { type: mime });
          const saved = await saveVoiceClip(
            {
              name: manifestMeta?.name || cleanBaseName(entryPath),
              event: manifestMeta?.event || inferEventFromFilename(entryPath, defaultEvent),
              mode: manifestMeta?.mode || inferModeFromFilename(entryPath, defaultMode),
            },
            clipBlob
          );
          imported.push(saved);
        }
      } catch (err) {
        skipped.push(`${file.name} (${err instanceof Error ? err.message : 'invalid ZIP'})`);
      }
      continue;
    }

    const mime = AUDIO_MIME_BY_EXT[ext] || (file.type.startsWith('audio/') ? file.type : '');
    if (!mime) {
      skipped.push(`${file.name} (unsupported audio format)`);
      continue;
    }
    if (file.size > MAX_CLIP_BYTES) {
      skipped.push(`${file.name} (exceeds 6 MB limit)`);
      continue;
    }
    try {
      const saved = await saveVoiceClip(
        {
          name: cleanBaseName(file.name),
          event: inferEventFromFilename(file.name, defaultEvent),
          mode: inferModeFromFilename(file.name, defaultMode),
        },
        file.slice(0, file.size, mime)
      );
      imported.push(saved);
    } catch (err) {
      skipped.push(`${file.name} (${err instanceof Error ? err.message : 'save failed'})`);
    }
  }

  return { imported, skipped };
}

export async function exportVoicePackZip(clips: VoicePackClipMeta[]): Promise<Blob> {
  const files: Record<string, Uint8Array> = {};
  const manifestClips: Array<{
    file: string;
    name: string;
    event: VoiceClipEvent;
    mode: VoiceClipModeScope;
    durationSec?: number;
  }> = [];

  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i];
    const blob = await getVoiceClipBlob(clip.id);
    if (!blob) continue;
    const ext = EXT_BY_MIME[clip.mimeType.toLowerCase()] || 'wav';
    const safeSlug = clip.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || `clip-${i + 1}`;
    const filename = `clips/${String(i + 1).padStart(2, '0')}_${clip.mode}_${clip.event}_${safeSlug}.${ext}`;
    files[filename] = new Uint8Array(await blob.arrayBuffer());
    manifestClips.push({
      file: filename,
      name: clip.name,
      event: clip.event,
      mode: clip.mode,
      durationSec: clip.durationSec,
    });
  }

  files['manifest.json'] = strToU8(
    JSON.stringify(
      {
        format: 'sentinel-voice-pack-v1',
        exportedAt: new Date().toISOString(),
        clips: manifestClips,
      },
      null,
      2
    )
  );

  const zipped = zipSync(files, { level: 0 }); // Audio is already compressed; store fast
  return new Blob([new Uint8Array(zipped)], { type: 'application/zip' });
}

// --- JSON Backup Export / Import Helpers ---
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to encode audio clip.'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'audio/wav' });
}

export async function exportVoiceClipsForBackup(): Promise<SerializedVoiceClipBackup[]> {
  const metas = await listVoiceClips();
  const out: SerializedVoiceClipBackup[] = [];
  let runningBytes = 0;

  for (const meta of metas) {
    const blob = await getVoiceClipBlob(meta.id);
    if (!blob) continue;
    if (runningBytes + blob.size > MAX_BACKUP_TOTAL_BYTES) break;
    const dataBase64 = await blobToBase64(blob);
    runningBytes += blob.size;
    out.push({ ...meta, dataBase64 });
  }
  return out;
}

export async function importVoiceClipsFromBackup(items: unknown): Promise<number> {
  if (!Array.isArray(items)) return 0;
  let count = 0;
  for (const raw of items.slice(0, 80)) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Partial<SerializedVoiceClipBackup>;
    if (typeof rec.dataBase64 !== 'string' || !rec.dataBase64) continue;
    try {
      const blob = base64ToBlob(rec.dataBase64, rec.mimeType || 'audio/wav');
      if (blob.size > MAX_CLIP_BYTES) continue;
      await saveVoiceClip(
        {
          id: typeof rec.id === 'string' && rec.id ? rec.id : undefined,
          name: typeof rec.name === 'string' ? rec.name : 'Restored Clip',
          event: VOICE_CLIP_EVENTS.includes(rec.event as VoiceClipEvent)
            ? (rec.event as VoiceClipEvent)
            : 'happy',
          mode:
            rec.mode === 'jarvis' || rec.mode === 'mix' || rec.mode === 'ultron' || rec.mode === 'all'
              ? rec.mode
              : 'all',
          durationSec: rec.durationSec,
          trimStartSec: rec.trimStartSec,
          trimEndSec: rec.trimEndSec,
          createdAt: rec.createdAt,
        },
        blob
      );
      count += 1;
    } catch {
      // Skip malformed entry
    }
  }
  return count;
}

// --- Mood / Event Clip Matching ---
export function detectReplyVoiceEvent(replyText: string, mood?: MoodState): VoiceClipEvent {
  const lower = replyText.toLowerCase();
  if (/\b(bye|goodbye|good night|see you|sleep well|mata ne)\b/.test(lower)) return 'goodbye';
  if (/\b(welcome back|good morning|hello|ohayo|konnichiwa|hey senpai|greetings)\b/.test(lower.slice(0, 120))) {
    return 'greeting';
  }
  if (/\b(jealous|other ai|cheating|only mine|don't look at|hmph)\b/.test(lower)) return 'jealous';
  if (/\b(baka|mou~|idiot|listen to me|scold|seriously\?)\b/.test(lower)) return 'annoyed-cute';
  if (/\b(ara ara|fufufu|teas|hehe|cute)\b/.test(lower)) return 'teasing';
  if (/\b(sorry|sad|miss you|lonely|hurt)\b/.test(lower)) return 'sad';
  if (/\b(error|failed|couldn't|unable to|blocked)\b/.test(lower)) return 'error';

  if (mood) {
    if (mood.stressSupportActive || mood.gentleToneActive || mood.dominantMood === 'gentle') {
      return 'kind';
    }
    if (mood.dominantMood === 'jealous' || mood.jealousy >= 62) return 'jealous';
    if (mood.dominantMood === 'protective') return 'annoyed-cute';
    if (mood.dominantMood === 'charged' || mood.energy >= 78) return 'teasing';
    if (mood.dominantMood === 'devoted' || mood.affection >= 76) return 'happy';
  }
  return 'happy';
}

export function selectMatchingVoiceClip(
  clips: VoicePackClipMeta[],
  event: VoiceClipEvent,
  mode: AssistantMode
): VoicePackClipMeta | null {
  if (clips.length === 0) return null;
  const exact = clips.filter((c) => c.event === event && c.mode === mode);
  if (exact.length > 0) {
    return exact[Math.floor(Math.random() * exact.length)];
  }
  const shared = clips.filter((c) => c.event === event && c.mode === 'all');
  if (shared.length > 0) {
    return shared[Math.floor(Math.random() * shared.length)];
  }
  return null;
}
