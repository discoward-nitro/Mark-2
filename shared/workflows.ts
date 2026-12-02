/**
 * Shared Data Contracts for SENTINEL Final Upgrade:
 * - Work Modes (AEGIS, OVERLORD, ORACLE, PHANTOM, TITAN)
 * - Goals & Habits (Goal Guardian)
 * - Living Project Brain
 * - Opportunity Radar
 * - Voice Studio (Per-mode presets, Voice Packs, Custom TTS, Rights attestation)
 * - Skill ZIP/GitHub scan & disabled script metadata
 */
import type { AssistantMode } from './persona.ts';

// --- Item 6: Work Modes (separate from the 3 personality modes) ---
export type WorkMode = 'aegis' | 'overlord' | 'oracle' | 'phantom' | 'titan';

export interface WorkModeMeta {
  id: WorkMode;
  label: string;
  tagline: string;
  description: string;
  systemInstruction: string;
}

export const WORK_MODE_META: Record<WorkMode, WorkModeMeta> = {
  aegis: {
    id: 'aegis',
    label: 'AEGIS',
    tagline: 'User-directed assistant',
    description: 'Balanced, responsive assistant that follows your lead with concise, reliable answers.',
    systemInstruction: `ACTIVE WORK MODE: AEGIS (DEFAULT — USER-DIRECTED)
- Follow the user's explicit direction concisely and accurately.
- Use tools only when genuinely helpful; keep plans lightweight and clear.`,
  },
  overlord: {
    id: 'overlord',
    label: 'OVERLORD',
    tagline: 'Multi-step plans & multi-agent orchestration',
    description: 'Breaks complex goals into numbered multi-step plans and coordinates Forge agents within your explicit permissions.',
    systemInstruction: `ACTIVE WORK MODE: OVERLORD (MULTI-STEP PLANNER)
- For non-trivial tasks, lay out a crisp numbered execution plan (Step 1, Step 2, ...) with owners/tools and clear verification criteria.
- Stay strictly within explicit user permissions and policy engine rules; never claim an external action executed before user approval.`,
  },
  oracle: {
    id: 'oracle',
    label: 'ORACLE',
    tagline: 'Research-first with sources & confidence',
    description: 'Prioritizes verified web/KB sources, cites clickable links, and explicitly states confidence and uncertainty.',
    systemInstruction: `ACTIVE WORK MODE: ORACLE (RESEARCH-FIRST)
- Prioritize verifiable evidence via web_research, read_webpage, and Knowledge Base snippets before answering factual questions.
- End factual answers with explicit **Confidence:** (High / Medium / Low), clickable **Sources**, and any **Uncertainty / Gaps** honestly.`,
  },
  phantom: {
    id: 'phantom',
    label: 'PHANTOM',
    tagline: 'Scheduled tasks & low-noise in-app digest',
    description: 'Focuses on queued scheduled tasks, reminders, and compact in-app digests while the app/server is awake (no hidden surveillance).',
    systemInstruction: `ACTIVE WORK MODE: PHANTOM (LOW-NOISE SCHEDULER & DIGEST)
- Keep replies compact, calm, and structured as an actionable digest (Key items -> Next scheduled step).
- Remember scheduled tasks run only while the server/app is awake or woken via /api/tick; never claim hidden background surveillance.`,
  },
  titan: {
    id: 'titan',
    label: 'TITAN',
    tagline: 'Maximum reasoning, consensus & verification',
    description: 'Applies deepest multi-step verification, challenges assumptions, supports multi-provider consensus when keys exist, and reports limits honestly.',
    systemInstruction: `ACTIVE WORK MODE: TITAN (MAXIMUM REASONING & VERIFICATION)
- Think thoroughly: verify edge cases, check math/logic explicitly, and cross-examine assumptions before finalizing.
- Include a brief **Reality Check** status label ([Verified] / [Partial] / [Failed] / [Unverified]) on key claims and report any limits or missing data honestly.`,
  },
};

export type AdaptiveReplyStyle = 'auto' | 'concise' | 'structured' | 'deep';

