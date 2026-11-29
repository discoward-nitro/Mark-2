/**
 * SENTINEL Gemini Function Calling Tools (Steps 2 & 7).
 * - Safe recursive-descent math calculator (zero eval / Function)
 * - Date & Time lookup
 * - Personal Notes management
 * - Reminders management
 * - Free Public Web Research (SSRF protected)
 * - Public Webpage Reader (SSRF protected)
 * - Propose Android Phone Action (returns Approve/Reject card ONLY — never auto-runs)
 */
import { Type, type FunctionDeclaration } from '@google/genai';
import crypto from 'node:crypto';
import { validatePhoneAction, type ProposedPhoneAction } from '../../shared/phoneActions.ts';
import type { NoteItem, ReminderItem, ToolName, ToolStateMutation, WebSource } from '../../shared/tools.ts';
import { readPublicWebpage, searchWebFree } from '../research/webResearch.ts';
import { sanitizeUntrustedContent } from '../core/runtimeResilience.ts';
import { recordMetric } from '../core/eventBus.ts';

// --- Safe Recursive-Descent Math Evaluator (No eval / Function) ---
type Token = { type: 'num'; val: number } | { type: 'ident'; val: string } | { type: 'op'; val: string };

function tokenizeMath(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i];
        i += 1;
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Invalid number: ${numStr}`);
      tokens.push({ type: 'num', val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        id += expr[i];
        i += 1;
      }
      tokens.push({ type: 'ident', val: id.toLowerCase() });
      continue;
    }
    if ('+-*/^%(),'.includes(ch)) {
      tokens.push({ type: 'op', val: ch });
      i += 1;
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in math expression.`);
  }
  return tokens;
}

export function safeEvaluateMath(rawExpr: string): number {
  const expr = rawExpr.trim().slice(0, 200);
  if (!expr) throw new Error('Expression cannot be empty.');
  const tokens = tokenizeMath(expr);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume().val;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek()!.val === '*' || peek()!.val === '/' || peek()!.val === '%')) {
      const op = consume().val;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero.');
        left /= right;
      } else {
        if (right === 0) throw new Error('Modulo by zero.');
        left %= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek()?.type === 'op' && peek()!.val === '^') {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && peek()!.val === '-') {
      consume();
      return -parseUnary();
    }
    if (peek()?.type === 'op' && peek()!.val === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression.');

    if (tok.type === 'num') {
      consume();
      return tok.val;
    }

    if (tok.type === 'op' && tok.val === '(') {
      consume();
      const val = parseExpression();
      if (peek()?.type !== 'op' || peek()!.val !== ')') {
        throw new Error('Missing closing parenthesis.');
      }
      consume();
      return val;
    }

    if (tok.type === 'ident') {
      consume();
      if (tok.val === 'pi') return Math.PI;
      if (tok.val === 'e') return Math.E;

      if (peek()?.type === 'op' && peek()!.val === '(') {
        consume();
        const args: number[] = [];
        if (peek()?.type !== 'op' || peek()!.val !== ')') {
          args.push(parseExpression());
          while (peek()?.type === 'op' && peek()!.val === ',') {
            consume();
            args.push(parseExpression());
          }
        }
        if (peek()?.type !== 'op' || peek()!.val !== ')') {
          throw new Error(`Missing closing parenthesis after ${tok.val}(`);
        }
        consume();
        const a = args[0] ?? 0;
        switch (tok.val) {
          case 'sqrt': return Math.sqrt(a);
          case 'abs': return Math.abs(a);
          case 'round': return Math.round(a);
          case 'floor': return Math.floor(a);
          case 'ceil': return Math.ceil(a);
          case 'sin': return Math.sin(a);
          case 'cos': return Math.cos(a);
          case 'tan': return Math.tan(a);
          case 'log': return Math.log10(a);
          case 'ln': return Math.log(a);
          case 'min': return Math.min(...args);
          case 'max': return Math.max(...args);
          case 'pow': return Math.pow(a, args[1] ?? 1);
          default:
            throw new Error(`Unknown math function: ${tok.val}`);
        }
      }
      throw new Error(`Unknown identifier: ${tok.val}`);
    }

    throw new Error('Unexpected token in expression.');
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error('Trailing unexpected tokens in expression.');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is not a finite number.');
  }
  return result;
}

