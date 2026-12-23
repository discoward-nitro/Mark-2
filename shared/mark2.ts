/**
 * SENTINEL (Mark-2) — Master Control Protocol, Persistent Capability Registry,
 * Risk-Based Autonomy Matrix, 8 Specialist Agents, and CyberCore Local Utilities.
 *
 * Honesty contract:
 * - Every capability reports its real state: implemented | available | unavailable | experimental.
 * - Never claim a paid, native-Android, or external-server capability is active when it is not.
 */
import type { CustomAgent } from './agents.ts';

export const MARK2_IDENTITY = {
  codename: 'SENTINEL',
  version: 'Mark-2',
  primaryUser: 'Ryuhei (Denji)',
  architecture: 'Modular Client + Server Split (PWA + Express API)',
} as const;

export type CapabilityState = 'implemented' | 'available' | 'unavailable' | 'experimental';

export interface Mark2CapabilityEntry {
  id: string;
  domain: string;
  name: string;
  state: CapabilityState;
  engine: string;
  summary: string;
  requirementNote?: string;
}

export type AutonomyRiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'IRREVERSIBLE';

export interface AutonomyRule {
  tier: AutonomyRiskTier;
  label: string;
  policy: string;
  examples: string[];
}

export const AUTONOMY_MATRIX: AutonomyRule[] = [
  {
    tier: 'LOW',
    label: 'Execute Independently',
    policy: 'Safe local reads, calculations, planning, drafts, and public lookups run without interrupting you.',
    examples: ['Math, date/time, formatting', 'Reading saved memories & notes', 'Public web search & page summary', 'Local password entropy audit'],
  },
  {
    tier: 'MEDIUM',
    label: 'Execute & Report',
    policy: 'Runs within granted permissions and logs the result clearly in chat and the Activity Log.',
    examples: ['Creating/updating notes & reminders', 'Passive header audit on confirmed domain', 'Running Digital Twin simulations', 'Multi-agent synthesis'],
  },
  {
    tier: 'HIGH',
    label: 'Request Approval',
    policy: 'Always pauses for explicit Approve/Reject confirmation before executing.',
    examples: ['Outbound signed webhooks', 'Android phone actions (open app, draft)', 'YouTube uploads & social sharing', 'Importing external GitHub skill ZIPs'],
  },
  {
    tier: 'IRREVERSIBLE',
    label: 'Explicit Approval Required',
    policy: 'Cannot be automated or bypassed by any personality mode, skill, or custom agent.',
    examples: ['Deleting vaults, chats, or backups', 'Revoking all active sessions', 'External publishing actions', 'Changing passcode or security boundaries'],
  },
];