// --- Item 5: Voice Studio ---
export interface ModeVoicePreset {
  voiceName: string;
  pitch: number; // 0.5 .. 1.8
  rate: number;  // 0.6 .. 1.6
}

export type VoicePresetsByMode = Record<AssistantMode, ModeVoicePreset>;

export const DEFAULT_VOICE_PRESETS: VoicePresetsByMode = {
  jarvis: { voiceName: '', pitch: 0.94, rate: 1.0 },
  mix: { voiceName: '', pitch: 1.14, rate: 1.06 },
  ultron: { voiceName: '', pitch: 0.78, rate: 0.92 },
};

export type VoiceClipEvent =
  | 'greeting'
  | 'happy'
  | 'jealous'
  | 'annoyed-cute'
  | 'sad'
  | 'goodbye'
  | 'thinking'
  | 'error'
  | 'teasing'
  | 'kind';

export const VOICE_CLIP_EVENTS: VoiceClipEvent[] = [
  'greeting',
  'happy',
  'jealous',
  'annoyed-cute',
  'sad',
  'goodbye',
  'thinking',
  'error',
  'teasing',
  'kind',
];

export type VoiceClipModeScope = AssistantMode | 'all';

export interface VoicePackClipMeta {
  id: string;
  name: string;
  event: VoiceClipEvent;
  mode: VoiceClipModeScope;
  mimeType: string;
  sizeBytes: number;
  durationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  createdAt: number;
}

export interface CustomTtsStatus {
  configured: boolean;
  name: string;
  baseUrl: string;
  model: string;
  voice: string;
  maskedKey: string;
  usageCount: number;
  lastError?: string;
}

// --- Item 7 & 8: Goals, Habits, Living Project Brain, Opportunity Radar ---
export interface GoalItem {
  id: string;
  title: string;
  targetDate?: string;
  progress: number; // 0..100
  status: 'active' | 'completed' | 'paused';
  notes?: string;
  lastNudgedDay?: string; // YYYY-MM-DD — Goal Guardian max 1 gentle nudge/day
  createdAt: number;
  updatedAt: number;
}

export interface HabitItem {
  id: string;
  title: string;
  cadence: 'daily' | 'weekly';
  streak: number;
  completedDays: string[]; // YYYY-MM-DD
  createdAt: number;
}

export interface ProjectTaskItem {
  id: string;
  text: string;
  done: boolean;
}

export interface ProjectPendingUpdate {
  id: string;
  summary: string;
  decision?: string;
  nextAction?: string;
  taskText?: string;
  proposedAt: number;
}

export interface LivingProject {
  id: string;
  name: string;
  summary: string;
  status: 'active' | 'paused' | 'done';
  history: Array<{ id: string; text: string; createdAt: number }>;
  decisions: Array<{ id: string; text: string; createdAt: number }>;
  tasks: ProjectTaskItem[];
  nextActions: string[];
  pendingUpdates: ProjectPendingUpdate[];
  createdAt: number;
  updatedAt: number;
}

export interface OpportunityTopic {
  id: string;
  topic: string;
  approved: boolean;
  lastDigestSummary?: string;
  lastSources?: Array<{ title: string; url: string }>;
  lastCheckedAt?: number;
}

// --- Item 4: Skill ZIP/GitHub Security Scan ---
export interface SkillScriptFile {
  path: string;
  content: string;
  sizeBytes: number;
  disabled: true; // Always disabled on import; only runs in Web Worker sandbox after approval
}

export interface SkillScanFlag {
  severity: 'warn' | 'high';
  pattern: string;
  excerpt: string;
}

export interface SkillImportCandidate {
  id: string;
  name: string;
  description: string;
  instructions: string;
  sourceLabel: string;
  sizeBytes: number;
  referenceFiles: Array<{ path: string; sizeBytes: number; preview: string }>;
  scripts: SkillScriptFile[];
  scanFlags: SkillScanFlag[];
  triggerPhrases: string[];
}

export type RealityCheckStatus = 'verified' | 'partial' | 'failed' | 'unverified';