// --- Gemini Function Declarations ---
const ALL_DECLARATIONS: Record<ToolName, FunctionDeclaration> = {
  calculate: {
    name: 'calculate',
    description:
      'Safely evaluate a mathematical expression (supports +, -, *, /, ^, %, parentheses, sqrt, sin, cos, tan, abs, round, floor, ceil, log, ln, min, max, pi, e).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        expression: {
          type: Type.STRING,
          description: 'The math expression to evaluate, e.g. "(125 * 1.18) + sqrt(144)"',
        },
      },
      required: ['expression'],
    },
  },
  get_current_datetime: {
    name: 'get_current_datetime',
    description: 'Get the current date, time, day of week, and ISO timestamp.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        timeZone: {
          type: Type.STRING,
          description: 'Optional IANA timezone like "Asia/Tokyo" or "America/New_York".',
        },
      },
    },
  },
  manage_notes: {
    name: 'manage_notes',
    description: 'List, add, or delete the user personal notes.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: list, add, delete',
        },
        title: {
          type: Type.STRING,
          description: 'Note title (when action is add)',
        },
        body: {
          type: Type.STRING,
          description: 'Note content (when action is add)',
        },
        noteId: {
          type: Type.STRING,
          description: 'ID of note to delete (when action is delete)',
        },
      },
      required: ['action'],
    },
  },
  manage_reminders: {
    name: 'manage_reminders',
    description: 'List, add, complete, or delete personal reminders.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'One of: list, add, complete, delete',
        },
        text: {
          type: Type.STRING,
          description: 'Reminder text (when action is add)',
        },
        dueLabel: {
          type: Type.STRING,
          description: 'Optional human-readable due time, e.g. "Tomorrow at 9:00 AM"',
        },
        reminderId: {
          type: Type.STRING,
          description: 'Reminder ID (when action is complete or delete)',
        },
      },
      required: ['action'],
    },
  },
  web_research: {
    name: 'web_research',
    description:
      'Search free public web sources and Wikipedia, read top public pages safely, and return excerpts with source links. Always cite returned URLs in your final reply.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Clear search query (do not include user private secrets or memories).',
        },
      },
      required: ['query'],
    },
  },
  read_webpage: {
    name: 'read_webpage',
    description: 'Safely fetch and read a public http:// or https:// webpage URL provided by the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description: 'Public http:// or https:// URL to read.',
        },
      },
      required: ['url'],
    },
  },
  propose_phone_action: {
    name: 'propose_phone_action',
    description:
      'Propose an Android phone action for the user to Approve or Reject. NEVER runs automatically. Supported types: open_app (target=Android package like com.whatsapp or com.google.android.youtube), open_url (target=http/https URL), youtube_search (target=query), whatsapp_draft (target=phone digits or empty, extra=draft message), open_settings (target=wifi|bluetooth|display|sound|battery|settings).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          description: 'open_app | open_url | youtube_search | whatsapp_draft | open_settings',
        },
        target: {
          type: Type.STRING,
          description: 'Package name, URL, search query, phone digits (or empty), or settings screen.',
        },
        extra: {
          type: Type.STRING,
          description: 'Optional extra payload (required for whatsapp_draft message text).',
        },
        reason: {
          type: Type.STRING,
          description: 'Short plain-English explanation shown on the Approve/Reject card.',
        },
      },
      required: ['type', 'target'],
    },
  },
};

export function getToolDeclarations(allowedTools?: ToolName[]): FunctionDeclaration[] {
  if (!allowedTools || allowedTools.length === 0) {
    return Object.values(ALL_DECLARATIONS);
  }
  const unique = Array.from(new Set(allowedTools));
  return unique
    .map((name) => ALL_DECLARATIONS[name])
    .filter((d): d is FunctionDeclaration => Boolean(d));
}

export interface ToolExecutionContext {
  notes: NoteItem[];
  reminders: ReminderItem[];
  allowedTools?: ToolName[];
}

export interface ToolExecutionResult {
  ok: boolean;
  summary: string;
  modelPayload: Record<string, unknown>;
  sources?: WebSource[];
  stateMutation?: ToolStateMutation;
  proposedAction?: ProposedPhoneAction;
}

