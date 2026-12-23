import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  FlaskConical,
  GitBranch,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ActivityLogEntry } from '../../shared/activityLog';
import type { CustomAgent } from '../../shared/agents';
import {
  AUTONOMY_MATRIX,
  BASE_MARK2_CAPABILITIES,
  MARK2_IDENTITY,
  MARK2_SPECIALIST_AGENTS,
  estimatePasswordEntropy,
  type AiLabReport,
  type CapabilityState,
  type CyberCoreAnalysisReport,
  type CyberCoreHeaderAudit,
  type DigitalTwinSimulation,
  type Mark2CapabilityEntry,
} from '../../shared/mark2';
import type { AvailableModelOption, VideoProviderStatus } from '../../shared/phases';
import type { CustomTtsStatus } from '../../shared/workflows';

type Mark2SubTab = 'command' | 'cybercore' | 'twin' | 'ailab' | 'privacy';

interface Mark2CommandCenterProps {
  sessionToken: string;
  isOnline: boolean;
  models: AvailableModelOption[];
  agents: CustomAgent[];
  memoriesCount: number;
  knowledgeDocsCount: number;
  enabledSkillsCount: number;
  openRemindersCount: number;
  activityLog: ActivityLogEntry[];
  videoProvider: VideoProviderStatus;
  ttsProvider: CustomTtsStatus;
  onChatWithAgent: (agent: CustomAgent) => void;
  onOpenSettingsTab: (sub: 'models' | 'video' | 'voice' | 'activity') => void;
  onOpenOpsTab: () => void;
  onLockApp: () => void;
  onRevokeAllSessions: () => void;
  onLogActivity: (title: string, details: string, status: 'ok' | 'approved' | 'error') => void;
}

interface CapabilitiesApiPayload {
  inspectedAt: number;
  capabilities: Mark2CapabilityEntry[];
  summary: {
    implemented: number;
    available: number;
    experimental: number;
    unavailable: number;
    total: number;
  };
  runtime: {
    workingProviders: number;
    totalModels: number;
    openCircuits: number;
    youtubeConnected: boolean;
    videoApiConfigured: boolean;
    customTtsConfigured: boolean;
    webhooksCount: number;
    scheduledTasksCount: number;
    telemetry?: {
      uptimeSec?: number;
      totalRequests?: number;
      errorRate?: number;
      avgLatencyMs?: number;
    };
  };
}

const TWIN_STORAGE_KEY = 'sentinel_mark2_digital_twin_history_v1';

