/**
 * Hybrid Storage Engine v2 (LocalStorage offline-first + Firebase Firestore free tier sync).
 * Persists memories, conversations, persona/mode/voice settings, simulated mood,
 * notes, reminders, skills (with 5 pre-installed), custom agents, and immutable activity log.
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
import type { ActivityLogEntry } from '../../shared/activityLog';
import { sanitizeAgent, type CustomAgent } from '../../shared/agents';
import {
  DEFAULT_MEMORY_RETENTION,
  type EpisodicSummary,
  type KnowledgeDoc,
  type KnowledgeGraphEdge,
  type MemoryRetentionConfig,
} from '../../shared/memoryEngine';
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
import {
  createDefaultPolicyMap,
  DEFAULT_ANDROID_OPT_IN,
  DEFAULT_LIMIT_PROOF_CONFIG,
  sanitizePolicyMap,
  type AndroidAssistantOptIn,
  type LimitProofConfig,
  type PolicyMap,
  type PromptVersion,
  type ReplyEvaluation,
  type SystemSnapshot,
} from '../../shared/policy';
import {
  createPreinstalledSkills,
  createSecurityAnalystSkill,
  sanitizeSkill,
  type Skill,
} from '../../shared/skills';
import type { NoteItem, ReminderItem } from '../../shared/tools';
import type { GoalItem } from '../../shared/workflows';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { SerializedVoiceClipBackup } from './voiceStore';

const STORAGE_KEYS = {
  memories: 'sentinel_memories_v1',
  conversations: 'sentinel_conversations_v1',
  persona: 'sentinel_persona_v1',
  mood: 'sentinel_mood_v1',
  notes: 'sentinel_notes_v2',
  reminders: 'sentinel_reminders_v2',
  skills: 'sentinel_skills_v2',
  agents: 'sentinel_agents_v2',
  activityLog: 'sentinel_activity_log_v2',
  knowledgeDocs: 'sentinel_kb_docs_v3',
  knowledgeGraph: 'sentinel_kb_graph_v3',
  episodicSummaries: 'sentinel_episodic_v3',
  memoryRetention: 'sentinel_mem_retention_v3',
  policyMap: 'sentinel_policy_map_v3',
  limitProof: 'sentinel_limit_proof_v3',
  evaluations: 'sentinel_evaluations_v3',
  promptVersions: 'sentinel_prompt_versions_v3',
  snapshots: 'sentinel_snapshots_v3',
  androidOptIn: 'sentinel_android_optin_v3',
  goals: 'sentinel_goals_v4',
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
    workMode: parsed.workMode ?? DEFAULT_PERSONA_CONFIG.workMode,
    adaptiveStyle: parsed.adaptiveStyle ?? DEFAULT_PERSONA_CONFIG.adaptiveStyle,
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
    voicePresets:
      parsed.voicePresets && typeof parsed.voicePresets === 'object'
        ? {
            jarvis: {
              ...DEFAULT_PERSONA_CONFIG.voicePresets!.jarvis,
              ...(parsed.voicePresets.jarvis ?? {}),
            },
            mix: {
              ...DEFAULT_PERSONA_CONFIG.voicePresets!.mix,
              ...(parsed.voicePresets.mix ?? {}),
            },
            ultron: {
              ...DEFAULT_PERSONA_CONFIG.voicePresets!.ultron,
              ...(parsed.voicePresets.ultron ?? {}),
            },
          }
        : DEFAULT_PERSONA_CONFIG.voicePresets,
    voiceRightsConfirmed: Boolean(parsed.voiceRightsConfirmed),
    memoryAutoSave,
    autoMemory: memoryAutoSave === 'auto',
    preferredModel:
      typeof parsed.preferredModel === 'string' &&
      parsed.preferredModel.trim() &&
      parsed.preferredModel.trim() !== 'gemini-4-hydrogen'
        ? parsed.preferredModel.slice(0, 140)
        : DEFAULT_PERSONA_CONFIG.preferredModel,
    matureMode: Boolean(parsed.matureMode),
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
    // Ignore quota issues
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
    // Ignore quota issues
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
    // Ignore quota issues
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
    // Ignore quota issues
  }
}

export function loadLocalNotes(): NoteItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.notes);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalNotes(notes: NoteItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalReminders(): ReminderItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.reminders);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalReminders(reminders: ReminderItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.reminders, JSON.stringify(reminders));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalSkills(): Skill[] {
  const SEC_ANALYST_SEED_KEY = 'sentinel_sec_analyst_seeded_v1';
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.skills);
    if (!raw) {
      const defaults = createPreinstalledSkills();
      saveLocalSkills(defaults);
      try {
        localStorage.setItem(SEC_ANALYST_SEED_KEY, '1');
      } catch {
        // Ignore
      }
      return defaults;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return createPreinstalledSkills();
    const cleaned = parsed
      .map((item, idx) => sanitizeSkill(item, `skill_loaded_${idx}`))
      .filter((s): s is Skill => Boolean(s));
    if (cleaned.length === 0) return createPreinstalledSkills();

    // One-time seed of pre-installed Security Analyst skill for existing workspaces
    const alreadySeeded = localStorage.getItem(SEC_ANALYST_SEED_KEY) === '1';
    const hasSecAnalyst = cleaned.some(
      (s) => s.id === 'skill_security_analyst' || s.name.toLowerCase() === 'security analyst'
    );
    if (!alreadySeeded && !hasSecAnalyst) {
      const updated = [createSecurityAnalystSkill(), ...cleaned];
      saveLocalSkills(updated);
      try {
        localStorage.setItem(SEC_ANALYST_SEED_KEY, '1');
      } catch {
        // Ignore
      }
      return updated;
    }
    if (!alreadySeeded) {
      try {
        localStorage.setItem(SEC_ANALYST_SEED_KEY, '1');
      } catch {
        // Ignore
      }
    }
    return cleaned;
  } catch {
    return createPreinstalledSkills();
  }
}

export function saveLocalSkills(skills: Skill[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.skills, JSON.stringify(skills));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalAgents(): CustomAgent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.agents);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item, idx) => sanitizeAgent(item, `agent_loaded_${idx}`))
      .filter((a): a is CustomAgent => Boolean(a));
  } catch {
    return [];
  }
}

export function saveLocalAgents(agents: CustomAgent[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.agents, JSON.stringify(agents));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalActivityLog(): ActivityLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.activityLog);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 300) : [];
  } catch {
    return [];
  }
}

export function saveLocalActivityLog(entries: ActivityLogEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.activityLog, JSON.stringify(entries.slice(0, 300)));
  } catch {
    // Ignore quota issues
  }
}

// --- Wave B/C/D Local Storage Helpers ---
export function loadLocalKnowledgeDocs(): KnowledgeDoc[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.knowledgeDocs);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 60) : [];
  } catch {
    return [];
  }
}

export function saveLocalKnowledgeDocs(docs: KnowledgeDoc[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.knowledgeDocs, JSON.stringify(docs.slice(0, 60)));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalKnowledgeGraph(): KnowledgeGraphEdge[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.knowledgeGraph);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 200) : [];
  } catch {
    return [];
  }
}

export function saveLocalKnowledgeGraph(edges: KnowledgeGraphEdge[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.knowledgeGraph, JSON.stringify(edges.slice(0, 200)));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalEpisodicSummaries(): EpisodicSummary[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.episodicSummaries);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 80) : [];
  } catch {
    return [];
  }
}

export function saveLocalEpisodicSummaries(items: EpisodicSummary[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.episodicSummaries, JSON.stringify(items.slice(0, 80)));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalMemoryRetention(): MemoryRetentionConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.memoryRetention);
    if (!raw) return { ...DEFAULT_MEMORY_RETENTION };
    const p = JSON.parse(raw) as Partial<MemoryRetentionConfig>;
    return {
      shortTermExpiryDays:
        typeof p.shortTermExpiryDays === 'number' && p.shortTermExpiryDays >= 0
          ? Math.min(365, Math.round(p.shortTermExpiryDays))
          : DEFAULT_MEMORY_RETENTION.shortTermExpiryDays,
      episodicExpiryDays:
        typeof p.episodicExpiryDays === 'number' && p.episodicExpiryDays >= 0
          ? Math.min(365, Math.round(p.episodicExpiryDays))
          : DEFAULT_MEMORY_RETENTION.episodicExpiryDays,
      excludedCategories: Array.isArray(p.excludedCategories) ? p.excludedCategories : [],
      useEmbeddingsWhenAvailable:
        typeof p.useEmbeddingsWhenAvailable === 'boolean'
          ? p.useEmbeddingsWhenAvailable
          : DEFAULT_MEMORY_RETENTION.useEmbeddingsWhenAvailable,
    };
  } catch {
    return { ...DEFAULT_MEMORY_RETENTION };
  }
}

export function saveLocalMemoryRetention(config: MemoryRetentionConfig): void {
  try {
    localStorage.setItem(STORAGE_KEYS.memoryRetention, JSON.stringify(config));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalPolicyMap(): PolicyMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.policyMap);
    return raw ? sanitizePolicyMap(JSON.parse(raw)) : createDefaultPolicyMap();
  } catch {
    return createDefaultPolicyMap();
  }
}

export function saveLocalPolicyMap(map: PolicyMap): void {
  try {
    localStorage.setItem(STORAGE_KEYS.policyMap, JSON.stringify(sanitizePolicyMap(map)));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalLimitProof(): LimitProofConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.limitProof);
    if (!raw) return { ...DEFAULT_LIMIT_PROOF_CONFIG };
    const p = JSON.parse(raw) as Partial<LimitProofConfig>;
    return {
      enabled: typeof p.enabled === 'boolean' ? p.enabled : DEFAULT_LIMIT_PROOF_CONFIG.enabled,
      responseCacheEnabled:
        typeof p.responseCacheEnabled === 'boolean'
          ? p.responseCacheEnabled
          : DEFAULT_LIMIT_PROOF_CONFIG.responseCacheEnabled,
      autoContextTrim:
        typeof p.autoContextTrim === 'boolean'
          ? p.autoContextTrim
          : DEFAULT_LIMIT_PROOF_CONFIG.autoContextTrim,
      lightModelForSimpleQueries:
        typeof p.lightModelForSimpleQueries === 'boolean'
          ? p.lightModelForSimpleQueries
          : DEFAULT_LIMIT_PROOF_CONFIG.lightModelForSimpleQueries,
      localBrainFallback:
        typeof p.localBrainFallback === 'boolean'
          ? p.localBrainFallback
          : DEFAULT_LIMIT_PROOF_CONFIG.localBrainFallback,
    };
  } catch {
    return { ...DEFAULT_LIMIT_PROOF_CONFIG };
  }
}

export function saveLocalLimitProof(cfg: LimitProofConfig): void {
  try {
    localStorage.setItem(STORAGE_KEYS.limitProof, JSON.stringify(cfg));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalEvaluations(): ReplyEvaluation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.evaluations);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 200) : [];
  } catch {
    return [];
  }
}

export function saveLocalEvaluations(evals: ReplyEvaluation[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.evaluations, JSON.stringify(evals.slice(0, 200)));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalPromptVersions(): PromptVersion[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.promptVersions);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 15) : [];
  } catch {
    return [];
  }
}

export function saveLocalPromptVersions(versions: PromptVersion[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.promptVersions, JSON.stringify(versions.slice(0, 15)));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalSnapshots(): SystemSnapshot[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.snapshots);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function saveLocalSnapshots(snapshots: SystemSnapshot[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.snapshots, JSON.stringify(snapshots.slice(0, 8)));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalAndroidOptIn(): AndroidAssistantOptIn {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.androidOptIn);
    if (!raw) return { ...DEFAULT_ANDROID_OPT_IN };
    const p = JSON.parse(raw) as Partial<AndroidAssistantOptIn>;
    return {
      notifications: Boolean(p.notifications),
      contacts: Boolean(p.contacts),
      calendar: Boolean(p.calendar),
      location: Boolean(p.location),
      appLauncher: Boolean(p.appLauncher),
      wakeWord: Boolean(p.wakeWord),
    };
  } catch {
    return { ...DEFAULT_ANDROID_OPT_IN };
  }
}

export function saveLocalAndroidOptIn(cfg: AndroidAssistantOptIn): void {
  try {
    localStorage.setItem(STORAGE_KEYS.androidOptIn, JSON.stringify(cfg));
  } catch {
    // Ignore quota issues
  }
}

export function loadLocalGoals(): GoalItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.goals);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 60) : [];
  } catch {
    return [];
  }
}

export function saveLocalGoals(goals: GoalItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.goals, JSON.stringify(goals.slice(0, 60)));
  } catch {
    // Ignore quota issues
  }
}

/** Map extended local memory categories safely onto Firestore's 5 validated schema enums */
function toFirestoreMemoryCategory(cat: MemoryCategory): 'preference' | 'fact' | 'project' | 'habit' | 'other' {
  if (cat === 'preference' || cat === 'fact' || cat === 'project' || cat === 'habit' || cat === 'other') {
    return cat;
  }
  if (cat === 'goal' || cat === 'procedural') return 'project';
  return 'other';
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
      category: toFirestoreMemoryCategory(item.category),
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
      category: toFirestoreMemoryCategory(updates.category),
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
      preferredModel: clean.preferredModel.slice(0, 80),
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
  // Firestore security rules whitelist the 6 canonical dominantMood enums
  const firestoreDominantMood = clean.dominantMood === 'gentle' ? 'devoted' : clean.dominantMood;
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        affection: clean.affection,
        jealousy: clean.jealousy,
        curiosity: clean.curiosity,
        energy: clean.energy,
        dominantMood: firestoreDominantMood,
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
        dominantMood: firestoreDominantMood,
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

// --- Export & Validated Import (v3 backward-compatible with v1/v2, includes Voice Studio clips) ---
export interface SentinelExportBundle {
  version: 3;
  exportedAt: string;
  persona: PersonaConfig;
  mood: MoodState;
  memories: MemoryItem[];
  conversations: Conversation[];
  notes: NoteItem[];
  reminders: ReminderItem[];
  skills: Skill[];
  agents: CustomAgent[];
  activityLog: ActivityLogEntry[];
  voiceClips?: SerializedVoiceClipBackup[];
}

export function buildExportBundle(
  persona: PersonaConfig,
  memories: MemoryItem[],
  conversations: Conversation[],
  mood: MoodState,
  extras?: {
    notes?: NoteItem[];
    reminders?: ReminderItem[];
    skills?: Skill[];
    agents?: CustomAgent[];
    activityLog?: ActivityLogEntry[];
    voiceClips?: SerializedVoiceClipBackup[];
  }
): SentinelExportBundle {
  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    persona: normalizePersona(persona),
    mood: sanitizeMoodState(mood),
    memories,
    conversations,
    notes: extras?.notes ?? [],
    reminders: extras?.reminders ?? [],
    skills: extras?.skills ?? [],
    agents: extras?.agents ?? [],
    activityLog: extras?.activityLog ?? [],
    voiceClips: extras?.voiceClips && extras.voiceClips.length > 0 ? extras.voiceClips : undefined,
  };
}

