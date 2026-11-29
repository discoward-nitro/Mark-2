/**
 * Sensitive Data Guard for SENTINEL Memory Vault.
 * Runs on both the client and server to block passwords, API keys,
 * payment card numbers, government IDs, and private keys from ever
 * being saved into memory.
 */

export interface MemoryGuardResult {
  allowed: boolean;
  reason?: string;
  categoryBlocked?: 'credential' | 'api_key' | 'payment_card' | 'government_id' | 'private_key';
}

function passesLuhnCheck(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (Number.isNaN(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum > 0 && sum % 10 === 0;
}

const API_KEY_PATTERNS: RegExp[] = [
  /\bAIza[0-9A-Za-z\-_]{20,}\b/,
  /\bsk-[A-Za-z0-9\-_]{16,}\b/,
  /\bsk-proj-[A-Za-z0-9\-_]{16,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bgsk_[A-Za-z0-9]{20,}\b/,
  /\bsk-or-v1-[A-Za-z0-9]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9\-]{10,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\b(?:bearer|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|secret[_ -]?key|client[_ -]?secret)\s*[:=]\s*\S{6,}/i,
];

const PRIVATE_KEY_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
  /\b(?:seed phrase|recovery phrase|mnemonic)\s*[:=\-]/i,
];

const PASSWORD_PATTERNS: RegExp[] = [
  /\b(?:my\s+)?(?:password|passcode|passphrase|pwd|pin\s+code|atm\s+pin|login\s+pin|cvv|cvc|security\s+code)\s*(?:is|=|:|are)\s*\S+/i,
  /\b(?:password|passcode|passphrase|pin)\s*[:=]\s*\S+/i,
  /\b(?:login|account)\s+(?:with|using)\s+\S+\s*\/\s*\S+/i,
];

const GOV_ID_PATTERNS: RegExp[] = [
  /\b\d{3}-\d{2}-\d{4}\b/, // US SSN format
  /\b(?:ssn|social\s+security|passport\s*(?:no|number|#)?|driver'?s?\s*license|national\s+id|aadhaar|pan\s+card|tax\s+id|tin|ein|routing\s+number|bank\s+account|iban|swift)\s*(?:is|=|:|#)?\s*[A-Z0-9\- ]{6,}/i,
];

export function inspectMemorySafety(text: string): MemoryGuardResult {
  const value = text.trim();
  if (!value) {
    return { allowed: false, reason: 'Memory text cannot be empty.' };
  }

  for (const pattern of PRIVATE_KEY_PATTERNS) {
    if (pattern.test(value)) {
      return {
        allowed: false,
        categoryBlocked: 'private_key',
        reason: 'Blocked: private keys and recovery phrases cannot be saved to memory.',
      };
    }
  }

  for (const pattern of API_KEY_PATTERNS) {
    if (pattern.test(value)) {
      return {
        allowed: false,
        categoryBlocked: 'api_key',
        reason: 'Blocked: API keys and access tokens cannot be saved to memory.',
      };
    }
  }

  for (const pattern of PASSWORD_PATTERNS) {
    if (pattern.test(value)) {
      return {
        allowed: false,
        categoryBlocked: 'credential',
        reason: 'Blocked: passwords, passcodes, and PINs cannot be saved to memory.',
      };
    }
  }

  for (const pattern of GOV_ID_PATTERNS) {
    if (pattern.test(value)) {
      return {
        allowed: false,
        categoryBlocked: 'government_id',
        reason: 'Blocked: government IDs, passport numbers, and bank account numbers cannot be saved.',
      };
    }
  }

  // Detect credit/debit card numbers (13-19 digits, allowing spaces or dashes)
  const cardCandidates = value.match(/(?:\d[ -]*?){13,19}/g);
  if (cardCandidates) {
    for (const candidate of cardCandidates) {
      const digits = candidate.replace(/\D/g, '');
      if (digits.length >= 13 && digits.length <= 19 && passesLuhnCheck(digits)) {
        return {
          allowed: false,
          categoryBlocked: 'payment_card',
          reason: 'Blocked: payment card numbers cannot be saved to memory.',
        };
      }
    }
  }

  return { allowed: true };
}
