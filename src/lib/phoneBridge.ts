/**
 * Android Companion Bridge Wrapper (Item 9).
 * Uses window.SentinelNative when running inside the Android companion shell,
 * otherwise honestly reports "Needs Android update":
 * - localStatus(): inspects on-device offline brain readiness
 * - localChat(requestId, systemPrompt, userPrompt): streams replies via
 *   window.__sentinelLocal.dispatch(requestId, "token"|"done"|"error", text)
 * - runAction(type, target, extra): executes allowlisted phone actions ONLY after
 *   explicit Approve card confirmation.
 */
import { validatePhoneAction, type PhoneActionType } from '../../shared/phoneActions';

export interface NativeLocalStatus {
  available: boolean;
  ready: boolean;
  modelName?: string;
  message: string;
}

interface SentinelNativeBridge {
  runAction?: (type: string, target: string, extra?: string) => unknown;
  localStatus?: () => string | { ready?: boolean; modelName?: string; status?: string; message?: string };
  localChat?: (requestId: string, systemPrompt: string, userPrompt: string) => unknown;
  getNotifications?: () => unknown;
  searchContacts?: (query: string) => unknown;
  listCalendar?: () => unknown;
  getLocation?: () => unknown;
}

type LocalStreamEventType = 'token' | 'done' | 'error';

interface LocalChatListener {
  onToken: (text: string) => void;
  onDone: (text: string) => void;
  onError: (text: string) => void;
}

declare global {
  interface Window {
    SentinelNative?: SentinelNativeBridge;
    __sentinelLocal?: {
      dispatch: (requestId: string, type: LocalStreamEventType, text?: string) => void;
    };
  }
}

const localListeners = new Map<string, LocalChatListener>();

export function ensureLocalBrainDispatcher(): void {
  if (typeof window === 'undefined') return;
  if (!window.__sentinelLocal || typeof window.__sentinelLocal.dispatch !== 'function') {
    window.__sentinelLocal = {
      dispatch(requestId: string, type: LocalStreamEventType, text = '') {
        const listener = localListeners.get(String(requestId || ''));
        if (!listener) return;
        if (type === 'token') {
          listener.onToken(String(text ?? ''));
        } else if (type === 'done') {
          localListeners.delete(String(requestId));
          listener.onDone(String(text ?? ''));
        } else if (type === 'error') {
          localListeners.delete(String(requestId));
          listener.onError(String(text ?? 'On-device model error.'));
        }
      },
    };
  }
}

// Register dispatcher immediately on module load
ensureLocalBrainDispatcher();

export function isAndroidNativeBridgeAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.SentinelNative?.runAction === 'function'
  );
}

export function isNativeLocalBrainAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.SentinelNative?.localChat === 'function'
  );
}

export function getNativeLocalBrainStatus(): NativeLocalStatus {
  if (typeof window === 'undefined' || !window.SentinelNative) {
    return {
      available: false,
      ready: false,
      message: 'Needs Android update',
    };
  }
  if (typeof window.SentinelNative.localStatus !== 'function') {
    return {
      available: typeof window.SentinelNative.localChat === 'function',
      ready: typeof window.SentinelNative.localChat === 'function',
      message:
        typeof window.SentinelNative.localChat === 'function'
          ? 'Android localChat bridge detected'
          : 'Needs Android update',
    };
  }
  try {
    const raw = window.SentinelNative.localStatus();
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const ready = Boolean(parsed?.ready || parsed?.status === 'ready' || parsed?.status === 'ok');
    return {
      available: true,
      ready,
      modelName: typeof parsed?.modelName === 'string' ? parsed.modelName : undefined,
      message:
        typeof parsed?.message === 'string'
          ? parsed.message
          : ready
            ? `On-device model ready${parsed?.modelName ? ` (${parsed.modelName})` : ''}`
            : 'Android companion connected (on-device model not loaded yet).',
    };
  } catch (err) {
    return {
      available: true,
      ready: false,
      message:
        err instanceof Error ? `Local status error: ${err.message}` : 'Could not read localStatus().',
    };
  }
}

export function invokeNativeLocalChat(
  systemPrompt: string,
  userPrompt: string,
  callbacks: LocalChatListener
): { started: boolean; requestId?: string; error?: string } {
  ensureLocalBrainDispatcher();
  if (!isNativeLocalBrainAvailable()) {
    return { started: false, error: 'Needs Android update (window.SentinelNative.localChat unavailable).' };
  }

  const requestId = `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  localListeners.set(requestId, callbacks);

  try {
    window.SentinelNative!.localChat!(requestId, systemPrompt, userPrompt);
    return { started: true, requestId };
  } catch (err) {
    localListeners.delete(requestId);
    return {
      started: false,
      error: err instanceof Error ? err.message : 'Failed to invoke SentinelNative.localChat().',
    };
  }
}

export function cancelNativeLocalChat(requestId: string): void {
  localListeners.delete(requestId);
}

export function executeApprovedPhoneAction(
  type: PhoneActionType,
  target: string,
  extra = ''
): { ok: boolean; status: 'approved' | 'unavailable' | 'error'; message: string } {
  const checked = validatePhoneAction(type, target, extra);
  if (!checked.ok) {
    return { ok: false, status: 'error', message: checked.error };
  }

  if (!isAndroidNativeBridgeAvailable()) {
    return {
      ok: false,
      status: 'unavailable',
      message: 'Needs Android update — install/open the Android companion app to execute native phone actions.',
    };
  }

  try {
    window.SentinelNative!.runAction!(checked.cleanType, checked.cleanTarget, checked.cleanExtra);
    return {
      ok: true,
      status: 'approved',
      message: `Sent ${checked.cleanType} (${checked.cleanTarget || 'draft'}) to the Android app.`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      message:
        err instanceof Error
          ? `Android bridge error: ${err.message}`
          : 'Could not run action on Android app.',
    };
  }
}
