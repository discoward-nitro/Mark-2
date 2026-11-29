/**
 * Feature Flags & Safety Gates for SENTINEL v2.
 * High-risk capabilities (browser automation, self-upgrade, autonomous execution)
 * stay OFF by default and cannot be toggled by persona, mode, mood, skills, or agents.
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
    label: 'Chat, Persona, Mood & Memory Vault',
    phase: 'Core',
    enabled: true,
    riskLevel: 'standard',
    description: 'Streaming HUD chat, JARVIS/MIX/ULTRON modes, simulated mood, voice, and secret-guarded memory.',
  },
  toolsAndResearch: {
    id: 'toolsAndResearch',
    label: 'Function Tools & Public Web Research',
    phase: 'Active',
    enabled: true,
    riskLevel: 'standard',
    description: 'Calculator, date/time, notes, reminders, and free public web/Wikipedia search with private-IP blocking.',
  },
  skillsAndAgents: {
    id: 'skillsAndAgents',
    label: 'Skills & Agent Forge',
    phase: 'Active',
    enabled: true,
    riskLevel: 'standard',
    description: 'Reusable markdown skills and custom user-forged assistants bounded by SENTINEL safety rules.',
  },
  creatorStudio: {
    id: 'creatorStudio',
    label: 'Creator Studio & Publish Assistant',
    phase: 'Active',
    enabled: true,
    riskLevel: 'standard',
    description: 'Script lab, offline in-browser Canvas video maker, Web Share handoff, and approval-gated YouTube OAuth.',
  },
  phoneActionsBridge: {
    id: 'phoneActionsBridge',
    label: 'Android Phone Actions (Approve-Only)',
    phase: 'Active',
    enabled: true,
    riskLevel: 'standard',
    description: 'Allowlisted Android bridge proposals via mandatory Approve/Reject cards logged in Activity.',
  },
  browserAutomation: {
    id: 'browserAutomation',
    label: 'Browser Automation / Auto-Clicking',
    phase: 'Locked',
    enabled: false,
    riskLevel: 'high',
    description: 'OFF by default. SENTINEL never taps, clicks, or types inside other apps or websites automatically.',
  },
  selfUpgrade: {
    id: 'selfUpgrade',
    label: 'Automatic Self-Modification',
    phase: 'Locked',
    enabled: false,
    riskLevel: 'high',
    description: 'OFF by default. Evolve tab only suggests copyable AI Studio prompts—nothing changes automatically.',
  },
  autonomousExecution: {
    id: 'autonomousExecution',
    label: 'Autonomous Background Execution',
    phase: 'Locked',
    enabled: false,
    riskLevel: 'high',
    description: 'OFF by default. SENTINEL and forged agents act only when you message them and approve external actions.',
  },
};
