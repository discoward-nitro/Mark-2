/**
 * Android Companion Bridge Wrapper (Step 7).
 * Detects window.SentinelNative.runAction(type, target, extra).
 * Only called AFTER the user clicks Approve on an explicit Approve/Reject card.
 */
import { validatePhoneAction, type PhoneActionType } from '../../shared/phoneActions';

interface SentinelNativeBridge {
  runAction: (type: string, target: string, extra?: string) => unknown;
}

declare global {
  interface Window {
    SentinelNative?: SentinelNativeBridge;
  }
}

export function isAndroidNativeBridgeAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.SentinelNative?.runAction === 'function'
  );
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
      message: 'Use the Android app to execute native phone actions.',
    };
  }

  try {
    window.SentinelNative!.runAction(checked.cleanType, checked.cleanTarget, checked.cleanExtra);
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
