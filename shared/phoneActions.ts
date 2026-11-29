/**
 * SENTINEL Android Phone Actions Bridge Contract (Step 7).
 * Every phone action is strictly allowlisted and MUST be approved by the user
 * via an Approve / Reject card before calling window.SentinelNative.runAction.
 * Approval NEVER depends on mode, mood, persona, or skills.
 */

export type PhoneActionType =
  | 'open_app'
  | 'open_url'
  | 'youtube_search'
  | 'whatsapp_draft'
  | 'open_settings';

export type AllowedSettingsScreen =
  | 'wifi'
  | 'bluetooth'
  | 'display'
  | 'sound'
  | 'battery'
  | 'settings';

export const ALLOWED_SETTINGS_SCREENS: AllowedSettingsScreen[] = [
  'wifi',
  'bluetooth',
  'display',
  'sound',
  'battery',
  'settings',
];

export interface ProposedPhoneAction {
  id: string;
  type: PhoneActionType;
  target: string;
  extra?: string;
  reason?: string;
  status: 'pending' | 'approved' | 'rejected';
  resultMessage?: string;
  createdAt: number;
  decidedAt?: number;
}

export const PHONE_ACTION_LABELS: Record<PhoneActionType, string> = {
  open_app: 'Open Android App',
  open_url: 'Open Web Link',
  youtube_search: 'YouTube Search',
  whatsapp_draft: 'WhatsApp Message Draft',
  open_settings: 'Open Android Settings',
};

export const COMMON_ANDROID_PACKAGES = {
  youtube: 'com.google.android.youtube',
  instagram: 'com.instagram.android',
  tiktok: 'com.zhiliaoapp.musically',
  whatsapp: 'com.whatsapp',
  x: 'com.twitter.android',
} as const;

const PACKAGE_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const PHONE_DIGITS_REGEX = /^\d{0,18}$/;

export function validatePhoneAction(
  type: string,
  target: string,
  extra = ''
): { ok: true; cleanType: PhoneActionType; cleanTarget: string; cleanExtra: string } | { ok: false; error: string } {
  const cleanTarget = target.trim().slice(0, 500);
  const cleanExtra = extra.trim().slice(0, 1000);

  if (type === 'open_app') {
    if (!PACKAGE_REGEX.test(cleanTarget)) {
      return {
        ok: false,
        error: 'Invalid Android package name (expected format like com.whatsapp or com.google.android.youtube).',
      };
    }
    return { ok: true, cleanType: 'open_app', cleanTarget, cleanExtra: '' };
  }

  if (type === 'open_url') {
    try {
      const parsed = new URL(cleanTarget);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: 'Only http:// and https:// links are allowed.' };
      }
      return { ok: true, cleanType: 'open_url', cleanTarget: parsed.toString(), cleanExtra: '' };
    } catch {
      return { ok: false, error: 'Invalid URL format.' };
    }
  }

  if (type === 'youtube_search') {
    if (!cleanTarget) {
      return { ok: false, error: 'YouTube search query cannot be empty.' };
    }
    return { ok: true, cleanType: 'youtube_search', cleanTarget: cleanTarget.slice(0, 200), cleanExtra: '' };
  }

  if (type === 'whatsapp_draft') {
    const digitsOnly = cleanTarget.replace(/[\s\-+()]/g, '');
    if (!PHONE_DIGITS_REGEX.test(digitsOnly)) {
      return { ok: false, error: 'Phone target must be digits only (or left blank to pick a contact).' };
    }
    if (!cleanExtra) {
      return { ok: false, error: 'WhatsApp draft message cannot be empty.' };
    }
    return { ok: true, cleanType: 'whatsapp_draft', cleanTarget: digitsOnly, cleanExtra };
  }

  if (type === 'open_settings') {
    const lower = cleanTarget.toLowerCase();
    if (!ALLOWED_SETTINGS_SCREENS.includes(lower as AllowedSettingsScreen)) {
      return {
        ok: false,
        error: `Settings target must be one of: ${ALLOWED_SETTINGS_SCREENS.join(', ')}.`,
      };
    }
    return { ok: true, cleanType: 'open_settings', cleanTarget: lower, cleanExtra: '' };
  }

  return { ok: false, error: `Unsupported phone action type: ${type}` };
}
