/**
 * WAVE C & D — Policy Engine (Allow / Ask / Deny), Limit-Proof Config,
 * Self-Evaluation / Prompt Versions / Skill Suggestions,
 * Android Assistant Opt-In Modules, and Connectivity Registries.
 */
import type { ToolName } from './tools.ts';

export type PolicyActionId =
  | ToolName
  | 'code_sandbox'
  | 'webhook_send'
  | 'multi_agent'
  | 'vision_upload';

export type PolicyDecision = 'allow' | 'ask' | 'deny';

export interface PolicyRuleMeta {
  id: PolicyActionId;
  label: string;
  description: string;
  /** External-effect actions can NEVER be set to silent 'allow' — only 'ask' or 'deny'. */
  externalEffect: boolean;
  defaultDecision: PolicyDecision;
}

export const POLICY_CATALOG: PolicyRuleMeta[] = [
  {
    id: 'calculate',
    label: 'Calculator',
    description: 'Evaluate math expressions safely without eval.',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'get_current_datetime',
    label: 'Date & Time',
    description: 'Check current clock, calendar date, and timezone.',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'manage_notes',
    label: 'Personal Notes',
    description: 'Create, list, and delete in-app notes.',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'manage_reminders',
    label: 'Reminders',
    description: 'Create, complete, and delete in-app reminders.',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'web_research',
    label: 'Free Web Research',
    description: 'Search public DuckDuckGo / Wikipedia sources (SSRF-guarded).',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'read_webpage',
    label: 'Public Page Reader',
    description: 'Fetch and summarize a public http(s) URL (no passwords).',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'vision_upload',
    label: 'Vision (Photo / Screenshot)',
    description: 'Send images you upload to the AI model for analysis.',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'code_sandbox',
    label: 'Browser Code Sandbox',
    description: 'Run JavaScript snippets inside an isolated browser Web Worker.',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'multi_agent',
    label: 'Multi-Agent Supervisor',
    description: 'Delegate subtasks to your forged agents (max depth 2).',
    externalEffect: false,
    defaultDecision: 'allow',
  },
  {
    id: 'propose_phone_action',
    label: 'Android Phone Actions',
    description: 'Open apps, links, YouTube search, WhatsApp draft, or settings.',
    externalEffect: true,
    defaultDecision: 'ask',
  },
  {
    id: 'webhook_send',
    label: 'Signed Outbound Webhooks',
    description: 'Send an HMAC-SHA256 signed POST payload to a public URL.',
    externalEffect: true,
    defaultDecision: 'ask',
  },
];

export type PolicyMap = Record<PolicyActionId, PolicyDecision>;

export function createDefaultPolicyMap(): PolicyMap {
  const map = {} as PolicyMap;
  for (const item of POLICY_CATALOG) {
    map[item.id] = item.defaultDecision;
  }
  return map;
}

export function sanitizePolicyMap(raw: unknown): PolicyMap {
  const base = createDefaultPolicyMap();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  for (const meta of POLICY_CATALOG) {
    const val = obj[meta.id];
    if (val === 'allow' || val === 'ask' || val === 'deny') {
      // Security invariant: external-effect actions can NEVER bypass approval via 'allow'
      base[meta.id] = meta.externalEffect && val === 'allow' ? 'ask' : val;
    }
  }
  return base;
}

// --- Limit-Proof Mode Configuration (Wave C) ---
export interface LimitProofConfig {
  enabled: boolean;
  responseCacheEnabled: boolean;
  autoContextTrim: boolean;
  lightModelForSimpleQueries: boolean;
  localBrainFallback: boolean;
}

export const DEFAULT_LIMIT_PROOF_CONFIG: LimitProofConfig = {
  enabled: true,
  responseCacheEnabled: true,
  autoContextTrim: true,
  lightModelForSimpleQueries: true,
  localBrainFallback: true,
};

// --- Self-Evaluation, Prompt Versions & Skill Suggestions (Wave C) ---
export interface ReplyEvaluation {
  messageId: string;
  thumb: 'up' | 'down';
  score: number; // 1..5
  note?: string;
  modelUsed?: string;
  createdAt: number;
}

export interface PromptVersion {
  id: string;
  label: string;
  systemPrompt: string;
  createdAt: number;
}

export interface PendingSkillSuggestion {
  id: string;
  name: string;
  description: string;
  instructions: string;
  triggerPhrases: string[];
  detectedPattern: string;
  createdAt: number;
}

// --- Snapshots & Rollback (Wave D) ---
export interface SystemSnapshot {
  id: string;
  label: string;
  createdAt: number;
  summary: string;
  payloadJson: string;
}

// --- Android Assistant Opt-In Modules (Wave D — UI + Native Bridge Only) ---
export interface AndroidAssistantOptIn {
  notifications: boolean;
  contacts: boolean;
  calendar: boolean;
  location: boolean;
  appLauncher: boolean;
  wakeWord: boolean;
}

export const DEFAULT_ANDROID_OPT_IN: AndroidAssistantOptIn = {
  notifications: false,
  contacts: false,
  calendar: false,
  location: false,
  appLauncher: false,
  wakeWord: false,
};

export interface WebhookTarget {
  id: string;
  name: string;
  url: string;
  secretConfigured: boolean;
  lastStatus?: string;
  createdAt: number;
}
