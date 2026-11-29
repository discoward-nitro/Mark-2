/**
 * SENTINEL Agent Forge Data Model (Step 4).
 * Custom agents share SENTINEL's engine and can NEVER exceed SENTINEL's permissions,
 * bypass approval cards, or act autonomously without a user message.
 */
import { ALL_TOOL_NAMES, type ToolName } from './tools.ts';

export interface CustomAgent {
  id: string;
  name: string;
  tagline: string;
  personality: string;
  rules: string;
  allowedTools: ToolName[];
  skillIds: string[];
  createdAt: number;
  updatedAt: number;
}

const VALID_TOOLS = new Set<string>(ALL_TOOL_NAMES);

export function sanitizeAgent(raw: unknown, fallbackId: string): CustomAgent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
  const personality = typeof obj.personality === 'string' ? obj.personality.trim().slice(0, 2500) : '';
  if (!name || !personality) return null;

  const tagline =
    typeof obj.tagline === 'string' && obj.tagline.trim()
      ? obj.tagline.trim().slice(0, 140)
      : 'Custom forged assistant';

  const rules =
    typeof obj.rules === 'string' ? obj.rules.trim().slice(0, 2000) : '';

  const allowedTools: ToolName[] = Array.isArray(obj.allowedTools)
    ? obj.allowedTools
        .filter((t): t is ToolName => typeof t === 'string' && VALID_TOOLS.has(t))
        .slice(0, 10)
    : ['calculate', 'get_current_datetime', 'manage_notes', 'manage_reminders'];

  const skillIds: string[] = Array.isArray(obj.skillIds)
    ? obj.skillIds
        .filter((id): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(id))
        .slice(0, 12)
    : [];

  const now = Date.now();
  const id =
    typeof obj.id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(obj.id)
      ? obj.id
      : fallbackId;

  return {
    id,
    name,
    tagline,
    personality,
    rules,
    allowedTools,
    skillIds,
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : now,
  };
}
