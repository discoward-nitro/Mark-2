/**
 * Feature Flags & Safety Gates for SENTINEL.
 * Risky capabilities and future phases are OFF by default and require
 * explicit opt-in once built and verified.
 */

export interface FeatureFlagInfo {
  id: string;
  label: string;
  phase: string;
  enabled: boolean;
  riskLevel: 'standard' | 'high';
  description: string;
}

export const PHASE_FEATURE_FLAGS: Record<string, FeatureFlagInfo> = {
  chatAndMemory: {
    id: 'chatAndMemory',
    label: 'Chat, Persona & Memory Vault',
    phase: 'Phase 1',
    enabled: true,
    riskLevel: 'standard',
    description: 'Streaming chat, editable persona, voice input/output, and private memory.',
  },
  webResearch: {
    id: 'webResearch',
    label: 'Web Research & Source Summarizer',
    phase: 'Phase 2',
    enabled: false,
    riskLevel: 'standard',
    description: 'Search, fetch public pages with SSRF guard, compare sources, and cite links.',
  },
  plannerApprovals: {
    id: 'plannerApprovals',
    label: 'Task Planner & Approval Gate',
    phase: 'Phase 3',
    enabled: false,
    riskLevel: 'high',
    description: 'Multi-step goal plans with mandatory Approve/Reject cards and immutable audit log.',
  },
  androidCompanionBridge: {
    id: 'androidCompanionBridge',
    label: 'Android Companion Bridge',
    phase: 'Phase 4',
    enabled: false,
    riskLevel: 'high',
    description: 'One-time code pairing with allowlisted Android intents and on-device confirmations.',
  },
  creatorStudio: {
    id: 'creatorStudio',
    label: 'Creator Studio (Official OAuth APIs)',
    phase: 'Phase 5',
    enabled: false,
    riskLevel: 'high',
    description: 'Draft scripts and captions; upload via official OAuth APIs only after approval.',
  },
  browserAutomation: {
    id: 'browserAutomation',
    label: 'Browser Automation',
    phase: 'Locked',
    enabled: false,
    riskLevel: 'high',
    description: 'Disabled by default for safety. Requires explicit owner switch when implemented.',
  },
  selfUpgrade: {
    id: 'selfUpgrade',
    label: 'Self-Upgrade Pull Requests',
    phase: 'Phase 6',
    enabled: false,
    riskLevel: 'high',
    description: 'Propose tested diffs/PRs only. No unsupervised self-modification ever.',
  },
  autonomousExecution: {
    id: 'autonomousExecution',
    label: 'Autonomous Execution',
    phase: 'Locked',
    enabled: false,
    riskLevel: 'high',
    description: 'Off by default. External actions always require explicit human approval.',
  },
};
