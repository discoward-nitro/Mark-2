/**
 * SENTINEL Immutable Activity & Approval Log (Step 10).
 * Records every tool call, proposed action, and explicit Approve/Reject decision with timestamp.
 */

export type ActivityKind =
  | 'tool_call'
  | 'action_proposed'
  | 'action_approved'
  | 'action_rejected'
  | 'publish_approved'
  | 'publish_rejected'
  | 'system';

export type ActivityStatus = 'ok' | 'error' | 'pending' | 'approved' | 'rejected' | 'unavailable';

export interface ActivityLogEntry {
  id: string;
  timestamp: number;
  kind: ActivityKind;
  title: string;
  details: string;
  status: ActivityStatus;
}
