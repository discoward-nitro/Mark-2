/**
 * WAVE A — Persistent Task Queue, Recurring Scheduler, Keyword Triggers,
 * Checkpoints & External Cron Wakeup (/api/tick with constant-time TICK_SECRET).
 *
 * Security invariant: Tasks with `requiresApproval === true` NEVER execute external
 * effects automatically — on tick they transition to `awaiting_approval` until the
 * user explicitly approves them in the app.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ScheduledTask, TaskScheduleType } from '../../shared/tasks.ts';
import { emitRuntimeEvent, recordMetric } from './eventBus.ts';

const DATA_DIR = path.resolve(process.cwd(), '.sentinel-data');
const TASKS_FILE = path.join(DATA_DIR, 'tasks.json');

let cachedTasks: ScheduledTask[] | null = null;
let lastTickAt = 0;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function loadTasksFromDisk(): ScheduledTask[] {
  if (cachedTasks) return cachedTasks;
  try {
    if (fs.existsSync(TASKS_FILE)) {
      const raw = fs.readFileSync(TASKS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cachedTasks = parsed.slice(0, 100);
        return cachedTasks;
      }
    }
  } catch {
    // Fall back to empty queue
  }
  cachedTasks = [];
  return cachedTasks;
}

function persistTasks(tasks: ScheduledTask[]): void {
  cachedTasks = tasks.slice(0, 100);
  try {
    ensureDir();
    fs.writeFileSync(TASKS_FILE, JSON.stringify(cachedTasks, null, 2), { mode: 0o600 });
  } catch (err) {
    console.error('Failed to persist tasks:', err);
  }
}

export function listScheduledTasks(): ScheduledTask[] {
  return [...loadTasksFromDisk()].sort((a, b) => a.nextRunAt - b.nextRunAt);
}

export function createScheduledTask(input: {
  title: string;
  instruction: string;
  scheduleType: TaskScheduleType;
  delayMinutes?: number;
  intervalMinutes?: number;
  triggerPattern?: string;
  requiresApproval?: boolean;
}): { ok: true; task: ScheduledTask } | { ok: false; error: string } {
  const title = input.title.trim().slice(0, 120);
  const instruction = input.instruction.trim().slice(0, 1200);
  if (!title || !instruction) {
    return { ok: false, error: 'Task title and instruction are required.' };
  }

  const scheduleType: TaskScheduleType =
    input.scheduleType === 'recurring' || input.scheduleType === 'trigger'
      ? input.scheduleType
      : 'once';

  const now = Date.now();
  const delayMin = Math.max(0, Math.min(Number(input.delayMinutes ?? 0) || 0, 60 * 24 * 30));
  const intervalMin =
    scheduleType === 'recurring'
      ? Math.max(5, Math.min(Number(input.intervalMinutes ?? 60) || 60, 60 * 24 * 30))
      : undefined;

  const task: ScheduledTask = {
    id: `task_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    title,
    instruction,
    scheduleType,
    nextRunAt: scheduleType === 'trigger' ? now : now + delayMin * 60_000,
    intervalMinutes: intervalMin,
    triggerPattern:
      scheduleType === 'trigger' ? (input.triggerPattern || '').trim().slice(0, 120) : undefined,
    requiresApproval: Boolean(input.requiresApproval),
    status: 'pending',
    retryCount: 0,
    maxRetries: 2,
    checkpoints: [
      {
        step: 1,
        label: 'Queued in task scheduler',
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  const tasks = loadTasksFromDisk();
  tasks.unshift(task);
  persistTasks(tasks);
  emitRuntimeEvent('task_tick', `Queued task "${task.title}" (${task.scheduleType}).`);
  return { ok: true, task };
}

export function deleteScheduledTask(taskId: string): boolean {
  const tasks = loadTasksFromDisk();
  const next = tasks.filter((t) => t.id !== taskId);
  if (next.length === tasks.length) return false;
  persistTasks(next);
  return true;
}

export function toggleTaskPause(taskId: string): ScheduledTask | null {
  const tasks = loadTasksFromDisk();
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return null;
  task.status = task.status === 'paused' ? 'pending' : 'paused';
  task.updatedAt = Date.now();
  task.checkpoints.push({
    step: task.checkpoints.length + 1,
    label: task.status === 'paused' ? 'Paused by owner' : 'Resumed by owner',
    timestamp: task.updatedAt,
  });
  persistTasks(tasks);
  return task;
}

function executeInAppTaskStep(task: ScheduledTask, approvedOverride: boolean): void {
  const now = Date.now();
  if (task.requiresApproval && !approvedOverride) {
    task.status = 'awaiting_approval';
    task.updatedAt = now;
    task.checkpoints.push({
      step: task.checkpoints.length + 1,
      label: 'Paused at Approve/Reject safety gate',
      timestamp: now,
      note: 'Requires explicit owner approval before completing.',
    });
    return;
  }

  task.status = 'running';
  task.checkpoints.push({
    step: task.checkpoints.length + 1,
    label: approvedOverride ? 'Approved & executing task checkpoint' : 'Executing scheduled task',
    timestamp: now,
  });

  // Safe deterministic in-app completion (outside actions never auto-execute)
  task.lastRunAt = now;
  task.lastResult = `Completed at ${new Date(now).toLocaleTimeString()} — Prepared briefing/checklist for: "${task.instruction.slice(0, 140)}".`;
  task.checkpoints.push({
    step: task.checkpoints.length + 1,
    label: 'Checkpoint saved & task completed',
    timestamp: Date.now(),
  });

  if (task.scheduleType === 'recurring' && task.intervalMinutes) {
    task.status = 'pending';
    task.nextRunAt = now + task.intervalMinutes * 60_000;
  } else {
    task.status = 'completed';
  }
  task.updatedAt = Date.now();
  recordMetric('tasksExecuted');
}

export function runScheduledTaskNow(
  taskId: string,
  approvedOverride = false
): ScheduledTask | null {
  const tasks = loadTasksFromDisk();
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return null;
  executeInAppTaskStep(task, approvedOverride);
  persistTasks(tasks);
  emitRuntimeEvent('task_tick', `Task "${task.title}" -> ${task.status}`);
  return task;
}

export function rejectAwaitingTask(taskId: string): ScheduledTask | null {
  const tasks = loadTasksFromDisk();
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return null;
  task.status = 'paused';
  task.lastResult = 'Rejected by owner at approval gate.';
  task.updatedAt = Date.now();
  task.checkpoints.push({
    step: task.checkpoints.length + 1,
    label: 'Rejected by owner',
    timestamp: task.updatedAt,
  });
  persistTasks(tasks);
  return task;
}

/**
 * Matches incoming chat text against enabled trigger tasks (non-blocking).
 */