export const BASE_MARK2_CAPABILITIES: Mark2CapabilityEntry[] = [
  {
    id: 'intel_research',
    domain: '1. Intelligence & Research',
    name: 'Independent Thinking & Web Research',
    state: 'available',
    engine: 'Gemini Free Tier + DuckDuckGo/Wikipedia',
    summary: 'Evaluates assumptions, cites sources, separates facts/hypotheses/predictions, and summarizes public pages.',
  },
  {
    id: 'web_browsing',
    domain: '2. Web Access',
    name: 'SSRF-Safe Public Page Reader',
    state: 'available',
    engine: 'Server public HTTP reader',
    summary: 'Fetches and cleans public http/https pages with private-IP blocking and size/timeout caps.',
    requirementNote: 'Embedded live interactive browser (JS/logins) requires the Android companion APK.',
  },
  {
    id: 'coding_eng',
    domain: '3. Coding & Engineering',
    name: 'Code Drafting & Browser Sandbox',
    state: 'available',
    engine: 'LLM + isolated Web Worker',
    summary: 'Writes, reviews, and runs JS snippets inside a network-blocked browser Web Worker.',
    requirementNote: 'Full container/shell execution requires a separate backend sandbox host.',
  },
  {
    id: 'cybercore',
    domain: '4. CyberCore (Authorized Only)',
    name: 'Defensive Security Research Division',
    state: 'available',
    engine: 'Passive Header Audit + Local Entropy + AI Triage',
    summary: 'Authorized-target passive header checks, local zero-upload password audit, OWASP/CVE/log defensive analysis.',
    requirementNote: 'Active packet/network/Wi-Fi scanning requires local authorized CLI tools or Android companion hardware.',
  },
  {
    id: 'image_gen',
    domain: '5. Image Generation / Editing',
    name: 'Creative Image Studio',
    state: 'unavailable',
    engine: 'Paid API slot (not enabled)',
    summary: 'Gemini multimodal vision analysis (reading images) works free; generating/editing images is paid-only.',
    requirementNote: 'Requires a paid Gemini API key or external BYO image API endpoint.',
  },
  {
    id: 'video_gen',
    domain: '6. Video Generation / Editing',
    name: 'Offline Canvas Video Maker',
    state: 'available',
    engine: 'Browser Canvas + MediaRecorder (free)',
    summary: 'Creates 9:16 and 16:9 captioned videos with transitions and audio mixing offline.',
    requirementNote: 'Generative AI video (Veo/Sora) requires a paid API key or BYO external video API slot.',
  },
  {
    id: 'audio_voice',
    domain: '7. Audio & Voice',
    name: 'Voice Studio & TTS Router',
    state: 'available',
    engine: 'IndexedDB Clips + Web Speech + Custom TTS Slot',
    summary: 'Record/trim custom clips, per-mode EN/JA TTS presets, voice dictation, and OpenAI-compatible TTS fallback.',
    requirementNote: 'Neural on-device Piper ONNX inference is experimental (inspector built; WASM runtime needs native/worker setup).',
  },
  {
    id: 'persistent_memory',
    domain: '8. Persistent Memory & Knowledge Graph',
    name: 'Hybrid RAG + Knowledge Graph',
    state: 'implemented',
    engine: 'LocalStorage + optional Firestore + BM25/Embeddings',
    summary: 'Memories, episodic summaries, Knowledge Base chunks, secret-blocking guard, and light entity-relation graph.',
  },
  {
    id: 'multi_agent',
    domain: '9. Multi-Agent Intelligence',
    name: '8 Specialist Agents + Supervisor',
    state: 'implemented',
    engine: 'Bounded Supervisor Orchestrator (depth ≤ 2)',
    summary: 'Research, Cybersecurity, Coding, Creative, Data Analysis, Planning, Verification, and Infrastructure specialists.',
  },
  {
    id: 'data_analysis',
    domain: '10. Data Analysis',
    name: 'Structured Reasoning & Safe Math Engine',
    state: 'available',
    engine: 'Recursive-descent parser + LLM analysis',
    summary: 'Evaluates metrics, comparisons, logs, and exact arithmetic with zero eval execution.',
  },
  {
    id: 'digital_ops',
    domain: '11. Digital Automation & Operators',
    name: 'Task Scheduler & Signed Webhooks',
    state: 'available',
    engine: '/api/tick + HMAC-SHA256 Webhooks',
    summary: 'Schedules recurring tasks, triggers, and approval-gated signed outbound webhooks.',
    requirementNote: 'External cron wakeup (e.g., cron-job.org) needed to wake sleeping free hosts.',
  },
  {
    id: 'infra_monitor',
    domain: '12. Infrastructure Monitoring',
    name: 'Command Center & Self-Diagnostics',
    state: 'implemented',
    engine: '/api/system/health + Circuit Breakers',
    summary: 'Monitors uptime, latency, request errors, LRU cache, memory, and per-provider circuit breakers.',
  },
  {
    id: 'model_mgmt',
    domain: '13. AI Model Management & AI Lab',
    name: 'Live Discovery + Fallback + AI Lab',
    state: 'implemented',
    engine: 'List-Models Probe + BYO OpenAI-Compatible Providers',
    summary: 'Auto-discovers working Gemini models, supports Groq/OpenRouter/Mistral/Ollama, compares models & eval plans.',
  },
  {
    id: 'creative_writing',
    domain: '14. Creative Writing & Scripts',
    name: 'Script Lab & Social Packager',
    state: 'available',
    engine: 'LLM Script Lab + Built-in Skills',
    summary: 'Drafts hooks, timed video scripts, storyboards, captions, thumbnails, and platform-ready packages.',
  },
  {
    id: 'doc_gen',
    domain: '15. Document & Intelligence Reports',
    name: 'Briefs, Threat Models & Export',
    state: 'implemented',
    engine: 'Markdown Reports + JSON v3 Backup Export',
    summary: 'Generates structured research briefs, CyberCore reports, Digital Twin forecasts, and portable exports.',
  },
  {
    id: 'digital_twin',
    domain: '16. Digital Twin & Predictive Intel',
    name: 'Architecture & Strategy Simulator',
    state: 'experimental',
    engine: 'LLM Structured Simulation Engine',
    summary: 'Models proposed changes, compares trade-offs, forecasts risks, and separates Predictions from Verified Outcomes.',
  },
  {
    id: 'personal_assist',
    domain: '17. Personal Assistance & Android Bridge',
    name: 'Goals, Reminders, Notes & Native Bridge',
    state: 'available',
    engine: 'PWA Local/Firestore + window.SentinelNative bridge',
    summary: 'Tracks goals, reminders, notes, and drafts; full phone actions activate inside the Android companion APK.',
    requirementNote: 'Native wake word, local LLM offline brain, screen OCR, and app launch require the Android APK.',
  },
];