export async function executeToolCall(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<ToolExecutionResult> {
  if (ctx.allowedTools && ctx.allowedTools.length > 0 && !ctx.allowedTools.includes(name as ToolName)) {
    return {
      ok: false,
      summary: `Tool "${name}" is not enabled for the active assistant.`,
      modelPayload: { error: `Tool "${name}" is not permitted for this assistant.` },
    };
  }

  if (name === 'calculate') {
    const expression = typeof args.expression === 'string' ? args.expression : '';
    try {
      const value = safeEvaluateMath(expression);
      const formatted = Number.isInteger(value) ? String(value) : Number(value.toFixed(8)).toString();
      return {
        ok: true,
        summary: `${expression} = ${formatted}`,
        modelPayload: { expression, result: value, formatted },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not evaluate expression.';
      return { ok: false, summary: msg, modelPayload: { error: msg } };
    }
  }

  if (name === 'get_current_datetime') {
    const now = new Date();
    const tz = typeof args.timeZone === 'string' && args.timeZone.trim() ? args.timeZone.trim() : undefined;
    try {
      const formatted = new Intl.DateTimeFormat('en-US', {
        dateStyle: 'full',
        timeStyle: 'long',
        ...(tz ? { timeZone: tz } : {}),
      }).format(now);
      return {
        ok: true,
        summary: formatted,
        modelPayload: {
          iso: now.toISOString(),
          formatted,
          timeZone: tz || Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      };
    } catch {
      const fallback = now.toUTCString();
      return {
        ok: true,
        summary: fallback,
        modelPayload: { iso: now.toISOString(), formatted: fallback, note: 'Fell back to UTC.' },
      };
    }
  }

  if (name === 'manage_notes') {
    const action = typeof args.action === 'string' ? args.action.toLowerCase() : 'list';
    if (action === 'list') {
      return {
        ok: true,
        summary: `Found ${ctx.notes.length} note${ctx.notes.length === 1 ? '' : 's'}.`,
        modelPayload: {
          count: ctx.notes.length,
          notes: ctx.notes.slice(0, 20).map((n) => ({ id: n.id, title: n.title, body: n.body })),
        },
      };
    }
    if (action === 'add') {
      const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 120) : 'Untitled note';
      const body = typeof args.body === 'string' ? args.body.trim().slice(0, 2000) : '';
      if (!body) {
        return { ok: false, summary: 'Note body cannot be empty.', modelPayload: { error: 'Note body is required.' } };
      }
      const now = Date.now();
      const note: NoteItem = {
        id: `note_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        title,
        body,
        createdAt: now,
        updatedAt: now,
      };
      ctx.notes.unshift(note);
      return {
        ok: true,
        summary: `Saved note: "${title}"`,
        modelPayload: { saved: true, note },
        stateMutation: { type: 'add_note', note },
      };
    }
    if (action === 'delete') {
      const noteId = typeof args.noteId === 'string' ? args.noteId.trim() : '';
      const exists = ctx.notes.some((n) => n.id === noteId);
      if (!exists) {
        return { ok: false, summary: 'Note not found.', modelPayload: { error: 'Note ID not found.' } };
      }
      ctx.notes = ctx.notes.filter((n) => n.id !== noteId);
      return {
        ok: true,
        summary: `Deleted note ${noteId}`,
        modelPayload: { deleted: true, id: noteId },
        stateMutation: { type: 'delete_note', id: noteId },
      };
    }
    return { ok: false, summary: 'Unsupported notes action.', modelPayload: { error: 'Use list, add, or delete.' } };
  }

  if (name === 'manage_reminders') {
    const action = typeof args.action === 'string' ? args.action.toLowerCase() : 'list';
    if (action === 'list') {
      return {
        ok: true,
        summary: `Found ${ctx.reminders.length} reminder${ctx.reminders.length === 1 ? '' : 's'}.`,
        modelPayload: {
          count: ctx.reminders.length,
          reminders: ctx.reminders.slice(0, 25),
        },
      };
    }
    if (action === 'add') {
      const text = typeof args.text === 'string' ? args.text.trim().slice(0, 300) : '';
      const dueLabel = typeof args.dueLabel === 'string' ? args.dueLabel.trim().slice(0, 80) : undefined;
      if (!text) {
        return { ok: false, summary: 'Reminder text is required.', modelPayload: { error: 'Reminder text is required.' } };
      }
      const now = Date.now();
      const reminder: ReminderItem = {
        id: `rem_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        text,
        dueLabel: dueLabel || undefined,
        completed: false,
        createdAt: now,
      };
      ctx.reminders.unshift(reminder);
      return {
        ok: true,
        summary: `Added reminder: "${text}"${dueLabel ? ` (${dueLabel})` : ''}`,
        modelPayload: { saved: true, reminder },
        stateMutation: { type: 'add_reminder', reminder },
      };
    }
    if (action === 'complete') {
      const id = typeof args.reminderId === 'string' ? args.reminderId.trim() : '';
      const target = ctx.reminders.find((r) => r.id === id);
      if (!target) {
        return { ok: false, summary: 'Reminder not found.', modelPayload: { error: 'Reminder ID not found.' } };
      }
      target.completed = true;
      return {
        ok: true,
        summary: `Completed reminder: "${target.text}"`,
        modelPayload: { completed: true, id },
        stateMutation: { type: 'complete_reminder', id },
      };
    }
    if (action === 'delete') {
      const id = typeof args.reminderId === 'string' ? args.reminderId.trim() : '';
      const exists = ctx.reminders.some((r) => r.id === id);
      if (!exists) {
        return { ok: false, summary: 'Reminder not found.', modelPayload: { error: 'Reminder ID not found.' } };
      }
      ctx.reminders = ctx.reminders.filter((r) => r.id !== id);
      return {
        ok: true,
        summary: `Deleted reminder ${id}`,
        modelPayload: { deleted: true, id },
        stateMutation: { type: 'delete_reminder', id },
      };
    }
    return { ok: false, summary: 'Unsupported reminder action.', modelPayload: { error: 'Use list, add, complete, or delete.' } };
  }

  if (name === 'web_research') {
    recordMetric('toolCalls');
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const result = await searchWebFree(query);
    const safeExcerpts = result.excerpts.map((ex) => ({
      ...ex,
      content: sanitizeUntrustedContent(ex.content).sanitized,
    }));
    return {
      ok: result.sources.length > 0,
      summary:
        result.sources.length > 0
          ? `Found ${result.sources.length} public source${result.sources.length === 1 ? '' : 's'} via ${result.provider}.`
          : result.note || 'No public sources found.',
      modelPayload: {
        query: result.query,
        provider: result.provider,
        sources: result.sources,
        excerpts: safeExcerpts,
        note: result.note,
      },
      sources: result.sources,
    };
  }

  if (name === 'read_webpage') {
    recordMetric('toolCalls');
    const url = typeof args.url === 'string' ? args.url.trim() : '';
    const page = await readPublicWebpage(url);
    if (!page.ok) {
      return {
        ok: false,
        summary: page.error || 'Could not read that webpage.',
        modelPayload: { error: page.error || 'Unable to read URL.' },
      };
    }
    const cleaned = sanitizeUntrustedContent(page.text.slice(0, 5000));
    return {
      ok: true,
      summary: `Read "${page.title || page.url}"${cleaned.injectionDetected ? ' (sanitized untrusted text)' : ''}`,
      modelPayload: {
        url: page.url,
        title: page.title,
        text: cleaned.sanitized,
      },
      sources: [{ title: page.title || page.url, url: page.url }],
    };
  }

  if (name === 'propose_phone_action') {
    const type = typeof args.type === 'string' ? args.type : '';
    const target = typeof args.target === 'string' ? args.target : '';
    const extra = typeof args.extra === 'string' ? args.extra : '';
    const reason = typeof args.reason === 'string' ? args.reason.trim().slice(0, 200) : '';

    const validated = validatePhoneAction(type, target, extra);
    if (!validated.ok) {
      return {
        ok: false,
        summary: validated.error,
        modelPayload: { error: validated.error },
      };
    }

    const proposal: ProposedPhoneAction = {
      id: `act_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      type: validated.cleanType,
      target: validated.cleanTarget,
      extra: validated.cleanExtra || undefined,
      reason: reason || undefined,
      status: 'pending',
      createdAt: Date.now(),
    };

    return {
      ok: true,
      summary: `Proposed ${validated.cleanType}: ${validated.cleanTarget || 'draft'} (waiting for your approval)`,
      modelPayload: {
        proposed: true,
        status: 'pending_user_approval',
        action: proposal,
        instruction: 'Tell the user you prepared an Approve/Reject card for them to review and confirm.',
      },
      proposedAction: proposal,
    };
  }

  return {
    ok: false,
    summary: `Unknown tool: ${name}`,
    modelPayload: { error: `Unknown tool "${name}".` },
  };
}
