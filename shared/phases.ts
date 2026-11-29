/**
 * Shared Data Contracts for SENTINEL Phase 1 through Phase 6.
 * Phase 1 types are active today; Phase 2-6 interfaces define the clean
 * architecture so upcoming phases plug in without rewriting Phase 1.
 */

export type MemoryCategory = 'preference' | 'fact' | 'project' | 'habit' | 'other';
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
  createdAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface AvailableModelOption {
  id: string;
  label: string;
  provider: 'gemini' | 'groq' | 'openrouter' | 'ollama';
  tier: 'free' | 'local';
  available: boolean;
  description: string;
}

// --- Phase 2: Web Research (Designed now, built after Phase 1 confirmation) ---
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

// --- Phase 3: Planner & Approval Gate (Contract only) ---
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