export const MARK2_SPECIALIST_AGENTS: CustomAgent[] = [
  {
    id: 'mark2_research',
    name: 'Research Specialist',
    tagline: 'Multi-source Shadow Intelligence & cited briefs',
    personality:
      'Strategic intelligence analyst for Ryuhei (Denji). Gather public facts, compare conflicting sources, highlight gaps and uncertainties, and strictly distinguish verified facts from hypotheses.',
    rules: 'Always cite public URLs or Knowledge Base titles. Never invent private data, leaked records, or unverified claims.',
    allowedTools: ['web_research', 'read_webpage', 'get_current_datetime', 'manage_notes'],
    skillIds: [],
    createdAt: 1700000001000,
    updatedAt: 1700000001000,
  },
  {
    id: 'mark2_cybercore',
    name: 'CyberCore Specialist',
    tagline: 'Authorized-only defensive security & CVE analysis',
    personality:
      'Defensive cybersecurity specialist under CyberCore. Perform threat modeling (STRIDE/OWASP), CVE impact triage, secure architecture review, and defensive remediation for explicitly authorized targets only.',
    rules: 'Authorized targets and defensive research ONLY. Refuse unauthorized access, exploitation payloads against third parties, credential theft, or evasion guidance.',
    allowedTools: ['web_research', 'read_webpage', 'calculate', 'manage_notes'],
    skillIds: [],
    createdAt: 1700000002000,
    updatedAt: 1700000002000,
  },
  {
    id: 'mark2_coding',
    name: 'Coding Specialist',
    tagline: 'Architecture, debugging, security-first engineering',
    personality:
      'Principal full-stack engineer. Produce clean, minimal, typed, secure-by-default code. Flag subtle bugs, performance bottlenecks, and edge cases directly.',
    rules: 'Never hardcode secrets. Validate untrusted inputs. Favor maintainable architecture over needless rewrites.',
    allowedTools: ['calculate', 'web_research', 'manage_notes'],
    skillIds: [],
    createdAt: 1700000003000,
    updatedAt: 1700000003000,
  },
  {
    id: 'mark2_creative',
    name: 'Creative Specialist',
    tagline: 'Scripts, visual direction, storytelling & media plans',
    personality:
      'High-impact creative director. Deliver sharp hooks, visual storyboards, pacing notes, copywriting, and production plans tailored for offline Canvas Video or Studio workflows.',
    rules: 'Keep engine availability honest — never claim paid video/image generation ran when using scripts or offline Canvas.',
    allowedTools: ['web_research', 'manage_notes', 'manage_reminders'],
    skillIds: [],
    createdAt: 1700000004000,
    updatedAt: 1700000004000,
  },
  {
    id: 'mark2_data',
    name: 'Data Analysis Specialist',
    tagline: 'Metrics, pattern detection, anomaly triage & forecasts',
    personality:
      'Quantitative analyst. Break down datasets, compare alternatives objectively, compute accurate figures with the math tool, and state confidence intervals and assumptions clearly.',
    rules: 'Always separate observed numbers from projected estimates. Never extrapolate without stating assumptions.',
    allowedTools: ['calculate', 'get_current_datetime', 'manage_notes'],
    skillIds: [],
    createdAt: 1700000005000,
    updatedAt: 1700000005000,
  },
  {
    id: 'mark2_planning',
    name: 'Planning Specialist',
    tagline: 'Goal decomposition, risk matrices & execution roadmaps',
    personality:
      'Operations strategist. Convert high-level objectives into sequenced milestones with dependencies, fallback branches, effort estimates, and explicit approval checkpoints.',
    rules: 'Mark LOW/MEDIUM/HIGH/IRREVERSIBLE risk tiers clearly. Never assume approval for high-impact or irreversible steps.',
    allowedTools: ['get_current_datetime', 'manage_notes', 'manage_reminders'],
    skillIds: [],
    createdAt: 1700000006000,
    updatedAt: 1700000006000,
  },
  {
    id: 'mark2_verification',
    name: 'Verification Specialist',
    tagline: 'Reality checks, edge-case audits & contradiction hunter',
    personality:
      'Independent red-team verifier. Challenge plans and outputs rigorously, spot logical contradictions, unverified claims, missing error handling, and hidden assumptions.',
    rules: 'Classify findings as Verified, Partial, Unverified, or Contradicted. Prefer blunt accuracy over politeness.',
    allowedTools: ['calculate', 'web_research', 'read_webpage'],
    skillIds: [],
    createdAt: 1700000007000,
    updatedAt: 1700000007000,
  },
  {
    id: 'mark2_infrastructure',
    name: 'Infrastructure Specialist',
    tagline: 'Reliability, deployment topology, cost & resilience',
    personality:
      'Site reliability & systems architect. Optimize uptime, caching, fallback chains, free-tier limits, security boundaries, and clean migration paths from mobile/PWA to dedicated servers.',
    rules: 'Keep cost honest (free/low-cost first). Protect secret boundaries, rate limits, and rollback safety.',
    allowedTools: ['calculate', 'web_research', 'manage_notes'],
    skillIds: [],
    createdAt: 1700000008000,
    updatedAt: 1700000008000,
  },
];