function loadSavedSimulations(): DigitalTwinSimulation[] {
  try {
    const raw = localStorage.getItem(TWIN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [];
  }
}

function saveSimulations(items: DigitalTwinSimulation[]): void {
  try {
    localStorage.setItem(TWIN_STORAGE_KEY, JSON.stringify(items.slice(0, 10)));
  } catch {
    // Ignore quota limits
  }
}

const STATE_BADGE: Record<CapabilityState, string> = {
  implemented: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  available: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  experimental: 'bg-purple-500/15 text-purple-300 border-purple-500/35',
  unavailable: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
};

const SEV_BADGE: Record<string, string> = {
  CRITICAL: 'bg-rose-600/25 text-rose-200 border-rose-500/50',
  HIGH: 'bg-rose-500/18 text-rose-300 border-rose-500/40',
  MEDIUM: 'bg-amber-500/18 text-amber-200 border-amber-500/35',
  LOW: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
};

export const Mark2CommandCenter: React.FC<Mark2CommandCenterProps> = ({
  sessionToken,
  isOnline,
  models,
  agents,
  memoriesCount,
  knowledgeDocsCount,
  enabledSkillsCount,
  openRemindersCount,
  activityLog,
  videoProvider,
  ttsProvider,
  onChatWithAgent,
  onOpenSettingsTab,
  onOpenOpsTab,
  onLockApp,
  onRevokeAllSessions,
  onLogActivity,
}) => {
  const [subTab, setSubTab] = useState<Mark2SubTab>('command');

  // --- Master Control Protocol Capability Registry ---
  const [capData, setCapData] = useState<CapabilitiesApiPayload | null>(null);
  const [capLoading, setCapLoading] = useState(false);
  const [capFilter, setCapFilter] = useState<'all' | CapabilityState>('all');
  const [capError, setCapError] = useState<string | null>(null);

  const loadCapabilities = useCallback(
    async (refresh = false) => {
      if (!isOnline || !sessionToken) return;
      setCapLoading(true);
      setCapError(null);
      try {
        const res = await fetch(`/api/mark2/capabilities${refresh ? '?refresh=1' : ''}`, {
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
        const json = (await res.json()) as CapabilitiesApiPayload & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Could not inspect capabilities.');
        setCapData(json);
      } catch (err) {
        setCapError(err instanceof Error ? err.message : 'Capability inspection failed.');
      } finally {
        setCapLoading(false);
      }
    },
    [isOnline, sessionToken]
  );

  useEffect(() => {
    void loadCapabilities(false);
  }, [loadCapabilities]);

  const capabilities = capData?.capabilities ?? BASE_MARK2_CAPABILITIES;
  const filteredCapabilities = useMemo(
    () => (capFilter === 'all' ? capabilities : capabilities.filter((c) => c.state === capFilter)),
    [capabilities, capFilter]
  );

  // --- CyberCore (Authorized Targets Only) ---
  const [cyberAuthConfirmed, setCyberAuthConfirmed] = useState(false);
  const [headerUrl, setHeaderUrl] = useState('');
  const [headerLoading, setHeaderLoading] = useState(false);
  const [headerResult, setHeaderResult] = useState<CyberCoreHeaderAudit | null>(null);
  const [cyberError, setCyberError] = useState<string | null>(null);

  const [pwdInput, setPwdInput] = useState('');
  const pwdAudit = useMemo(() => estimatePasswordEntropy(pwdInput), [pwdInput]);

  const [reviewMode, setReviewMode] = useState<'threat_model' | 'log_triage' | 'cve_review'>('threat_model');
  const [reviewTarget, setReviewTarget] = useState('');
  const [reviewContent, setReviewContent] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewReport, setReviewReport] = useState<CyberCoreAnalysisReport | null>(null);

  const runHeaderAudit = async () => {
    if (!cyberAuthConfirmed) {
      setCyberError('Confirm you own or have explicit permission to assess this target first.');
      return;
    }
    if (!headerUrl.trim()) {
      setCyberError('Enter a public https:// URL to inspect.');
      return;
    }
    setHeaderLoading(true);
    setCyberError(null);
    try {
      const res = await fetch('/api/mark2/cybercore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          mode: 'passive_headers',
          authorizedTargetConfirmed: true,
          url: headerUrl.trim(),
        }),
      });
      const json = (await res.json()) as { headerAudit?: CyberCoreHeaderAudit; error?: string };
      if (!res.ok || !json.headerAudit) throw new Error(json.error || 'Header audit failed.');
      setHeaderResult(json.headerAudit);
      onLogActivity('CyberCore Header Audit', `${json.headerAudit.url} — Grade ${json.headerAudit.grade}`, 'ok');
    } catch (err) {
      setCyberError(err instanceof Error ? err.message : 'Header audit failed.');
    } finally {
      setHeaderLoading(false);
    }
  };

  const runDefensiveReview = async () => {
    if (!cyberAuthConfirmed) {
      setCyberError('Confirm you own or have explicit permission to analyze this target first.');
      return;
    }
    if (!reviewTarget.trim() || !reviewContent.trim()) {
      setCyberError('Provide an authorized target summary and material to review.');
      return;
    }
    setReviewLoading(true);
    setCyberError(null);
    try {
      const res = await fetch('/api/mark2/cybercore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          mode: reviewMode,
          authorizedTargetConfirmed: true,
          targetSummary: reviewTarget.trim(),
          content: reviewContent.trim(),
        }),
      });
      const json = (await res.json()) as { report?: CyberCoreAnalysisReport; error?: string };
      if (!res.ok || !json.report) throw new Error(json.error || 'Defensive review failed.');
      setReviewReport(json.report);
      onLogActivity('CyberCore Defensive Review', `${reviewMode} on ${reviewTarget.trim()}`, 'ok');
    } catch (err) {
      setCyberError(err instanceof Error ? err.message : 'Defensive review failed.');
    } finally {
      setReviewLoading(false);
    }
  };

  // --- Digital Twin & Predictive Intelligence ---
  const [twinProposal, setTwinProposal] = useState('');
  const [twinContext, setTwinContext] = useState('');
  const [twinConstraints, setTwinConstraints] = useState('Free/low-cost first, security-first, zero needless rewrites.');
  const [twinLoading, setTwinLoading] = useState(false);
  const [twinError, setTwinError] = useState<string | null>(null);
  const [twinHistory, setTwinHistory] = useState<DigitalTwinSimulation[]>(() => loadSavedSimulations());

  const runSimulation = async () => {
    if (!twinProposal.trim()) {
      setTwinError('Describe the architecture or strategy change you want to simulate.');
      return;
    }
    setTwinLoading(true);
    setTwinError(null);
    try {
      const res = await fetch('/api/mark2/digital-twin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          proposal: twinProposal.trim(),
          context: twinContext.trim(),
          constraints: twinConstraints.trim(),
        }),
      });
      const json = (await res.json()) as { simulation?: Omit<DigitalTwinSimulation, 'id' | 'createdAt' | 'proposal'>; error?: string };
      if (!res.ok || !json.simulation) throw new Error(json.error || 'Simulation failed.');
      const nextItem: DigitalTwinSimulation = {
        id: `twin_${Date.now()}`,
        createdAt: Date.now(),
        proposal: twinProposal.trim(),
        ...json.simulation,
      };
      const updated = [nextItem, ...twinHistory].slice(0, 10);
      setTwinHistory(updated);
      saveSimulations(updated);
      setTwinProposal('');
      onLogActivity('Digital Twin Simulation', nextItem.proposal.slice(0, 90), 'ok');
    } catch (err) {
      setTwinError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setTwinLoading(false);
    }
  };

  // --- AI Lab ---
  const [labGoal, setLabGoal] = useState('');
  const [labHardware, setLabHardware] = useState('Android phone + browser (no dedicated GPU server)');
  const [labLoading, setLabLoading] = useState(false);
  const [labError, setLabError] = useState<string | null>(null);
  const [labReport, setLabReport] = useState<AiLabReport | null>(null);

  const runAiLab = async () => {
    if (!labGoal.trim()) {
      setLabError('Describe the task or workload you want to evaluate models for.');
      return;
    }
    setLabLoading(true);
    setLabError(null);
    try {
      const res = await fetch('/api/mark2/ai-lab', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ goal: labGoal.trim(), hardware: labHardware.trim() }),
      });
      const json = (await res.json()) as { report?: AiLabReport; error?: string };
      if (!res.ok || !json.report) throw new Error(json.error || 'AI Lab evaluation failed.');
      setLabReport(json.report);
      onLogActivity('AI Lab Evaluation', labGoal.trim().slice(0, 90), 'ok');
    } catch (err) {
      setLabError(err instanceof Error ? err.message : 'AI Lab evaluation failed.');
    } finally {
      setLabLoading(false);
    }
  };

  const specialistIds = useMemo(() => new Set(MARK2_SPECIALIST_AGENTS.map((a) => a.id)), []);
  const mark2Agents = useMemo(() => agents.filter((a) => specialistIds.has(a.id)), [agents, specialistIds]);

  const workingModelCount = models.filter((m) => m.available).length;
  const subTabs: Array<{ id: Mark2SubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'command', label: 'Command', icon: Cpu },
    { id: 'cybercore', label: 'CyberCore', icon: ShieldAlert },
    { id: 'twin', label: 'Digital Twin', icon: GitBranch },
    { id: 'ailab', label: 'AI Lab', icon: FlaskConical },
    { id: 'privacy', label: 'Ghost Privacy', icon: Lock },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 space-y-5">
      <div className="max-w-5xl mx-auto space-y-5 pb-12">
        {/* Header */}
        <div className="holo-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 hud-accent-text" />
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] hud-accent-text">
                {MARK2_IDENTITY.codename} {MARK2_IDENTITY.version} · Master Control
              </span>
            </div>
            <h1 className="holo-heading text-lg sm:text-xl font-bold text-white">
              Command Center
            </h1>
            <p className="text-xs text-slate-300">
              Authorized Operator: <span className="text-white font-semibold">{MARK2_IDENTITY.primaryUser}</span> ·{' '}
              {MARK2_IDENTITY.architecture}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadCapabilities(true)}
            disabled={capLoading || !isOnline}
            className="min-h-[40px] px-3.5 border border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white text-xs font-mono uppercase tracking-wider flex items-center gap-2 hover:brightness-110 disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${capLoading ? 'animate-spin' : ''}`} />
            Re-Probe Registry
          </button>
        </div>

        {/* Sub-tab bar */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[40px] px-3.5 text-xs font-mono uppercase tracking-wider flex items-center gap-2 border whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--hud-accent-soft)] border-[var(--hud-border-strong)] text-white'
                    : 'border-white/10 bg-black/30 text-slate-300 hover:text-white'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'hud-accent-text' : ''}`} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* ================= COMMAND CENTER ================= */}
        {subTab === 'command' && (
          <div className="space-y-5">
            {/* Live Telemetry Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="holo-panel p-3.5">
                <div className="text-[10px] font-mono uppercase tracking-widest text-slate-400">Live Models</div>
                <div className="text-xl font-bold text-white mt-1 tabular-nums">{workingModelCount}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {capData ? `${capData.runtime.workingProviders} provider(s) OK` : 'Local view'}
                </div>
              </div>
              <div className="holo-panel p-3.5">
                <div className="text-[10px] font-mono uppercase tracking-widest text-slate-400">Specialist Agents</div>
                <div className="text-xl font-bold text-white mt-1 tabular-nums">{agents.length}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{mark2Agents.length} Mark-2 ready</div>
              </div>
              <div className="holo-panel p-3.5">
                <div className="text-[10px] font-mono uppercase tracking-widest text-slate-400">Memory & KB</div>
                <div className="text-xl font-bold text-white mt-1 tabular-nums">
                  {memoriesCount + knowledgeDocsCount}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {memoriesCount} mem · {knowledgeDocsCount} KB
                </div>
              </div>
              <div className="holo-panel p-3.5">
                <div className="text-[10px] font-mono uppercase tracking-widest text-slate-400">Active Ops</div>
                <div className="text-xl font-bold text-white mt-1 tabular-nums">
                  {openRemindersCount + enabledSkillsCount}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {enabledSkillsCount} skills · {openRemindersCount} rem
                </div>
              </div>
            </div>

            {capError && (
              <div className="holo-panel p-3 text-xs text-rose-300 border border-rose-500/40">{capError}</div>
            )}

            {/* Creative Studio Engine Honesty Summary */}
            <div className="holo-panel p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="holo-heading text-xs uppercase tracking-widest text-white">
                  Creative Studio Engine Availability
                </h2>
                <button
                  type="button"
                  onClick={() => onOpenSettingsTab('video')}
                  className="text-[11px] font-mono hud-accent-text hover:underline"
                >
                  Configure BYO Slots
                </button>
              </div>
              <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-3 bg-black/35 border border-white/10 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">Image Generation</span>
                    <span className={`px-1.5 py-0.5 text-[10px] font-mono border uppercase ${STATE_BADGE.unavailable}`}>
                      unavailable
                    </span>
                  </div>
                  <p className="text-slate-400">Vision reading works free; image generation requires a paid key or BYO endpoint.</p>
                </div>
                <div className="p-3 bg-black/35 border border-white/10 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">Video Maker</span>
                    <span className={`px-1.5 py-0.5 text-[10px] font-mono border uppercase ${STATE_BADGE.available}`}>
                      available
                    </span>
                  </div>
                  <p className="text-slate-400">
                    Offline Canvas Maker is free. External API:{' '}
                    {videoProvider.configured ? videoProvider.name || 'Configured' : 'Not set'}.
                  </p>
                </div>
                <div className="p-3 bg-black/35 border border-white/10 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">Audio & Voice</span>
                    <span className={`px-1.5 py-0.5 text-[10px] font-mono border uppercase ${STATE_BADGE.available}`}>
                      available
                    </span>
                  </div>
                  <p className="text-slate-400">
                    Voice Studio clips + Web Speech ready. Custom TTS:{' '}
                    {ttsProvider.configured ? ttsProvider.name || 'Configured' : 'System fallback'}.
                  </p>
                </div>
              </div>
            </div>

            {/* Persistent Capability Registry */}
            <div className="holo-panel p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <h2 className="holo-heading text-xs uppercase tracking-widest text-white">
                  Persistent Capability Registry ({filteredCapabilities.length}/{capabilities.length})
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'implemented', 'available', 'experimental', 'unavailable'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setCapFilter(st)}
                      className={`px-2 py-1 text-[10px] font-mono uppercase border ${
                        capFilter === st
                          ? 'bg-[var(--hud-accent-soft)] border-[var(--hud-border-strong)] text-white'
                          : 'border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-2.5">
                {filteredCapabilities.map((cap) => (
                  <div key={cap.id} className="p-3 bg-black/35 border border-white/10 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                          {cap.domain}
                        </div>
                        <div className="text-sm font-semibold text-white">{cap.name}</div>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-mono uppercase border shrink-0 ${STATE_BADGE[cap.state]}`}
                      >
                        {cap.state}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{cap.summary}</p>
                    <div className="text-[11px] font-mono text-slate-400">Engine: {cap.engine}</div>
                    {cap.requirementNote && (
                      <div className="text-[11px] text-amber-200/90">Note: {cap.requirementNote}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Risk-Based Autonomy Matrix */}
            <div className="holo-panel p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="holo-heading text-xs uppercase tracking-widest text-white">
                  Master Autonomy Matrix (Risk-Based)
                </h2>
                <button
                  type="button"
                  onClick={onOpenOpsTab}
                  className="text-[11px] font-mono hud-accent-text hover:underline"
                >
                  Open Ops Hub
                </button>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {AUTONOMY_MATRIX.map((rule) => (
                  <div key={rule.tier} className="p-3 bg-black/35 border border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold hud-accent-text">{rule.tier}</span>
                      <span className="text-[10px] font-mono text-slate-400 uppercase">{rule.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-300">{rule.policy}</p>
                    <ul className="space-y-0.5 text-[11px] text-slate-400 list-disc list-inside">
                      {rule.examples.map((ex) => (
                        <li key={ex}>{ex}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>

            {/* Recent Execution Activity */}
            <div className="holo-panel p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 hud-accent-text" />
                <h2 className="holo-heading text-xs uppercase tracking-widest text-white">
                  Recent Execution History
                </h2>
              </div>
              {activityLog.length === 0 ? (
                <p className="text-xs text-slate-400">No logged actions yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {activityLog.slice(0, 12).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-start justify-between gap-2 p-2.5 bg-black/30 border border-white/5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{entry.title}</div>
                        <div className="text-slate-400 truncate">{entry.details}</div>
                      </div>
                      <span className="text-[10px] font-mono uppercase text-slate-400 shrink-0">
                        {entry.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= CYBERCORE (AUTHORIZED ONLY) ================= */}
        {subTab === 'cybercore' && (
          <div className="space-y-5">
            <div className="holo-panel p-4 border border-amber-500/35 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="holo-heading text-sm font-bold text-white">
                    CyberCore — Authorized Security Research Only
                  </h2>
                  <p className="text-xs text-slate-300">
                    Defensive auditing, passive HTTP header inspection, local password entropy scoring, CVE/OWASP
                    threat modeling, and log triage only. No intrusive scanning, credential probing, or exploit payloads.
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={cyberAuthConfirmed}
                  onChange={(e) => setCyberAuthConfirmed(e.target.checked)}
                  className="w-4 h-4 accent-[var(--hud-accent)]"
                />
                <span>
                  I confirm I own or have explicit written authorization to assess the target/material submitted below.
                </span>
              </label>
            </div>

            {cyberError && (
              <div className="holo-panel p-3 text-xs text-rose-300 border border-rose-500/40">{cyberError}</div>
            )}

            {/* Passive HTTP Security Header Checker */}
            <div className="holo-panel p-4 space-y-3">
              <h3 className="holo-heading text-xs uppercase tracking-widest text-white">
                Passive Security Header Check (SSRF-Safe)
              </h3>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={headerUrl}
                  onChange={(e) => setHeaderUrl(e.target.value)}
                  placeholder="https://your-authorized-domain.com"
                  className="flex-1 min-h-[42px] px-3 bg-black/45 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
                />
                <button
                  type="button"
                  onClick={() => void runHeaderAudit()}
                  disabled={headerLoading || !cyberAuthConfirmed || !isOnline}
                  className="min-h-[42px] px-4 bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] text-white text-xs font-mono uppercase tracking-wider disabled:opacity-50"
                >
                  {headerLoading ? 'Checking…' : 'Inspect Headers'}
                </button>
              </div>
              {headerResult && (
                <div className="space-y-2.5 pt-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-300 truncate">{headerResult.url}</span>
                    <span className="px-2 py-0.5 font-mono font-bold border border-[var(--hud-border-strong)] bg-[var(--hud-accent-soft)] text-white">
                      Grade {headerResult.grade} · {headerResult.score}/100
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {headerResult.checks.map((c) => (
                      <div key={c.header} className="p-2.5 bg-black/35 border border-white/10 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{c.header}</span>
                          <span
                            className={`text-[10px] font-mono uppercase ${
                              c.status === 'pass'
                                ? 'text-emerald-300'
                                : c.status === 'warn'
                                  ? 'text-amber-300'
                                  : 'text-rose-300'
                            }`}
                          >
                            {c.status}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">{c.value}</div>
                        <div className="text-[11px] text-slate-300">{c.guidance}</div>
                      </div>
                    ))}
                  </div>
                  {headerResult.serverInfoDisclosure && (
                    <div className="text-[11px] text-amber-200">
                      Header disclosure observed: <span className="font-mono">{headerResult.serverInfoDisclosure}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 100% Local Password Entropy Auditor */}
            <div className="holo-panel p-4 space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 hud-accent-text" />
                <h3 className="holo-heading text-xs uppercase tracking-widest text-white">
                  Local Password Strength Auditor (Zero Upload)
                </h3>
              </div>
              <input
                type="password"
                autoComplete="off"
                value={pwdInput}
                onChange={(e) => setPwdInput(e.target.value)}
                placeholder="Type a synthetic/test passphrase (computed 100% in your browser)"
                className="w-full min-h-[42px] px-3 bg-black/45 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />
              <div className="space-y-2">
                <div className="h-2 w-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      pwdAudit.score >= 80
                        ? 'bg-emerald-400'
                        : pwdAudit.score >= 60
                          ? 'bg-sky-400'
                          : pwdAudit.score >= 40
                            ? 'bg-amber-400'
                            : 'bg-rose-500'
                    }`}
                    style={{ width: `${pwdAudit.score}%` }}
                  />
                </div>
                <div className="flex flex-wrap gap-3 text-xs font-mono text-slate-300">
                  <span>Strength: <strong className="text-white">{pwdAudit.strength}</strong></span>
                  <span>Entropy: <strong className="text-white">{pwdAudit.entropyBits} bits</strong></span>
                  <span>Est. brute-force: <strong className="text-white">{pwdAudit.estimatedCrackTime}</strong></span>
                </div>
                <ul className="text-xs text-slate-300 space-y-0.5 list-disc list-inside">
                  {pwdAudit.findings.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                  {pwdAudit.recommendations.map((r) => (
                    <li key={r} className="text-slate-400">{r}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* AI Defensive Review (Threat Model / Log Triage / CVE) */}
            <div className="holo-panel p-4 space-y-3">
              <h3 className="holo-heading text-xs uppercase tracking-widest text-white">
                Defensive Threat Model · Log Triage · CVE Review
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['threat_model', 'STRIDE / OWASP Threat Model'],
                    ['log_triage', 'Log Triage'],
                    ['cve_review', 'CVE / Dependency Review'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setReviewMode(m)}
                    className={`px-3 py-1.5 text-xs font-mono border ${
                      reviewMode === m
                        ? 'bg-[var(--hud-accent-soft)] border-[var(--hud-border-strong)] text-white'
                        : 'border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={reviewTarget}
                onChange={(e) => setReviewTarget(e.target.value)}
                placeholder="Authorized system/component name (e.g., my REST API gateway)"
                className="w-full min-h-[40px] px-3 bg-black/45 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />
              <textarea
                rows={4}
                value={reviewContent}
                onChange={(e) => setReviewContent(e.target.value)}
                placeholder="Paste architecture notes, anonymized logs, or package/CVE advisory text (never paste real passwords or API keys)..."
                className="w-full p-3 bg-black/45 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />
              <button
                type="button"
                onClick={() => void runDefensiveReview()}
                disabled={reviewLoading || !cyberAuthConfirmed || !isOnline}
                className="min-h-[42px] px-4 bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] text-white text-xs font-mono uppercase tracking-wider disabled:opacity-50"
              >
                {reviewLoading ? 'Analyzing…' : 'Run Defensive Analysis'}
              </button>

              {reviewReport && (
                <div className="space-y-3 pt-2">
                  <div className="p-3 bg-black/35 border border-white/10 space-y-1">
                    <div className="text-[11px] font-mono hud-accent-text">{reviewReport.scopeStatement}</div>
                    <p className="text-xs text-slate-200">{reviewReport.summary}</p>
                  </div>
                  <div className="space-y-2">
                    {reviewReport.findings.map((f, idx) => (
                      <div key={idx} className="p-3 bg-black/35 border border-white/10 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{f.title}</span>
                          <span className={`px-1.5 py-0.5 text-[10px] font-mono border ${SEV_BADGE[f.severity] ?? SEV_BADGE.MEDIUM}`}>
                            {f.severity}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">{f.category}</div>
                        <p className="text-slate-300"><strong>Observation:</strong> {f.evidence}</p>
                        <p className="text-emerald-200/90"><strong>Remediation:</strong> {f.remediation}</p>
                      </div>
                    ))}
                  </div>
                  {reviewReport.defensiveChecklist.length > 0 && (
                    <div className="p-3 bg-black/30 border border-white/10 text-xs space-y-1">
                      <div className="font-mono uppercase text-[10px] text-slate-400">Defensive Checklist</div>
                      <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                        {reviewReport.defensiveChecklist.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="text-[11px] text-slate-400 italic">{reviewReport.limitations}</div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= DIGITAL TWIN ================= */}
        {subTab === 'twin' && (
          <div className="space-y-5">
            <div className="holo-panel p-4 space-y-3">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 hud-accent-text" />
                <h2 className="holo-heading text-sm font-bold text-white">
                  Digital Twin & Predictive Simulator
                </h2>
              </div>
              <p className="text-xs text-slate-300">
                Simulate architecture, strategy, or migration choices before executing them. Outputs strictly separate{' '}
                <strong className="text-emerald-300">Verified Baseline</strong> facts from{' '}
                <strong className="text-purple-300">Predicted Outcomes</strong>.
              </p>
              <textarea
                rows={3}
                value={twinProposal}
                onChange={(e) => setTwinProposal(e.target.value)}
                placeholder="Proposed change (e.g., move background scheduler to a dedicated low-cost worker container with Redis queue)..."
                className="w-full p-3 bg-black/45 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />
              <div className="grid sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={twinContext}
                  onChange={(e) => setTwinContext(e.target.value)}
                  placeholder="Current system context (optional)"
                  className="min-h-[40px] px-3 bg-black/45 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
                />
                <input
                  type="text"
                  value={twinConstraints}
                  onChange={(e) => setTwinConstraints(e.target.value)}
                  placeholder="Constraints (budget, latency, security)"
                  className="min-h-[40px] px-3 bg-black/45 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
                />
              </div>
              {twinError && <div className="text-xs text-rose-300">{twinError}</div>}
              <button
                type="button"
                onClick={() => void runSimulation()}
                disabled={twinLoading || !isOnline}
                className="min-h-[42px] px-4 bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] text-white text-xs font-mono uppercase tracking-wider disabled:opacity-50"
              >
                {twinLoading ? 'Simulating…' : 'Run Simulation'}
              </button>
            </div>

            {twinHistory.map((sim) => (
              <div key={sim.id} className="holo-panel p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {new Date(sim.createdAt).toLocaleString()}
                    </div>
                    <h3 className="text-sm font-bold text-white">{sim.proposal}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = twinHistory.filter((x) => x.id !== sim.id);
                      setTwinHistory(next);
                      saveSimulations(next);
                    }}
                    aria-label="Delete simulation"
                    className="p-1.5 text-slate-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-200">{sim.summary}</p>
                <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 bg-emerald-500/8 border border-emerald-500/25 space-y-1">
                    <div className="text-[10px] font-mono uppercase text-emerald-300">Verified Baseline (Input)</div>
                    <ul className="list-disc list-inside text-slate-200 space-y-0.5">
                      {sim.verifiedBaseline.map((v) => (
                        <li key={v}>{v}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="p-3 bg-purple-500/8 border border-purple-500/25 space-y-1">
                    <div className="text-[10px] font-mono uppercase text-purple-300">Predicted Outcomes (Unverified)</div>
                    <ul className="list-disc list-inside text-slate-200 space-y-0.5">
                      {sim.predictedOutcomes.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="grid sm:grid-cols-3 gap-2 text-[11px] font-mono">
                  <div className="p-2 bg-black/35 border border-white/10 text-slate-300">
                    Compute: <span className="text-white">{sim.resourceForecast.compute}</span>
                  </div>
                  <div className="p-2 bg-black/35 border border-white/10 text-slate-300">
                    Cost: <span className="text-white">{sim.resourceForecast.costImpact}</span>
                  </div>
                  <div className="p-2 bg-black/35 border border-white/10 text-slate-300">
                    Complexity: <span className="text-white">{sim.resourceForecast.complexity}</span>
                  </div>
                </div>
                {sim.risks.length > 0 && (
                  <div className="space-y-1.5 text-xs">
                    {sim.risks.map((r, i) => (
                      <div key={i} className="p-2.5 bg-black/35 border border-white/10 flex flex-col gap-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white font-semibold">{r.risk}</span>
                          <span className={`px-1.5 py-0.5 text-[10px] font-mono border ${SEV_BADGE[r.severity]}`}>
                            {r.severity}
                          </span>
                        </div>
                        <span className="text-slate-400">Mitigation: {r.mitigation}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="p-2.5 bg-[var(--hud-accent-soft)] border border-[var(--hud-border)] text-xs text-white">
                  <strong>Recommended Decision:</strong> {sim.recommendedDecision}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ================= AI LAB ================= */}
        {subTab === 'ailab' && (
          <div className="space-y-5">
            <div className="holo-panel p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 hud-accent-text" />
                  <h2 className="holo-heading text-sm font-bold text-white">
                    AI Lab — Model Comparison & Eval Planner
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenSettingsTab('models')}
                  className="text-[11px] font-mono hud-accent-text hover:underline"
                >
                  Settings &gt; Models
                </button>
              </div>
              <textarea
                rows={2}
                value={labGoal}
                onChange={(e) => setLabGoal(e.target.value)}
                placeholder="Workload goal (e.g., fast coding helper + RAG summaries with minimal quota burn)"
                className="w-full p-3 bg-black/45 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />
              <input
                type="text"
                value={labHardware}
                onChange={(e) => setLabHardware(e.target.value)}
                placeholder="Hardware / deployment environment"
                className="w-full min-h-[40px] px-3 bg-black/45 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />
              {labError && <div className="text-xs text-rose-300">{labError}</div>}
              <button
                type="button"
                onClick={() => void runAiLab()}
                disabled={labLoading || !isOnline}
                className="min-h-[42px] px-4 bg-[var(--hud-accent-soft)] border border-[var(--hud-border-strong)] text-white text-xs font-mono uppercase tracking-wider disabled:opacity-50"
              >
                {labLoading ? 'Evaluating…' : 'Compare Free / Open Models'}
              </button>

              {labReport && (
                <div className="space-y-3 pt-2">
                  <p className="text-xs text-slate-200">{labReport.summary}</p>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {labReport.recommendations.map((rec) => (
                      <div key={rec.modelName} className="p-3 bg-black/35 border border-white/10 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white">{rec.modelName}</span>
                          <span className="font-mono text-[11px] hud-accent-text">{rec.fitScore}/100</span>
                        </div>
                        <p className="text-slate-300"><strong>Best for:</strong> {rec.bestFor}</p>
                        <p className="text-slate-400"><strong>Trade-offs:</strong> {rec.tradeOffs}</p>
                        <p className="text-[11px] font-mono text-slate-400">{rec.hardwareNote}</p>
                      </div>
                    ))}
                  </div>
                  <div className="p-3 bg-black/30 border border-white/10 text-xs space-y-1">
                    <div className="font-mono uppercase text-[10px] text-slate-400">Recommended Evaluation Plan</div>
                    <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                      {labReport.evalPlan.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ul>
                    <div className="pt-1 text-slate-200">
                      <strong>Specialist pairing:</strong> {labReport.specialistAgentHint}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 8 Pre-Installed Mark-2 Specialist Agents */}
            <div className="holo-panel p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 hud-accent-text" />
                <h3 className="holo-heading text-xs uppercase tracking-widest text-white">
                  Mark-2 Multi-Agent Specialist Roster (8)
                </h3>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {MARK2_SPECIALIST_AGENTS.map((ag) => (
                  <button
                    key={ag.id}
                    type="button"
                    onClick={() => onChatWithAgent(ag)}
                    className="text-left p-3 bg-black/35 border border-white/10 hover:border-[var(--hud-border-strong)] transition-colors space-y-1"
                  >
                    <div className="text-xs font-bold text-white">{ag.name}</div>
                    <div className="text-[11px] text-slate-400 line-clamp-2">{ag.tagline}</div>
                    <div className="text-[10px] font-mono hud-accent-text pt-1">
                      {ag.allowedTools.length} scoped tools · Launch →
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ================= GHOST PRIVACY ENGINE ================= */}
        {subTab === 'privacy' && (
          <div className="space-y-4">
            <div className="holo-panel p-4 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-300" />
                <h2 className="holo-heading text-sm font-bold text-white">
                  Ghost Privacy Engine
                </h2>
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                {[
                  ['In-Memory Bearer Session', 'Session token is never written to localStorage or cookies.'],
                  ['AES-256-GCM Server Vault', 'Custom provider & webhook secrets stay encrypted server-side.'],
                  ['Memory Secret Guard', 'Blocks API keys, passwords, cards & IDs from being saved in memory.'],
                  ['SSRF & Redirect Shield', 'Private IPs, localhost, and cloud metadata addresses are blocked.'],
                ].map(([title, desc]) => (
                  <div key={title} className="p-3 bg-black/35 border border-white/10 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-white">{title}</div>
                      <div className="text-slate-400">{desc}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenSettingsTab('activity')}
                  className="min-h-[40px] px-3.5 border border-white/15 bg-black/35 text-xs font-mono text-white hover:border-[var(--hud-border-strong)] flex items-center gap-2"
                >
                  <Shield className="w-3.5 h-3.5 hud-accent-text" />
                  Activity Log & Backups
                </button>
                <button
                  type="button"
                  onClick={onLockApp}
                  className="min-h-[40px] px-3.5 border border-white/15 bg-black/35 text-xs font-mono text-white hover:border-[var(--hud-border-strong)] flex items-center gap-2"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Lock Session
                </button>
                <button
                  type="button"
                  onClick={onRevokeAllSessions}
                  className="min-h-[40px] px-3.5 border border-rose-500/40 bg-rose-500/15 text-xs font-mono text-rose-200 hover:bg-rose-500/25 flex items-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Revoke All Sessions
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
