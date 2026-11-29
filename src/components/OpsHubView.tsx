import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CalendarClock,
  Check,
  Clock,
  Code2,
  Cpu,
  History,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  Webhook,
  X,
  Zap,
} from 'lucide-react';
import {
  POLICY_CATALOG,
  type AndroidAssistantOptIn,
  type LimitProofConfig,
  type PolicyActionId,
  type PolicyDecision,
  type PolicyMap,
  type ReplyEvaluation,
  type SystemSnapshot,
  type WebhookTarget,
} from '../../shared/policy';
import type { ScheduledTask, TaskScheduleType } from '../../shared/tasks';
import { runInBrowserSandbox, type SandboxRunResult } from '../lib/codeSandbox';
import { isAndroidNativeBridgeAvailable } from '../lib/phoneBridge';

export type OpsSubTab = 'tasks' | 'sandbox' | 'policy' | 'android' | 'health';

interface HealthPayload {
  telemetry: {
    uptimeSec: number;
    memoryRssMb: number;
    memoryHeapMb: number;
    avgLatencyMs: number;
    counters: Record<string, number>;
  };
  cache: {
    entries: number;
    maxEntries: number;
    ttlMinutes: number;
    totalHits: number;
  };
  circuits: Array<{
    providerId: string;
    state: 'closed' | 'open' | 'half_open';
    consecutiveFailures: number;
    lastError?: string;
  }>;
  tick: {
    configured: boolean;
    lastTickAt: number;
  };
  events: Array<{
    id: string;
    kind: string;
    summary: string;
    timestamp: number;
  }>;
}

interface OpsHubViewProps {
  initialSubTab?: OpsSubTab;
  sessionToken: string;
  policyMap: PolicyMap;
  limitProof: LimitProofConfig;
  androidOptIn: AndroidAssistantOptIn;
  snapshots: SystemSnapshot[];
  evaluations: ReplyEvaluation[];
  openRemindersCount: number;
  notesCount: number;
  onUpdatePolicy: (next: PolicyMap) => void;
  onUpdateLimitProof: (next: LimitProofConfig) => void;
  onUpdateAndroidOptIn: (next: AndroidAssistantOptIn) => void;
  onCreateSnapshot: (label: string) => void;
  onRestoreSnapshot: (snapshot: SystemSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onLogActivity: (title: string, details: string, status: 'ok' | 'pending' | 'approved' | 'rejected' | 'error') => void;
}

const SANDBOX_PRESETS: Array<{ label: string; code: string }> = [
  {
    label: 'Compound Interest',
    code: `const principal = 1000;\nconst rate = 0.08;\nconst years = 5;\nfor (let y = 1; y <= years; y++) {\n  const total = principal * Math.pow(1 + rate, y);\n  console.log('Year ' + y + ': $' + total.toFixed(2));\n}\nreturn 'Done';`,
  },
  {
    label: 'Word Counter',
    code: `const text = "SENTINEL runs safely inside an isolated Web Worker sandbox!";\nconst words = text.trim().split(/\\s+/);\nconsole.log('Words:', words.length);\nconsole.log('Characters:', text.length);\nreturn words.length;`,
  },
  {
    label: 'Security Test (Blocked Network)',
    code: `// Network APIs are completely disabled inside the sandbox:\nfetch('https://example.com');`,
  },
];

const ANDROID_MODULES: Array<{
  key: keyof AndroidAssistantOptIn;
  label: string;
  desc: string;
}> = [
  {
    key: 'notifications',
    label: 'Notification Listener',
    desc: 'Read incoming alerts locally for daily briefings (requires Android Notification Access).',
  },
  {
    key: 'contacts',
    label: 'Contacts Lookup',
    desc: 'Resolve phone numbers for approved WhatsApp/call drafts (never uploaded automatically).',
  },
  {
    key: 'calendar',
    label: 'Calendar Reader',
    desc: 'Include upcoming events in your morning in-app briefing.',
  },
  {
    key: 'location',
    label: 'On-Demand Location',
    desc: 'Only read GPS when you explicitly ask for nearby info (no background tracking).',
  },
  {
    key: 'appLauncher',
    label: 'App Launcher Bridge',
    desc: 'Open Android apps after you tap Approve on a Phone Action card.',
  },
  {
    key: 'wakeWord',
    label: 'Hands-Free Wake Word',
    desc: 'Optional on-device wake word via companion APK (browser requires manual mic tap).',
  },
];

export const OpsHubView: React.FC<OpsHubViewProps> = ({
  initialSubTab = 'tasks',
  sessionToken,
  policyMap,
  limitProof,
  androidOptIn,
  snapshots,
  evaluations,
  openRemindersCount,
  notesCount,
  onUpdatePolicy,
  onUpdateLimitProof,
  onUpdateAndroidOptIn,
  onCreateSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onLogActivity,
}) => {
  const [subTab, setSubTab] = useState<OpsSubTab>(initialSubTab);

  // Wave A Tasks State
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [tickStatus, setTickStatus] = useState<{ configured: boolean; lastTickAt: number }>({
    configured: false,
    lastTickAt: 0,
  });
  const [taskTitle, setTaskTitle] = useState('');
  const [taskInstruction, setTaskInstruction] = useState('');
  const [taskType, setTaskType] = useState<TaskScheduleType>('once');
  const [taskDelayMin, setTaskDelayMin] = useState(15);
  const [taskIntervalMin, setTaskIntervalMin] = useState(60);
  const [taskTrigger, setTaskTrigger] = useState('');
  const [taskRequiresApproval, setTaskRequiresApproval] = useState(false);
  const [taskBusy, setTaskBusy] = useState(false);
  const [opsBanner, setOpsBanner] = useState<string | null>(null);

  // Wave C Code Sandbox State
  const [sandboxCode, setSandboxCode] = useState(SANDBOX_PRESETS[0].code);
  const [sandboxRunning, setSandboxRunning] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<SandboxRunResult | null>(null);

  // Wave D Webhooks & Snapshots State
  const [webhooks, setWebhooks] = useState<WebhookTarget[]>([]);
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whSecret, setWhSecret] = useState('');
  const [pendingWebhookId, setPendingWebhookId] = useState<string | null>(null);
  const [whEventName, setWhEventName] = useState('sentinel.test_ping');
  const [snapshotLabel, setSnapshotLabel] = useState('');