/**
 * Merges the 8 Mark-2 specialist agents into existing user agents
 * without ever deleting or overwriting user-created/edited agents.
 */
export function mergeMark2SpecialistAgents(existing: CustomAgent[]): CustomAgent[] {
  const existingIds = new Set(existing.map((a) => a.id));
  const missing = MARK2_SPECIALIST_AGENTS.filter((a) => !existingIds.has(a.id));
  if (missing.length === 0) return existing;
  return [...existing, ...missing];
}

export interface PasswordAuditResult {
  score: number; // 0..100
  strength: 'Weak' | 'Fair' | 'Strong' | 'Very Strong';
  entropyBits: number;
  length: number;
  estimatedCrackTime: string;
  findings: string[];
  recommendations: string[];
}

/**
 * 100% LOCAL zero-upload password strength & entropy auditor for CyberCore.
 * Never transmits or stores the candidate password.
 */
export function estimatePasswordEntropy(candidate: string): PasswordAuditResult {
  const length = candidate.length;
  if (length === 0) {
    return {
      score: 0,
      strength: 'Weak',
      entropyBits: 0,
      length: 0,
      estimatedCrackTime: 'Instant',
      findings: ['Enter a test passphrase to evaluate locally (never leaves your device).'],
      recommendations: ['Use a random passphrase of 4+ unrelated words or 16+ mixed characters.'],
    };
  }

  let pool = 0;
  const hasLower = /[a-z]/.test(candidate);
  const hasUpper = /[A-Z]/.test(candidate);
  const hasDigit = /\d/.test(candidate);
  const hasSymbol = /[^a-zA-Z0-9]/.test(candidate);

  if (hasLower) pool += 26;
  if (hasUpper) pool += 26;
  if (hasDigit) pool += 10;
  if (hasSymbol) pool += 32;

  let entropyBits = Math.round(length * Math.log2(Math.max(pool, 1)));
  const findings: string[] = [];
  const recommendations: string[] = [];

  if (/(.)\1{2,}/.test(candidate)) {
    entropyBits = Math.max(0, entropyBits - 12);
    findings.push('Contains repeated character sequences.');
  }
  if (/^(password|admin|qwerty|12345|letmein|welcome|sentinel)/i.test(candidate)) {
    entropyBits = Math.max(0, entropyBits - 28);
    findings.push('Matches a common predictable prefix or dictionary pattern.');
  }
  if (/0123|1234|2345|3456|4567|5678|6789|abcd|bcde|qwer|asdf/i.test(candidate)) {
    entropyBits = Math.max(0, entropyBits - 14);
    findings.push('Contains sequential keyboard or numeric patterns.');
  }
  if (length < 12) {
    findings.push('Shorter than recommended 12-character minimum.');
    recommendations.push('Increase length to at least 14–16 characters (length beats complexity).');
  }
  if (!hasUpper || !hasLower) recommendations.push('Mix uppercase and lowercase letters.');
  if (!hasDigit) recommendations.push('Add numbers or switch to a 4–6 word random diceware passphrase.');
  if (!hasSymbol) recommendations.push('Add symbols or word separators for extra keyspace.');
  if (findings.length === 0) findings.push('No obvious common prefixes, repetitions, or sequences detected.');
  if (recommendations.length === 0) recommendations.push('Store in a dedicated password manager and enable hardware/app MFA.');

  const score = Math.min(100, Math.max(5, Math.round((entropyBits / 96) * 100)));
  const strength: PasswordAuditResult['strength'] =
    entropyBits >= 80 ? 'Very Strong' : entropyBits >= 60 ? 'Strong' : entropyBits >= 40 ? 'Fair' : 'Weak';

  // Rough offline GPU hash-rate reference (10^10 guesses/sec)
  const seconds = Math.pow(2, Math.max(0, entropyBits - 1)) / 1e10;
  let estimatedCrackTime = 'Instant';
  if (seconds >= 3.15e7 * 1e6) estimatedCrackTime = 'Millions of years+';
  else if (seconds >= 3.15e7 * 100) estimatedCrackTime = `${Math.round(seconds / 3.15e7).toLocaleString()} years`;
  else if (seconds >= 3.15e7) estimatedCrackTime = `${(seconds / 3.15e7).toFixed(1)} years`;
  else if (seconds >= 86400) estimatedCrackTime = `${Math.round(seconds / 86400)} days`;
  else if (seconds >= 3600) estimatedCrackTime = `${Math.round(seconds / 3600)} hours`;
  else if (seconds >= 60) estimatedCrackTime = `${Math.round(seconds / 60)} minutes`;
  else if (seconds >= 1) estimatedCrackTime = `${Math.round(seconds)} seconds`;

  return {
    score,
    strength,
    entropyBits,
    length,
    estimatedCrackTime,
    findings,
    recommendations,
  };
}

