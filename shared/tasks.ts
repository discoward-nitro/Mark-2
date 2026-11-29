/**
 * WAVE A — Task Queue, Scheduler, Triggers, Checkpoints & Planning Engine Types.
 * Bounded agent loop (max steps, max time, recursion depth <= 3) with explicit
 * Approve/Reject gates for every outside-effect step and in-app-only proactive briefings.
 */

export type TaskStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'paused';

export type TaskScheduleType = 'once' | 'recurring' | 'trigger';

export interface TaskCheckpoint {
  step: number;
  label: string;
  timestamp: number;
  note?: string;
}

export interface ScheduledTask {
  id: string;
  title: string;
  instruction: string;
  scheduleType: TaskScheduleType;
  /** Next epoch ms to run (for once/recurring) */
  nextRunAt: number;
  /** Interval in minutes for recurring tasks (min 5 min) */
  intervalMinutes?: number;
  /** Keyword or event trigger (for trigger tasks) */
  triggerPattern?: string;
  /** Whether running this task affects anything outside the app */
  requiresApproval: boolean;
  status: TaskStatus;
  retryCount: number;
  maxRetries: number;
  lastRunAt?: number;
  lastResult?: string;
  checkpoints: TaskCheckpoint[];
  createdAt: number;
  updatedAt: number;
}

export interface PlanStep {
  id: string;
  index: number;
  title: string;
  toolName?: string;
  requiresApproval?: boolean;
  status: 'pending' | 'running' | 'done' | 'error' | 'awaiting_approval';
  detail?: string;
  depth: number;
}

export interface ExecutionPlan {
  id: string;
  goal: string;
  maxSteps: number;
  maxDepth: 3;
  steps: PlanStep[];
  createdAt: number;
}

export const AGENT_LOOP_LIMITS = {
  maxSteps: 5,
  maxDurationMs: 25_000,
  maxPlanRecursionDepth: 3 as const,
  maxMultiAgentDepth: 2 as const,
};

export interface DailyBriefingData {
  generatedAt: number;
  greeting: string;
  openRemindersCount: number;
  dueTasksCount: number;
  notesCount: number;
  suggestions: string[];
}