  // Wave D Health State
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  const androidBridgeReady = isAndroidNativeBridgeAvailable();

  const fetchTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/tasks', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        tasks?: ScheduledTask[];
        tick?: { configured: boolean; lastTickAt: number };
      };
      if (Array.isArray(data.tasks)) setTasks(data.tasks);
      if (data.tick) setTickStatus(data.tick);
    } catch {
      // Offline
    }
  }, [sessionToken]);

  const fetchWebhooks = useCallback(async () => {
    try {
      const res = await fetch('/api/webhooks', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { webhooks?: WebhookTarget[] };
      if (Array.isArray(data.webhooks)) setWebhooks(data.webhooks);
    } catch {
      // Offline
    }
  }, [sessionToken]);

  const fetchHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const res = await fetch('/api/system/health', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as HealthPayload;
      setHealth(data);
    } catch {
      // Offline
    } finally {
      setHealthLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (subTab === 'tasks') void fetchTasks();
    if (subTab === 'android') void fetchWebhooks();
    if (subTab === 'health') void fetchHealth();
  }, [subTab, fetchTasks, fetchWebhooks, fetchHealth]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim() || !taskInstruction.trim()) return;
    setTaskBusy(true);
    setOpsBanner(null);
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          title: taskTitle.trim(),
          instruction: taskInstruction.trim(),
          scheduleType: taskType,
          delayMinutes: taskDelayMin,
          intervalMinutes: taskIntervalMin,
          triggerPattern: taskTrigger.trim(),
          requiresApproval: taskRequiresApproval,
        }),
      });
      const data = (await res.json()) as { tasks?: ScheduledTask[]; error?: string };
      if (!res.ok) {
        setOpsBanner(data.error || 'Could not create task.');
      } else {
        if (Array.isArray(data.tasks)) setTasks(data.tasks);
        setTaskTitle('');
        setTaskInstruction('');
        setTaskTrigger('');
        setOpsBanner('Task added to persistent scheduler queue.');
        onLogActivity('Task queued', taskTitle.trim(), 'ok');
      }
    } finally {
      setTaskBusy(false);
    }
  };

  const handleTaskAction = async (
    id: string,
    action: 'run' | 'approve' | 'reject' | 'toggle' | 'delete'
  ) => {
    const url = action === 'delete' ? `/api/tasks/${id}` : `/api/tasks/${id}/${action}`;
    const res = await fetch(url, {
      method: action === 'delete' ? 'DELETE' : 'POST',
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { tasks?: ScheduledTask[] };
      if (Array.isArray(data.tasks)) setTasks(data.tasks);
      onLogActivity(
        `Task ${action}`,
        `Task ID ${id}`,
        action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'ok'
      );
    }
  };

  const handleManualTick = async () => {
    setTaskBusy(true);
    try {
      const res = await fetch('/api/tick', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = (await res.json()) as {
        processedCount?: number;
        awaitingApprovalCount?: number;
        tasks?: ScheduledTask[];
      };
      if (Array.isArray(data.tasks)) setTasks(data.tasks);
      setOpsBanner(
        `Scheduler tick ran: ${data.processedCount ?? 0} due task(s) processed (${data.awaitingApprovalCount ?? 0} waiting for your approval).`
      );
      void fetchTasks();
    } finally {
      setTaskBusy(false);
    }
  };

  const handleRunSandbox = async () => {
    if (policyMap.code_sandbox === 'deny') {
      setSandboxResult({
        ok: false,
        logs: [],
        error: 'Code Sandbox is currently set to DENY in Policy Engine.',
        durationMs: 0,
      });
      return;
    }
    setSandboxRunning(true);
    try {
      const result = await runInBrowserSandbox(sandboxCode, 2500);
      setSandboxResult(result);
      onLogActivity(
        'Code Sandbox run',
        result.ok ? `Finished in ${result.durationMs}ms` : result.error || 'Error',
        result.ok ? 'ok' : 'error'
      );
    } finally {
      setSandboxRunning(false);
    }
  };

  const handleSetPolicy = (id: PolicyActionId, decision: PolicyDecision) => {
    const meta = POLICY_CATALOG.find((p) => p.id === id);
    if (meta?.externalEffect && decision === 'allow') return;
    onUpdatePolicy({ ...policyMap, [id]: decision });
  };

  const handleAddWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setOpsBanner(null);
    const res = await fetch('/api/webhooks', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ name: whName, url: whUrl, secret: whSecret }),
    });
    const data = (await res.json()) as { webhooks?: WebhookTarget[]; error?: string };
    if (!res.ok) {
      setOpsBanner(data.error || 'Could not add webhook.');
    } else {
      if (Array.isArray(data.webhooks)) setWebhooks(data.webhooks);
      setWhName('');
      setWhUrl('');
      setWhSecret('');
      setOpsBanner('Signed webhook saved (secret encrypted on server).');
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    const res = await fetch(`/api/webhooks/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { webhooks?: WebhookTarget[] };
      if (Array.isArray(data.webhooks)) setWebhooks(data.webhooks);
    }
  };

  const handleApprovedWebhookSend = async (id: string) => {
    setPendingWebhookId(null);
    const res = await fetch(`/api/webhooks/${id}/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({
        approved: true,
        event: whEventName.trim() || 'sentinel.manual_ping',
        data: { sentFrom: 'SENTINEL Ops Hub', at: new Date().toISOString() },
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      statusCode?: number;
      signaturePreview?: string;
      error?: string;
    };
    setOpsBanner(
      data.ok
        ? `Webhook delivered (HTTP ${data.statusCode}, HMAC ${data.signaturePreview}).`
        : `Webhook error: ${data.error || 'Request failed'}`
    );
    onLogActivity(
      'Signed Webhook Send',
      data.ok ? `HTTP ${data.statusCode} (${data.signaturePreview})` : data.error || 'Failed',
      data.ok ? 'approved' : 'error'
    );
    void fetchWebhooks();
  };

  const handleClearCache = async () => {
    await fetch('/api/system/cache/clear', {
      method: 'POST',
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    setOpsBanner('Server LRU response cache cleared.');
    void fetchHealth();
  };

  const handleResetCircuits = async () => {
    await fetch('/api/system/circuits/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({}),
    });
    setOpsBanner('All provider circuit breakers reset.');
    void fetchHealth();
  };

  const upCount = evaluations.filter((e) => e.thumb === 'up').length;
  const downCount = evaluations.filter((e) => e.thumb === 'down').length;
  const dueTasksCount = tasks.filter(
    (t) => t.status === 'pending' && t.nextRunAt <= Date.now()
  ).length;

  const tabs: Array<{ id: OpsSubTab; label: string; icon: React.ReactNode }> = [
    { id: 'tasks', label: 'Tasks', icon: <CalendarClock className="w-4 h-4" /> },
    { id: 'sandbox', label: 'Sandbox', icon: <Code2 className="w-4 h-4" /> },
    { id: 'policy', label: 'Policy & Quota', icon: <Shield className="w-4 h-4" /> },
    { id: 'android', label: 'Android & Hooks', icon: <Smartphone className="w-4 h-4" /> },
    { id: 'health', label: 'Monitor', icon: <Activity className="w-4 h-4" /> },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 pb-10">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 hud-accent-text" />
            <h1 className="text-xl font-bold text-white">Operations & Autonomy Hub</h1>
          </div>
          <p className="text-sm text-slate-400">
            Task Scheduler &amp; /api/tick, Isolated Browser Code Sandbox, Policy Engine, Limit-Proof
            Quota Guard, Android Companion Opt-In, Signed Webhooks, Snapshots, and Live Health.
          </p>
        </div>

        {/* Sub-tab switcher */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {tabs.map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id);
                  setOpsBanner(null);
                }}
                className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  active
                    ? 'hud-accent-btn border-transparent'
                    : 'hud-glass border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {opsBanner && (
          <div className="hud-glass border-[var(--hud-border-strong)] rounded-2xl px-4 py-2.5 text-xs text-slate-100 flex items-center justify-between gap-2">
            <span>{opsBanner}</span>
            <button
              type="button"
              onClick={() => setOpsBanner(null)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ================= TAB 1: TASKS & SCHEDULER (WAVE A) ================= */}
        {subTab === 'tasks' && (
          <div className="space-y-4">
            {/* Proactive In-App Daily Briefing Card */}
            <div className="hud-glass rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 hud-accent-text" />
                  <h2 className="text-sm font-semibold text-white">
                    In-App Daily Briefing (Proactive, Safe)
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-slate-400">In-app only</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-black/40 border border-white/8 p-2.5">
                  <div className="text-lg font-bold font-mono text-white">{openRemindersCount}</div>
                  <div className="text-[11px] text-slate-400">Open reminders</div>
                </div>
                <div className="rounded-xl bg-black/40 border border-white/8 p-2.5">
                  <div className="text-lg font-bold font-mono text-white">{dueTasksCount}</div>
                  <div className="text-[11px] text-slate-400">Due tasks</div>
                </div>
                <div className="rounded-xl bg-black/40 border border-white/8 p-2.5">
                  <div className="text-lg font-bold font-mono text-white">{notesCount}</div>
                  <div className="text-[11px] text-slate-400">Saved notes</div>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Tasks marked with outside effects pause at an explicit Approve/Reject gate when a
                scheduled tick runs — SENTINEL never executes external actions silently.
              </p>
            </div>

            {/* External Wakeup /api/tick Card */}
            <div className="hud-glass rounded-2xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Clock className="w-4 h-4 hud-accent-text" />
                    <span>Free External Cron Wakeup (/api/tick)</span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Point a free cron host (like cron-job.org) to{' '}
                    <code className="text-sky-200 font-mono">POST /api/tick</code> with header{' '}
                    <code className="text-sky-200 font-mono">X-Tick-Secret</code>. Status:{' '}
                    <span className="text-slate-200 font-medium">
                      {tickStatus.configured ? 'TICK_SECRET configured' : 'Owner-session only (set TICK_SECRET for external cron)'}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={taskBusy}
                  onClick={() => void handleManualTick()}
                  className="min-h-[40px] px-3.5 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${taskBusy ? 'animate-spin' : ''}`} />
                  <span>Run Tick Now</span>
                </button>
              </div>
            </div>

            {/* New Scheduled Task Form */}
            <form onSubmit={(e) => void handleCreateTask(e)} className="hud-glass rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Plus className="w-4 h-4 hud-accent-text" />
                <span>Queue a Task / Recurring Job / Keyword Trigger</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Task title (e.g., Morning focus checklist)"
                  className="min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
                />
                <select
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value as TaskScheduleType)}
                  aria-label="Schedule type"
                  className="min-h-[44px] rounded-xl bg-black/55 border border-white/12 px-3 text-sm text-slate-200 focus:outline-none"
                >
                  <option value="once">One-shot scheduled task</option>
                  <option value="recurring">Recurring interval task</option>
                  <option value="trigger">Chat keyword trigger</option>
                </select>
              </div>

              <textarea
                rows={2}
                value={taskInstruction}
                onChange={(e) => setTaskInstruction(e.target.value)}
                placeholder="What should this task prepare or check?"
                className="w-full rounded-xl bg-black/50 border border-white/12 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                {taskType === 'once' && (
                  <label className="text-xs text-slate-300 flex items-center justify-between gap-2 bg-black/35 rounded-xl px-3 py-2 border border-white/8">
                    <span>Run after (minutes):</span>
                    <input
                      type="number"
                      min={0}
                      max={43200}
                      value={taskDelayMin}
                      onChange={(e) => setTaskDelayMin(Number(e.target.value) || 0)}
                      className="w-20 rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-right font-mono text-white"
                    />
                  </label>
                )}
                {taskType === 'recurring' && (
                  <label className="text-xs text-slate-300 flex items-center justify-between gap-2 bg-black/35 rounded-xl px-3 py-2 border border-white/8">
                    <span>Repeat every (min):</span>
                    <input
                      type="number"
                      min={5}
                      max={43200}
                      value={taskIntervalMin}
                      onChange={(e) => setTaskIntervalMin(Math.max(5, Number(e.target.value) || 60))}
                      className="w-20 rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-right font-mono text-white"
                    />
                  </label>
                )}
                {taskType === 'trigger' && (
                  <input
                    type="text"
                    value={taskTrigger}
                    onChange={(e) => setTaskTrigger(e.target.value)}
                    placeholder="Trigger phrase in chat (e.g., weekly review)"
                    className="min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-sm text-white placeholder:text-slate-500"
                  />
                )}

                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none px-2">
                  <input
                    type="checkbox"
                    checked={taskRequiresApproval}
                    onChange={(e) => setTaskRequiresApproval(e.target.checked)}
                    className="w-4 h-4 accent-sky-400"
                  />
                  <span>Outside effect (pause for Approve/Reject gate)</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={taskBusy || !taskTitle.trim() || !taskInstruction.trim()}
                className="min-h-[44px] px-4 rounded-xl hud-accent-btn text-xs font-semibold disabled:opacity-40"
              >
                Add to Task Queue
              </button>
            </form>

            {/* Queued Tasks List with Checkpoints */}
            <div className="space-y-2.5">
              {tasks.length === 0 ? (
                <div className="hud-glass rounded-2xl p-6 text-center text-sm text-slate-400">
                  No tasks queued yet. Create one above or trigger a scheduled check.
                </div>
              ) : (
                tasks.map((task) => (
                  <div key={task.id} className="hud-glass rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-white">{task.title}</span>
                          <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded-lg bg-white/8 text-sky-200">
                            {task.scheduleType}
                          </span>
                          <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded-lg border border-white/12 text-slate-300">
                            {task.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">{task.instruction}</p>
                        {task.triggerPattern && (
                          <p className="text-[11px] text-slate-400">
                            Trigger keyword: <span className="font-mono text-sky-300">{task.triggerPattern}</span>
                          </p>
                        )}
                        {task.lastResult && (
                          <p className="text-xs text-sky-200/90 bg-sky-500/10 border border-sky-400/20 rounded-xl px-2.5 py-1.5 mt-1">
                            {task.lastResult}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleTaskAction(task.id, 'delete')}
                        aria-label="Delete task"
                        className="min-h-[36px] min-w-[36px] rounded-xl border border-white/10 bg-white/5 hover:bg-red-500/20 text-slate-400 hover:text-red-200 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Checkpoint Trail */}
                    {task.checkpoints.length > 0 && (
                      <div className="text-[11px] text-slate-400 space-y-1 border-t border-white/8 pt-2">
                        <div className="font-semibold text-slate-300">
                          Checkpoints ({task.checkpoints.length}):
                        </div>
                        {task.checkpoints.slice(-3).map((cp) => (
                          <div key={`${task.id}_${cp.step}`} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              #{cp.step} {cp.label}
                            </span>
                            <span className="font-mono text-slate-500 shrink-0">
                              {new Date(cp.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {task.status === 'awaiting_approval' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(task.id, 'reject')}
                            className="min-h-[38px] px-3 rounded-xl border border-white/15 bg-white/5 text-xs text-slate-200 flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(task.id, 'approve')}
                            className="min-h-[38px] px-3.5 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve &amp; Run</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(task.id, 'run')}
                            className="min-h-[36px] px-3 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1.5"
                          >
                            <Play className="w-3.5 h-3.5 hud-accent-text" />
                            <span>Run now</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTaskAction(task.id, 'toggle')}
                            className="min-h-[36px] px-3 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs text-slate-300"
                          >
                            {task.status === 'paused' ? 'Resume' : 'Pause'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 2: ISOLATED BROWSER CODE SANDBOX (WAVE C) ================= */}
        {subTab === 'sandbox' && (
          <div className="space-y-4">
            <div className="hud-glass rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Terminal className="w-4 h-4 hud-accent-text" />
                    <span>Isolated JavaScript Code Sandbox (Web Worker)</span>
                  </h2>
                  <p className="text-xs text-slate-400">
                    Runs 100% locally in your browser inside a sealed Web Worker — zero DOM, cookie,
                    token, or network access, with a strict 2.5s infinite-loop kill switch.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SANDBOX_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setSandboxCode(p.code)}
                    className="min-h-[34px] px-2.5 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs text-slate-300"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <textarea
                rows={8}
                value={sandboxCode}
                onChange={(e) => setSandboxCode(e.target.value)}
                spellCheck={false}
                className="w-full rounded-xl bg-black/65 border border-white/12 p-3 font-mono text-xs text-sky-100 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  Policy status:{' '}
                  <span className="font-mono uppercase text-slate-200">{policyMap.code_sandbox}</span>
                </span>
                <button
                  type="button"
                  disabled={sandboxRunning}
                  onClick={() => void handleRunSandbox()}
                  className="min-h-[42px] px-4 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{sandboxRunning ? 'Running...' : 'Run in Sandbox'}</span>
                </button>
              </div>

              {sandboxResult && (
                <div
                  className={`rounded-xl p-3 border font-mono text-xs space-y-1.5 ${
                    sandboxResult.ok
                      ? 'bg-black/60 border-sky-400/30 text-sky-100'
                      : 'bg-red-950/60 border-red-500/35 text-red-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] opacity-80">
                    <span>{sandboxResult.ok ? 'Sandbox OK' : 'Sandbox Stopped'}</span>
                    <span>{sandboxResult.durationMs}ms</span>
                  </div>
                  {sandboxResult.logs.map((line, i) => (
                    <div key={i} className="whitespace-pre-wrap break-all">
                      &gt; {line}
                    </div>
                  ))}
                  {sandboxResult.returnValue !== undefined && (
                    <div className="text-sky-300 pt-1 border-t border-white/10">
                      return: {sandboxResult.returnValue}
                    </div>
                  )}
                  {sandboxResult.error && (
                    <div className="text-red-200">Error: {sandboxResult.error}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 3: POLICY ENGINE & LIMIT-PROOF MODE (WAVE C) ================= */}
        {subTab === 'policy' && (
          <div className="space-y-4">
            {/* Limit-Proof Mode */}
            <div className="hud-glass rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Zap className="w-4 h-4 hud-accent-text" />
                    <span>Limit-Proof Free-Tier Mode</span>
                  </h2>
                  <p className="text-xs text-slate-400">
                    Protects your free API quota using response caching, light-model routing, context
                    trimming, and an offline-capable Local Brain Fallback.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateLimitProof({ ...limitProof, enabled: !limitProof.enabled })}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold border ${
                    limitProof.enabled
                      ? 'hud-accent-btn border-transparent'
                      : 'bg-white/5 border-white/15 text-slate-300'
                  }`}
                >
                  {limitProof.enabled ? 'Active' : 'Paused'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      key: 'responseCacheEnabled',
                      label: 'LRU Response Cache',
                      desc: '0-quota instant answers for repeated safe prompts.',
                    },
                    {
                      key: 'lightModelForSimpleQueries',
                      label: 'Light-Model Routing',
                      desc: 'Routes short casual chats to Gemini Flash Lite first.',
                    },
                    {
                      key: 'autoContextTrim',
                      label: 'Auto Context Trimming',
                      desc: 'Keeps chat context lean (last 10 turns) to save tokens.',
                    },
                    {
                      key: 'localBrainFallback',
                      label: 'Local Brain Fallback',
                      desc: 'Answers math, time, notes, reminders & KB even on 429s.',
                    },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.key}
                    className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-white">{opt.label}</div>
                      <div className="text-[11px] text-slate-400">{opt.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={limitProof[opt.key]}
                      disabled={!limitProof.enabled}
                      onChange={(e) =>
                        onUpdateLimitProof({ ...limitProof, [opt.key]: e.target.checked })
                      }
                      className="mt-0.5 w-4 h-4 accent-sky-400 shrink-0"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Policy Engine Matrix */}
            <div className="hud-glass rounded-2xl p-4 space-y-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 hud-accent-text" />
                  <span>Tool &amp; Capability Policy Engine (Allow / Ask / Deny)</span>
                </h2>
                <p className="text-xs text-slate-400">
                  Control every capability independently. External-effect tools (Android phone actions
                  &amp; outbound webhooks) are hard-locked so they can NEVER be set to silent Allow.
                </p>
              </div>

              <div className="space-y-2">
                {POLICY_CATALOG.map((item) => {
                  const current = policyMap[item.id];
                  const options: PolicyDecision[] = item.externalEffect
                    ? ['ask', 'deny']
                    : ['allow', 'ask', 'deny'];
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-black/40 border border-white/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-white">{item.label}</span>
                          {item.externalEffect && (
                            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-400/30 text-rose-200">
                              Approval Locked
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400">{item.description}</p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {options.map((dec) => (
                          <button
                            key={dec}
                            type="button"
                            onClick={() => handleSetPolicy(item.id, dec)}
                            className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold uppercase border transition-colors ${
                              current === dec
                                ? dec === 'deny'
                                  ? 'bg-red-500/25 border-red-400/50 text-red-100'
                                  : 'hud-accent-btn border-transparent'
                                : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                            }`}
                          >
                            {dec}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 4: ANDROID OPT-IN, SIGNED WEBHOOKS & SNAPSHOTS (WAVE D) ================= */}
        {subTab === 'android' && (
          <div className="space-y-4">
            {/* Android Assistant Opt-In Modules */}
            <div className="hud-glass rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 hud-accent-text" />
                    <span>Android Companion Opt-In Modules</span>
                  </h2>
                  <p className="text-xs text-slate-400">
                    All switches default to OFF. Browser PWA mode shows honest status and waits for
                    the Android companion bridge (<code className="font-mono text-sky-200">window.SentinelAndroid</code>).
                  </p>
                </div>
                <span
                  className={`text-[11px] font-mono px-2.5 py-1 rounded-lg border ${
                    androidBridgeReady
                      ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                      : 'border-white/12 bg-white/5 text-slate-300'
                  }`}
                >
                  {androidBridgeReady ? 'Android Bridge Detected' : 'Browser PWA Mode (Needs APK)'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ANDROID_MODULES.map((mod) => (
                  <label
                    key={mod.key}
                    className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-white">{mod.label}</div>
                      <div className="text-[11px] text-slate-400">{mod.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={androidOptIn[mod.key]}
                      onChange={(e) =>
                        onUpdateAndroidOptIn({ ...androidOptIn, [mod.key]: e.target.checked })
                      }
                      className="mt-0.5 w-4 h-4 accent-sky-400 shrink-0"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Signed Outbound Webhooks */}
            <div className="hud-glass rounded-2xl p-4 space-y-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <Webhook className="w-4 h-4 hud-accent-text" />
                  <span>Signed Outbound Webhooks (HMAC-SHA256 + SSRF Guard)</span>
                </h2>
                <p className="text-xs text-slate-400">
                  Connect public webhook endpoints (e.g., automation tools). Secrets are AES-256-GCM
                  encrypted on the server, private IPs are blocked, and every send requires Approve.
                </p>
              </div>

              <form onSubmit={(e) => void handleAddWebhook(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="Label (e.g., Home Hook)"
                  className="min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  type="url"
                  value={whUrl}
                  onChange={(e) => setWhUrl(e.target.value)}
                  placeholder="https://public-endpoint.example/hook"
                  className="min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-white placeholder:text-slate-500"
                />
                <input
                  type="password"
                  value={whSecret}
                  onChange={(e) => setWhSecret(e.target.value)}
                  placeholder="Optional HMAC signing secret"
                  className="min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-white placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  disabled={!whName.trim() || !whUrl.trim()}
                  className="sm:col-span-3 min-h-[40px] rounded-xl hud-accent-btn text-xs font-semibold disabled:opacity-40"
                >
                  Save Webhook Target
                </button>
              </form>

              {webhooks.length > 0 && (
                <div className="space-y-2 pt-1">
                  {webhooks.map((wh) => (
                    <div
                      key={wh.id}
                      className="rounded-xl bg-black/45 border border-white/10 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white flex items-center gap-2">
                            <span>{wh.name}</span>
                            {wh.secretConfigured && (
                              <span className="text-[10px] font-mono text-sky-300">HMAC Signed</span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 truncate">{wh.url}</div>
                          {wh.lastStatus && (
                            <div className="text-[11px] text-slate-300 mt-0.5">
                              Last: {wh.lastStatus}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={policyMap.webhook_send === 'deny'}
                            onClick={() => setPendingWebhookId(wh.id)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1 disabled:opacity-40"
                          >
                            <Send className="w-3.5 h-3.5 hud-accent-text" />
                            <span>Test Send</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteWebhook(wh.id)}
                            className="min-h-[34px] min-w-[34px] rounded-lg border border-white/10 bg-white/5 text-slate-400 hover:text-red-300 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {pendingWebhookId === wh.id && (
                        <div className="rounded-xl bg-black/65 border border-[var(--hud-border-strong)] p-3 space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                            <ShieldAlert className="w-4 h-4 hud-accent-text" />
                            <span>Approve Outbound Signed Webhook?</span>
                          </div>
                          <input
                            type="text"
                            value={whEventName}
                            onChange={(e) => setWhEventName(e.target.value)}
                            placeholder="Event name"
                            className="w-full min-h-[36px] rounded-lg bg-black/60 border border-white/12 px-2.5 text-xs font-mono text-white"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPendingWebhookId(null)}
                              className="flex-1 min-h-[36px] rounded-lg border border-white/15 bg-white/5 text-xs text-slate-200"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleApprovedWebhookSend(wh.id)}
                              className="flex-1 min-h-[36px] rounded-lg hud-accent-btn text-xs font-semibold"
                            >
                              Approve &amp; Send
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Snapshots & 1-Tap Rollback */}
            <div className="hud-glass rounded-2xl p-4 space-y-3">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <History className="w-4 h-4 hud-accent-text" />
                  <span>State Snapshots &amp; One-Tap Rollback</span>
                </h2>
                <p className="text-xs text-slate-400">
                  Save instant local checkpoints of your persona, memories, skills, agents, KB docs,
                  and policies before experimenting.
                </p>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.target.value)}
                  placeholder="Snapshot label (e.g., Before persona experiment)"
                  className="flex-1 min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-white placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    onCreateSnapshot(snapshotLabel.trim() || `Snapshot ${new Date().toLocaleTimeString()}`);
                    setSnapshotLabel('');
                    setOpsBanner('Local state snapshot saved.');
                  }}
                  className="min-h-[42px] px-4 rounded-xl hud-accent-btn text-xs font-semibold whitespace-nowrap"
                >
                  Save Snapshot
                </button>
              </div>

              {snapshots.length > 0 && (
                <div className="space-y-2">
                  {snapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{snap.label}</div>
                        <div className="text-[11px] text-slate-400">
                          {snap.summary} · {new Date(snap.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onRestoreSnapshot(snap);
                            setOpsBanner(`Rolled back to snapshot "${snap.label}".`);
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg border border-sky-400/35 bg-sky-500/15 text-xs text-sky-200 flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Rollback</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSnapshot(snap.id)}
                          className="min-h-[34px] min-w-[34px] rounded-lg border border-white/10 bg-white/5 text-slate-400 hover:text-red-300 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 5: MONITORING, HEALTH & TELEMETRY (WAVE D) ================= */}
        {subTab === 'health' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Bell className="w-4 h-4 hud-accent-text" />
                <span>Live Server Telemetry, Cache &amp; Circuit Breakers</span>
              </h2>
              <button
                type="button"
                disabled={healthLoading}
                onClick={() => void fetchHealth()}
                className="min-h-[38px] px-3 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {health && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="hud-glass rounded-2xl p-3">
                    <div className="text-[11px] text-slate-400">Uptime</div>
                    <div className="text-lg font-bold font-mono text-white">
                      {Math.floor(health.telemetry.uptimeSec / 60)}m {health.telemetry.uptimeSec % 60}s
                    </div>
                  </div>
                  <div className="hud-glass rounded-2xl p-3">
                    <div className="text-[11px] text-slate-400">Avg Latency</div>
                    <div className="text-lg font-bold font-mono text-white">
                      {health.telemetry.avgLatencyMs}ms
                    </div>
                  </div>
                  <div className="hud-glass rounded-2xl p-3">
                    <div className="text-[11px] text-slate-400">Memory (Heap/RSS)</div>
                    <div className="text-lg font-bold font-mono text-white">
                      {health.telemetry.memoryHeapMb}/{health.telemetry.memoryRssMb} MB
                    </div>
                  </div>
                  <div className="hud-glass rounded-2xl p-3">
                    <div className="text-[11px] text-slate-400">Reply Ratings</div>
                    <div className="text-lg font-bold font-mono text-white">
                      +{upCount} / -{downCount}
                    </div>
                  </div>
                </div>

                {/* Cache & Circuit Breakers */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="hud-glass rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">LRU Response Cache</span>
                      <button
                        type="button"
                        onClick={() => void handleClearCache()}
                        className="text-[11px] text-sky-300 hover:underline"
                      >
                        Clear cache
                      </button>
                    </div>
                    <div className="text-xs text-slate-300 space-y-1 font-mono">
                      <div>
                        Entries: {health.cache.entries} / {health.cache.maxEntries} (TTL {health.cache.ttlMinutes}m)
                      </div>
                      <div>Cache hits saved: {health.cache.totalHits}</div>
                      <div>Local fallbacks: {health.telemetry.counters.localBrainFallbacks ?? 0}</div>
                      <div>Injections blocked: {health.telemetry.counters.promptInjectionsNeutralized ?? 0}</div>
                    </div>
                  </div>

                  <div className="hud-glass rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">Provider Circuit Breakers</span>
                      <button
                        type="button"
                        onClick={() => void handleResetCircuits()}
                        className="text-[11px] text-sky-300 hover:underline"
                      >
                        Reset all
                      </button>
                    </div>
                    {health.circuits.length === 0 ? (
                      <p className="text-xs text-slate-400">All provider circuits closed &amp; healthy.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {health.circuits.map((c) => (
                          <div
                            key={c.providerId}
                            className="flex items-center justify-between text-xs font-mono bg-black/40 rounded-lg px-2.5 py-1.5"
                          >
                            <span className="text-slate-200 truncate">{c.providerId}</span>
                            <span
                              className={
                                c.state === 'open'
                                  ? 'text-red-300'
                                  : c.state === 'half_open'
                                    ? 'text-sky-300'
                                    : 'text-teal-300'
                              }
                            >
                              {c.state} ({c.consecutiveFailures})
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Event Bus Feed */}
                <div className="hud-glass rounded-2xl p-4 space-y-2.5">
                  <div className="text-xs font-semibold text-white">
                    In-Process Event Bus Feed ({health.events.length} recent)
                  </div>
                  {health.events.length === 0 ? (
                    <p className="text-xs text-slate-400">No runtime events recorded yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                      {health.events.map((ev) => (
                        <div
                          key={ev.id}
                          className="text-xs flex items-start justify-between gap-2 bg-black/35 rounded-lg px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-[10px] uppercase text-sky-300 mr-1.5">
                              [{ev.kind}]
                            </span>
                            <span className="text-slate-200 break-words">{ev.summary}</span>
                          </div>
                          <span className="font-mono text-[10px] text-slate-500 shrink-0">
                            {new Date(ev.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