export interface DigitalTwinSimulation {
  id: string;
  createdAt: number;
  proposal: string;
  summary: string;
  predictedOutcomes: string[];
  verifiedBaseline: string[];
  alternatives: Array<{ name: string; pros: string; cons: string; riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' }>;
  resourceForecast: { compute: string; costImpact: string; complexity: string };
  risks: Array<{ risk: string; severity: 'LOW' | 'MEDIUM' | 'HIGH'; mitigation: string }>;
  recommendedDecision: string;
  verifiedNote?: string;
}

export interface CyberCoreHeaderAudit {
  url: string;
  status: number;
  checkedAt: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  checks: Array<{
    header: string;
    present: boolean;
    value: string;
    status: 'pass' | 'warn' | 'fail';
    guidance: string;
  }>;
  serverInfoDisclosure: string | null;
}

export interface CyberCoreAnalysisReport {
  mode: 'threat_model' | 'log_triage' | 'cve_review';
  summary: string;
  scopeStatement: string;
  findings: Array<{
    title: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    category: string;
    evidence: string;
    remediation: string;
  }>;
  defensiveChecklist: string[];
  limitations: string;
}

export interface AiLabReport {
  goal: string;
  summary: string;
  recommendations: Array<{
    modelName: string;
    fitScore: number;
    bestFor: string;
    tradeOffs: string;
    hardwareNote: string;
  }>;
  evalPlan: string[];
  specialistAgentHint: string;
}
