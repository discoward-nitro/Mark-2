/**
 * Server-Side Owner Authentication, Signed Sessions, True Revocation & Rate Limiting.
 *
 * Security design:
 * - Owner passcode must be >= 12 characters and is hashed with scrypt + random 16-byte salt.
 * - Supports OWNER_PASSCODE_HASH or OWNER_PASSCODE in process.env (env always takes priority).
 * - If neither env var is configured yet, allows a one-time First-Run Owner Setup that
 *   atomically hashes the passcode into memory and immediately locks the setup endpoint.
 * - Sessions are HMAC-SHA256 signed Bearer tokens tracked in a server-side session registry.
 * - Logout immediately deletes the session ID from the registry so old tokens cannot be replayed.
 * - Sliding-window IP rate limiter protects login/setup (5 tries / 15 min) and AI routes.
 */
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const MIN_PASSCODE_LENGTH = 12;
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// Signing key comes from SESSION_SECRET env var, or a fresh random 32-byte key in memory.
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

interface StoredPasscodeHash {
  salt: string;
  hashHex: string;
  source: 'env_hash' | 'env_plain' | 'first_run_setup';
}

interface ActiveSession {
  jti: string;
  createdAt: number;
  expiresAt: number;
}

const activeSessions = new Map<string, ActiveSession>();
let runtimePasscodeHash: StoredPasscodeHash | null = null;

function hashPasscodeWithSalt(passcode: string, saltHex: string): string {
  return crypto.scryptSync(passcode, saltHex, 64).toString('hex');
}

function parseScryptHashString(value: string): StoredPasscodeHash | null {
  const parts = value.trim().split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return null;
  const [, salt, hashHex] = parts;
  if (!/^[a-f0-9]{16,64}$/i.test(salt) || !/^[a-f0-9]{128}$/i.test(hashHex)) {
    return null;
  }
  return { salt, hashHex, source: 'env_hash' };
}

function resolveConfiguredPasscodeHash(): StoredPasscodeHash | null {
  const envHash = process.env.OWNER_PASSCODE_HASH?.trim();
  if (envHash) {
    const parsed = parseScryptHashString(envHash);
    if (parsed) return parsed;
  }

  const envPlain = process.env.OWNER_PASSCODE?.trim();
  if (envPlain && envPlain.length >= MIN_PASSCODE_LENGTH) {
    if (!runtimePasscodeHash || runtimePasscodeHash.source !== 'env_plain') {
      const salt = crypto.randomBytes(16).toString('hex');
      runtimePasscodeHash = {
        salt,
        hashHex: hashPasscodeWithSalt(envPlain, salt),
        source: 'env_plain',
      };
    }
    return runtimePasscodeHash;
  }

  return runtimePasscodeHash;
}

export function isOwnerConfigured(): boolean {
  return resolveConfiguredPasscodeHash() !== null;
}

export function getAuthConfigSource(): 'env' | 'first_run' | 'unconfigured' {
  const resolved = resolveConfiguredPasscodeHash();
  if (!resolved) return 'unconfigured';
  return resolved.source === 'first_run_setup' ? 'first_run' : 'env';
}

export function claimFirstRunPasscode(passcode: string): { ok: boolean; error?: string } {
  if (isOwnerConfigured()) {
    return { ok: false, error: 'Owner passcode is already configured.' };
  }
  const trimmed = passcode.trim();
  if (trimmed.length < MIN_PASSCODE_LENGTH) {
    return { ok: false, error: `Passcode must be at least ${MIN_PASSCODE_LENGTH} characters.` };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  runtimePasscodeHash = {
    salt,
    hashHex: hashPasscodeWithSalt(trimmed, salt),
    source: 'first_run_setup',
  };
  return { ok: true };
}

export function verifyOwnerPasscode(candidate: string): boolean {
  const stored = resolveConfiguredPasscodeHash();
  if (!stored) return false;
  const trimmed = candidate.trim();
  if (trimmed.length < MIN_PASSCODE_LENGTH) return false;

  const derivedHex = hashPasscodeWithSalt(trimmed, stored.salt);
  const a = Buffer.from(derivedHex, 'hex');
  const b = Buffer.from(stored.hashHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
}

export function issueSignedSession(): { token: string; expiresAt: number } {
  cleanupExpiredSessions();
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const jti = crypto.randomBytes(24).toString('base64url');
  const payload = { jti, sub: 'owner', iat: now, exp: expiresAt };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(payloadB64);

  activeSessions.set(jti, { jti, createdAt: now, expiresAt });
  return { token: `${payloadB64}.${signature}`, expiresAt };
}

export function verifySignedSession(token: string | undefined): ActiveSession | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = signPayload(payloadB64);
  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      jti?: string;
      sub?: string;
      exp?: number;
    };
    if (!parsed.jti || parsed.sub !== 'owner' || typeof parsed.exp !== 'number') {
      return null;
    }
    const record = activeSessions.get(parsed.jti);
    if (!record) return null;
    if (Date.now() > record.expiresAt) {
      activeSessions.delete(parsed.jti);
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

export function revokeSession(token: string | undefined): boolean {
  const verified = verifySignedSession(token);
  if (!verified) return false;
  return activeSessions.delete(verified.jti);
}

export function revokeAllSessions(): void {
  activeSessions.clear();
}

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [jti, session] of activeSessions.entries()) {
    if (now > session.expiresAt) {
      activeSessions.delete(jti);
    }
  }
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

export function requireOwnerSession(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const session = verifySignedSession(token);
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please sign in with your owner passcode.' });
    return;
  }
  next();
}

// --- Sliding-Window Rate Limiter ---
interface RateBucket {
  timestamps: number[];
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number; message: string }) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const bucket = buckets.get(ip) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= options.maxRequests) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: options.message, retryAfterSeconds: retryAfterSec });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(ip, bucket);
    next();
  };
}
