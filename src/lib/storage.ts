/**
 * Hybrid Storage Engine (LocalStorage offline-first + Firebase Firestore free tier sync).
 * Persists memories, conversations, persona/mode/voice settings, and simulated mood state.
 * Also provides relevant memory ranking and validated JSON export/import.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { inspectMemorySafety } from '../../shared/memoryGuard';
import {
  createDefaultMoodState,
  decayMoodTowardNeutral,
  sanitizeMoodState,
  type MoodState,
} from '../../shared/mood';
import {
  DEFAULT_PERSONA_CONFIG,
  type AssistantMode,
  type MemoryAutoSaveMode,
  type PersonaConfig,
} from '../../shared/persona';
import type {
  ChatMessage,
  Conversation,
  MemoryCategory,
  MemoryItem,
  MemorySource,
} from '../../shared/phases';
import { db, handleFirestoreError, OperationType } from './firebase';

const STORAGE_KEYS = {
  memories: 'sentinel_memories_v1',
  conversations: 'sentinel_conversations_v1',
  persona: 'sentinel_persona_v1',
  mood: 'sentinel_mood_v1',
} as const;

export function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
}

function normalizePersona(parsed: Partial<PersonaConfig> | null | undefined): PersonaConfig {
  if (!parsed || typeof parsed !== 'object') {
    return { ...DEFAULT_PERSONA_CONFIG };
  }
  const mode: AssistantMode =
    parsed.mode === 'jarvis' || parsed.mode === 'ultron' || parsed.mode === 'mix'
      ? parsed.mode
      : DEFAULT_PERSONA_CONFIG.mode;

  const memoryAutoSave: MemoryAutoSaveMode =
    parsed.memoryAutoSave === 'ask' ||
    parsed.memoryAutoSave === 'auto' ||
    parsed.memoryAutoSave === 'off'
      ? parsed.memoryAutoSave
      : parsed.autoMemory === false
        ? 'off'
        : DEFAULT_PERSONA_CONFIG.memoryAutoSave;

  const speechRate =
    typeof parsed.speechRate === 'number' &&
    Number.isFinite(parsed.speechRate) &&
    parsed.speechRate >= 0.5 &&
    parsed.speechRate <= 2.0
      ? Number(parsed.speechRate.toFixed(2))
      : DEFAULT_PERSONA_CONFIG.speechRate;

  return {
    enabled:
      typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PERSONA_CONFIG.enabled,
    mode,
    name:
      typeof parsed.name === 'string' && parsed.name.trim()
        ? parsed.name.slice(0, 60)
        : DEFAULT_PERSONA_CONFIG.name,
    systemPrompt:
      typeof parsed.systemPrompt === 'string' && parsed.systemPrompt.trim()
        ? parsed.systemPrompt.slice(0, 4000)
        : DEFAULT_PERSONA_CONFIG.systemPrompt,
    voiceEnabled:
      typeof parsed.voiceEnabled === 'boolean'
        ? parsed.voiceEnabled
        : DEFAULT_PERSONA_CONFIG.voiceEnabled,
    voiceName:
      typeof parsed.voiceName === 'string' ? parsed.voiceName.slice(0, 120) : '',
    speechRate,
    memoryAutoSave,
    autoMemory: memoryAutoSave === 'auto',
    preferredModel:
      typeof parsed.preferredModel === 'string' && parsed.preferredModel.trim()
        ? parsed.preferredModel.slice(0, 80)
        : DEFAULT_PERSONA_CONFIG.preferredModel,
  };
}

// --- LocalStorage Read / Write (Always works offline) ---
export function loadLocalMemories(): MemoryItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.memories);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalMemories(items: MemoryItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.memories, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function loadLocalConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.conversations);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalConversations(convs: Conversation[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.conversations, JSON.stringify(convs));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function loadLocalPersona(): PersonaConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.persona);
    if (!raw) return { ...DEFAULT_PERSONA_CONFIG };
    return normalizePersona(JSON.parse(raw) as Partial<PersonaConfig>);
  } catch {
    return { ...DEFAULT_PERSONA_CONFIG };
  }
}

export function saveLocalPersona(config: PersonaConfig): void {
  try {
    localStorage.setItem(STORAGE_KEYS.persona, JSON.stringify(normalizePersona(config)));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function loadLocalMood(): MoodState {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.mood);
    if (!raw) return createDefaultMoodState();
    return decayMoodTowardNeutral(sanitizeMoodState(JSON.parse(raw)));
  } catch {
    return createDefaultMoodState();
  }
}

export function saveLocalMood(mood: MoodState): void {
  try {
    localStorage.setItem(STORAGE_KEYS.mood, JSON.stringify(sanitizeMoodState(mood)));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

// --- Firestore Operations (Strictly matching firebase-blueprint.json & firestore.rules) ---
export async function ensureFirestoreWorkspace(uid: string): Promise<void> {
  if (!db) return;
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function fetchFirestoreMemories(uid: string): Promise<MemoryItem[]> {
  if (!db) return [];
  const colPath = `users/${uid}/memories`;
  try {
    const q = query(
      collection(db, 'users', uid, 'memories'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        content: String(data.content ?? ''),
        category: (data.category as MemoryCategory) ?? 'other',
        source: (data.source as MemorySource) ?? 'manual',
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function createFirestoreMemory(uid: string, item: MemoryItem): Promise<void> {
  if (!db) return;
  const docPath = `users/${uid}/memories/${item.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'memories', item.id), {
      ownerId: uid,
      content: item.content.trim().slice(0, 500),
      category: item.category,
      source: item.source,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateFirestoreMemory(
  uid: string,
  id: string,
  updates: { content: string; category: MemoryCategory }
): Promise<void> {
  if (!db) return;
  const docPath = `users/${uid}/memories/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'memories', id), {
      content: updates.content.trim().slice(0, 500),
      category: updates.category,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteFirestoreMemory(uid: string, id: string): Promise<void> {
  if (!db) return;
  const docPath = `users/${uid}/memories/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function fetchFirestorePersona(uid: string): Promise<PersonaConfig | null> {
  if (!db) return null;
  const docPath = `users/${uid}/settings/persona`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'persona'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return normalizePersona({
      enabled: Boolean(data.enabled),
      mode: data.mode as AssistantMode,
      name: String(data.name ?? DEFAULT_PERSONA_CONFIG.name),
      systemPrompt: String(data.systemPrompt ?? DEFAULT_PERSONA_CONFIG.systemPrompt),
      voiceEnabled: Boolean(data.voiceEnabled),
      voiceName: typeof data.voiceName === 'string' ? data.voiceName : '',
      speechRate: typeof data.speechRate === 'number' ? data.speechRate : 1.0,
      memoryAutoSave: data.memoryAutoSave as MemoryAutoSaveMode,
      autoMemory: Boolean(data.autoMemory),
      preferredModel: String(data.preferredModel ?? DEFAULT_PERSONA_CONFIG.preferredModel),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveFirestorePersona(uid: string, config: PersonaConfig): Promise<void> {
  if (!db) return;
  const docPath = `users/${uid}/settings/persona`;
  const ref = doc(db, 'users', uid, 'settings', 'persona');
  const clean = normalizePersona(config);
  try {
    const payload = {
      ownerId: uid,
      enabled: clean.enabled,
      mode: clean.mode,
      name: clean.name,
      systemPrompt: clean.systemPrompt,
      voiceEnabled: clean.voiceEnabled,
      voiceName: clean.voiceName,
      speechRate: clean.speechRate,
      memoryAutoSave: clean.memoryAutoSave,
      autoMemory: clean.memoryAutoSave === 'auto',
      preferredModel: clean.preferredModel,
      updatedAt: serverTimestamp(),
    };
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        enabled: payload.enabled,
        mode: payload.mode,
        name: payload.name,
        systemPrompt: payload.systemPrompt,
        voiceEnabled: payload.voiceEnabled,
        voiceName: payload.voiceName,
        speechRate: payload.speechRate,
        memoryAutoSave: payload.memoryAutoSave,
        autoMemory: payload.autoMemory,
        preferredModel: payload.preferredModel,
        updatedAt: payload.updatedAt,
      });
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function fetchFirestoreMood(uid: string): Promise<MoodState | null> {
  if (!db) return null;
  const docPath = `users/${uid}/state/mood`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'state', 'mood'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return decayMoodTowardNeutral(
      sanitizeMoodState({
        affection: data.affection,
        jealousy: data.jealousy,
        curiosity: data.curiosity,
        energy: data.energy,
        dominantMood: data.dominantMood,
        stressSupportActive: data.stressSupportActive,
        updatedAt: toMillis(data.updatedAt),
      })
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveFirestoreMood(uid: string, mood: MoodState): Promise<void> {
  if (!db) return;
  const docPath = `users/${uid}/state/mood`;
  const ref = doc(db, 'users', uid, 'state', 'mood');
  const clean = sanitizeMoodState(mood);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        affection: clean.affection,
        jealousy: clean.jealousy,
        curiosity: clean.curiosity,
        energy: clean.energy,
        dominantMood: clean.dominantMood,
        stressSupportActive: clean.stressSupportActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        affection: clean.affection,
        jealousy: clean.jealousy,
        curiosity: clean.curiosity,
        energy: clean.energy,
        dominantMood: clean.dominantMood,
        stressSupportActive: clean.stressSupportActive,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function fetchFirestoreConversations(uid: string): Promise<Conversation[]> {
  if (!db) return [];
  const colPath = `users/${uid}/conversations`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc')
    );
    const snap = await getDocs(q);
    const results: Conversation[] = [];

    for (const convDoc of snap.docs) {
      const data = convDoc.data();
      const msgPath = `users/${uid}/conversations/${convDoc.id}/messages`;
      let messages: ChatMessage[] = [];
      try {
        const msgQ = query(
          collection(db, 'users', uid, 'conversations', convDoc.id, 'messages'),
          where('ownerId', '==', uid),
          orderBy('createdAt', 'asc')
        );
        const msgSnap = await getDocs(msgQ);
        messages = msgSnap.docs.map((m) => {
          const md = m.data();
          return {
            id: m.id,
            role: md.role === 'assistant' ? 'assistant' : 'user',
            content: String(md.content ?? ''),
            modelUsed: typeof md.modelUsed === 'string' && md.modelUsed ? md.modelUsed : undefined,
            createdAt: toMillis(md.createdAt),
          };
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, msgPath);
      }

      results.push({
        id: convDoc.id,
        title: String(data.title ?? 'New conversation'),
        messages,
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      });
    }
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function upsertFirestoreConversation(uid: string, conv: Conversation): Promise<void> {
  if (!db) return;
  const docPath = `users/${uid}/conversations/${conv.id}`;
  const ref = doc(db, 'users', uid, 'conversations', conv.id);
  try {
    const existing = await getDoc(ref);
    const safeTitle = (conv.title.trim() || 'New conversation').slice(0, 120);
    if (existing.exists()) {
      await updateDoc(ref, {
        title: safeTitle,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        title: safeTitle,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function addFirestoreMessage(
  uid: string,
  conversationId: string,
  message: ChatMessage
): Promise<void> {
  if (!db) return;
  const docPath = `users/${uid}/conversations/${conversationId}/messages/${message.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'conversations', conversationId, 'messages', message.id), {
      ownerId: uid,
      conversationId,
      role: message.role,
      content: (message.content.trim() || ' ').slice(0, 16000),
      modelUsed: (message.modelUsed ?? '').slice(0, 100),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function deleteFirestoreConversation(uid: string, conversationId: string): Promise<void> {
  if (!db) return;
  const convPath = `users/${uid}/conversations/${conversationId}`;
  try {
    const msgQ = query(
      collection(db, 'users', uid, 'conversations', conversationId, 'messages'),
      where('ownerId', '==', uid)
    );
    const msgSnap = await getDocs(msgQ);
    for (const msgDoc of msgSnap.docs) {
      await deleteDoc(msgDoc.ref);
    }
    await deleteDoc(doc(db, 'users', uid, 'conversations', conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, convPath);
  }
}

// --- Relevant Memory Injection Ranking ---
export function selectRelevantMemories(
  promptText: string,
  memories: MemoryItem[],
  maxCount = 12
): MemoryItem[] {
  if (memories.length <= maxCount) {
    return [...memories].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  const tokens = promptText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  const scored = memories.map((mem) => {
    const lower = mem.content.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (lower.includes(tok)) score += 4;
    }
    if (mem.category === 'preference') score += 1.5;
    if (mem.category === 'project') score += 1;
    const ageDays = Math.max(0, (Date.now() - mem.updatedAt) / (1000 * 60 * 60 * 24));
    score += Math.max(0, 1.5 - ageDays * 0.05);
    return { mem, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCount)
    .map((entry) => entry.mem);
}

// --- Export & Validated Import ---
export interface SentinelExportBundle {
  version: 2;
  exportedAt: string;
  persona: PersonaConfig;
  mood: MoodState;
  memories: MemoryItem[];
  conversations: Conversation[];
}

export function buildExportBundle(
  persona: PersonaConfig,
  memories: MemoryItem[],
  conversations: Conversation[],
  mood: MoodState
): SentinelExportBundle {
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    persona: normalizePersona(persona),
    mood: sanitizeMoodState(mood),
    memories,
    conversations,
  };
}

export function validateImportBundle(rawJson: string): {
  ok: boolean;
  error?: string;
  memories: MemoryItem[];
  conversations: Conversation[];
  persona?: PersonaConfig;
  mood?: MoodState;
  blockedMemoriesCount: number;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      error: 'Invalid JSON file. Please choose a SENTINEL backup file.',
      memories: [],
      conversations: [],
      blockedMemoriesCount: 0,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      error: 'Backup file format is invalid.',
      memories: [],
      conversations: [],
      blockedMemoriesCount: 0,
    };
  }

  const obj = parsed as Partial<SentinelExportBundle>;
  const validCats = new Set<MemoryCategory>(['preference', 'fact', 'project', 'habit', 'other']);
  const memories: MemoryItem[] = [];
  let blockedMemoriesCount = 0;

  if (Array.isArray(obj.memories)) {
    for (const item of obj.memories.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const content = typeof item.content === 'string' ? item.content.trim().slice(0, 500) : '';
      if (!content) continue;

      const guard = inspectMemorySafety(content);
      if (!guard.allowed) {
        blockedMemoriesCount += 1;
        continue;
      }

      const category = validCats.has(item.category as MemoryCategory)
        ? (item.category as MemoryCategory)
        : 'other';

      memories.push({
        id: makeSafeId('mem'),
        content,
        category,
        source: 'import',
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
        updatedAt: Date.now(),
      });
    }
  }

  const conversations: Conversation[] = [];
  if (Array.isArray(obj.conversations)) {
    for (const conv of obj.conversations.slice(0, 100)) {
      if (!conv || typeof conv !== 'object' || !Array.isArray(conv.messages)) continue;
      const messages: ChatMessage[] = conv.messages
        .slice(0, 200)
        .filter(
          (m): m is ChatMessage =>
            Boolean(m) &&
            typeof m === 'object' &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string'
        )
        .map((m) => ({
          id: makeSafeId('msg'),
          role: m.role,
          content: m.content.slice(0, 16000),
          modelUsed: typeof m.modelUsed === 'string' ? m.modelUsed.slice(0, 100) : undefined,
          createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
        }));

      conversations.push({
        id: makeSafeId('conv'),
        title:
          typeof conv.title === 'string' && conv.title.trim()
            ? conv.title.slice(0, 120)
            : 'Imported chat',
        messages,
        createdAt: typeof conv.createdAt === 'number' ? conv.createdAt : Date.now(),
        updatedAt: typeof conv.updatedAt === 'number' ? conv.updatedAt : Date.now(),
      });
    }
  }

  const persona = obj.persona && typeof obj.persona === 'object' ? normalizePersona(obj.persona) : undefined;
  const mood = obj.mood && typeof obj.mood === 'object' ? sanitizeMoodState(obj.mood) : undefined;

  return {
    ok: true,
    memories,
    conversations,
    persona,
    mood,
    blockedMemoriesCount,
  };
}
