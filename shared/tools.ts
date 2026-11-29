/**
 * Shared Tool Definitions & Types for SENTINEL v2 Function Calling.
 */

export type ToolName =
  | 'calculate'
  | 'get_current_datetime'
  | 'manage_notes'
  | 'manage_reminders'
  | 'web_research'
  | 'read_webpage'
  | 'propose_phone_action';

export const ALL_TOOL_NAMES: ToolName[] = [
  'calculate',
  'get_current_datetime',
  'manage_notes',
  'manage_reminders',
  'web_research',
  'read_webpage',
  'propose_phone_action',
];

export const TOOL_META: Record<ToolName, { label: string; shortDesc: string }> = {
  calculate: {
    label: 'Calculator',
    shortDesc: 'Safe math expression evaluation',
  },
  get_current_datetime: {
    label: 'Date & Time',
    shortDesc: 'Current date, time, day, and timezone lookup',
  },
  manage_notes: {
    label: 'Notes',
    shortDesc: 'Create, list, or delete personal notes',
  },
  manage_reminders: {
    label: 'Reminders',
    shortDesc: 'Create, list, complete, or delete reminders',
  },
  web_research: {
    label: 'Web Research',
    shortDesc: 'Free web & Wikipedia search with source links (public URLs only)',
  },
  read_webpage: {
    label: 'Page Reader',
    shortDesc: 'Fetch and summarize a public http(s) webpage safely',
  },
  propose_phone_action: {
    label: 'Phone Action (Approve)',
    shortDesc: 'Propose an Android bridge action via an Approve/Reject card',
  },
};

export interface WebSource {
  title: string;
  url: string;
  snippet?: string;
}

export interface NoteItem {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface ReminderItem {
  id: string;
  text: string;
  dueLabel?: string;
  completed: boolean;
  createdAt: number;
}

export type ToolStateMutation =
  | { type: 'add_note'; note: NoteItem }
  | { type: 'delete_note'; id: string }
  | { type: 'add_reminder'; reminder: ReminderItem }
  | { type: 'complete_reminder'; id: string }
  | { type: 'delete_reminder'; id: string };

export interface ToolCallRecord {
  id: string;
  name: ToolName | string;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'error';
  summary?: string;
  sources?: WebSource[];
  timestamp: number;
}