export function matchTriggerTasks(userMessage: string): ScheduledTask[] {
  const lower = userMessage.toLowerCase();
  const tasks = loadTasksFromDisk();
  const triggered: ScheduledTask[] = [];

  for (const task of tasks) {
    if (task.scheduleType !== 'trigger' || task.status === 'paused') continue;
    const pat = (task.triggerPattern || '').trim().toLowerCase();
    if (!pat) continue;
    if (lower.includes(pat)) {
      executeInAppTaskStep(task, false);
      triggered.push(task);
    }
  }
  if (triggered.length > 0) {
    persistTasks(tasks);
  }
  return triggered;
}

/**
 * Processes due scheduled tasks when called by external free cron (/api/tick) or in-app manual tick.
 */
export function processSchedulerTick(): {
  tickAt: number;
  processedCount: number;
  awaitingApprovalCount: number;
  tasks: ScheduledTask[];
} {
  const now = Date.now();
  lastTickAt = now;
  const tasks = loadTasksFromDisk();
  let processedCount = 0;
  let awaitingApprovalCount = 0;

  for (const task of tasks) {
    if (task.status !== 'pending') continue;
    if (task.scheduleType === 'trigger') continue;
    if (task.nextRunAt <= now) {
      executeInAppTaskStep(task, false);
      processedCount += 1;
      const postStatus = task.status as ScheduledTask['status'];
      if (postStatus === 'awaiting_approval') {
        awaitingApprovalCount += 1;
      }
    }
  }

  if (processedCount > 0) {
    persistTasks(tasks);
  }
  emitRuntimeEvent(
    'task_tick',
    `Scheduler tick: ${processedCount} due task(s) processed (${awaitingApprovalCount} awaiting approval).`
  );
  return {
    tickAt: now,
    processedCount,
    awaitingApprovalCount,
    tasks: listScheduledTasks(),
  };
}

export function getTickSecretStatus(): { configured: boolean; lastTickAt: number } {
  return {
    configured: Boolean(process.env.TICK_SECRET?.trim()),
    lastTickAt,
  };
}

/**
 * Constant-time verification of TICK_SECRET for external free cron hosts (e.g., cron-job.org).
 */
export function verifyTickSecret(provided: string): boolean {
  const expected = process.env.TICK_SECRET?.trim();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
