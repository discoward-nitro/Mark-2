/**
 * Shared Data Contracts for SENTINEL v2.
 */
import type { ProposedPhoneAction } from './phoneActions.ts';
import type { PlanStep } from './tasks.ts';
import type { ToolCallRecord } from './tools.ts';

export type MemoryCategory =
  | 'preference'
  | 'fact'
  | 'project'
  | 'habit'
  | 'procedural'
  | 'relationship'
  | 'goal'
  | 'failure'
  | 'other';
export type MemorySource = 'auto' | 'manual' | 'import';

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  source: MemorySource;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelUsed?: string;
  agentName?: string;
  toolCalls?: ToolCallRecord[];
  skillsUsed?: string[];
  proposedActions?: ProposedPhoneAction[];
  planSteps?: PlanStep[];
  imageAttached?: { name: string; mimeType: string };
  cachedReply?: boolean;
  localFallback?: boolean;
  evaluation?: 'up' | 'down';
  realityCheck?: 'verified' | 'partial' | 'failed' | 'unverified';
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  agentId?: string;
  pinned?: boolean;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export type ProviderErrorCode =
  | 'missing_key'
  | 'invalid_key'
  | 'model_not_found'
  | 'quota'
  | 'region_not_supported'
  | 'overloaded'
  | 'network_error'
  | 'error';

export interface ProviderHealth {
  status: 'healthy' | 'degraded' | 'cooldown' | 'unconfigured';
  errorCode?: ProviderErrorCode;
  lastError?: string;
  lastStatusCode?: number;
  lastCheckedAt?: number;
  lastLatencyMs?: number;
}

export interface AvailableModelOption {
  id: string;
  label: string;
  provider: 'gemini' | 'groq' | 'openrouter' | 'ollama' | 'custom';
  tier: 'free' | 'local';
  available: boolean;
  verifiedWithKey?: boolean;
  description: string;
  isCustom?: boolean;
  baseUrl?: string;
  modelName?: string;
  maskedKey?: string;
  health?: ProviderHealth;
}

export interface ProviderDiagnostic {
  providerId: string;
  provider: 'gemini' | 'groq' | 'openrouter' | 'ollama' | 'custom';
  label: string;
  configured: boolean;
  status: 'ok' | ProviderErrorCode;
  errorCode: ProviderErrorCode | null;
  errorMessage: string | null;
  discoveredModels: string[];
  workingDefaultModels: string[];
  checkedAt: number;
  latencyMs?: number;
}

export interface VideoProviderStatus {
  configured: boolean;
  name: string;
  baseUrl: string;
  model: string;
  maskedKey: string;
  lastError?: string;
}

export interface ResearchQuery {
  query: string;
  maxSources: number;
}

export interface ResearchSource {
  url: string;
  title: string;
  snippet: string;
  fetchedAt: number;
  verifiedPublicHost: boolean;
}

export interface ResearchReport {
  query: string;
  summary: string;
  agreements: string[];
  differences: string[];
  sources: ResearchSource[];
}

export interface ApprovalActionCard {
  id: string;
  title: string;
  actionType: 'post' | 'send' | 'delete' | 'open_app' | 'run_script';
  targetSummary: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  decidedAt?: number;
}

export interface AuditLogEntry {
  id: string;
  actionId: string;
  summary: string;
  decision: 'approved' | 'rejected' | 'blocked';
  timestamp: number;
}