export function validateImportBundle(rawJson: string): {
  ok: boolean;
  error?: string;
  memories: MemoryItem[];
  conversations: Conversation[];
  persona?: PersonaConfig;
  mood?: MoodState;
  notes: NoteItem[];
  reminders: ReminderItem[];
  skills: Skill[];
  agents: CustomAgent[];
  voiceClips: SerializedVoiceClipBackup[];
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
      notes: [],
      reminders: [],
      skills: [],
      agents: [],
      voiceClips: [],
      blockedMemoriesCount: 0,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      error: 'Backup file format is invalid.',
      memories: [],
      conversations: [],
      notes: [],
      reminders: [],
      skills: [],
      agents: [],
      voiceClips: [],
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

  const notes: NoteItem[] = Array.isArray(obj.notes)
    ? obj.notes
        .slice(0, 200)
        .filter((n): n is NoteItem => Boolean(n) && typeof n === 'object' && typeof n.body === 'string')
        .map((n) => ({
          id: makeSafeId('note'),
          title: typeof n.title === 'string' ? n.title.slice(0, 120) : 'Imported note',
          body: n.body.slice(0, 2000),
          createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
          updatedAt: Date.now(),
        }))
    : [];

  const reminders: ReminderItem[] = Array.isArray(obj.reminders)
    ? obj.reminders
        .slice(0, 200)
        .filter((r): r is ReminderItem => Boolean(r) && typeof r === 'object' && typeof r.text === 'string')
        .map((r) => ({
          id: makeSafeId('rem'),
          text: r.text.slice(0, 300),
          dueLabel: typeof r.dueLabel === 'string' ? r.dueLabel.slice(0, 80) : undefined,
          completed: Boolean(r.completed),
          createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
        }))
    : [];

  const skills: Skill[] = Array.isArray(obj.skills)
    ? obj.skills
        .slice(0, 100)
        .map((s) => sanitizeSkill(s, makeSafeId('skill')))
        .filter((s): s is Skill => Boolean(s))
    : [];

  const agents: CustomAgent[] = Array.isArray(obj.agents)
    ? obj.agents
        .slice(0, 50)
        .map((a) => sanitizeAgent(a, makeSafeId('agent')))
        .filter((a): a is CustomAgent => Boolean(a))
    : [];

  const persona = obj.persona && typeof obj.persona === 'object' ? normalizePersona(obj.persona) : undefined;
  const mood = obj.mood && typeof obj.mood === 'object' ? sanitizeMoodState(obj.mood) : undefined;

  const voiceClips: SerializedVoiceClipBackup[] = Array.isArray(obj.voiceClips)
    ? (obj.voiceClips as unknown[])
        .slice(0, 80)
        .filter(
          (c): c is SerializedVoiceClipBackup =>
            Boolean(c) &&
            typeof c === 'object' &&
            typeof (c as SerializedVoiceClipBackup).dataBase64 === 'string' &&
            (c as SerializedVoiceClipBackup).dataBase64.length > 0
        )
    : [];

  return {
    ok: true,
    memories,
    conversations,
    persona,
    mood,
    notes,
    reminders,
    skills,
    agents,
    voiceClips,
    blockedMemoriesCount,
  };
}
