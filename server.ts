/**
 * SENTINEL Full-Stack Express Server (Port 3000).
 * Serves protected /api/* routes (Gemini + fallback providers + owner passcode auth)
 * alongside the Vite SPA in development or built dist/ bundle in production.
 */
import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  claimFirstRunPasscode,
  createRateLimiter,
  extractBearerToken,
  getAuthConfigSource,
  isOwnerConfigured,
  issueSignedSession,
  requireOwnerSession,
  revokeAllSessions,
  revokeSession,
  verifyOwnerPasscode,
  verifySignedSession,
} from './server/auth.ts';
import {
  extractMemoriesFromTurn,
  getAvailableModels,
  streamChatWithFallback,
} from './server/ai/providerRouter.ts';
import { PHASE_FEATURE_FLAGS } from './shared/featureFlags.ts';
import { inspectMemorySafety } from './shared/memoryGuard.ts';
import { sanitizeMoodState } from './shared/mood.ts';
import { buildSystemInstruction, type AssistantMode } from './shared/persona.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  // Trust proxy for accurate rate-limit IP detection behind Cloud Run / Render / reverse proxies
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Strict security headers (iframe-compatible: intentionally omits X-Frame-Options)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict request body size limit (64KB prevents oversized payload abuse)
  app.use(express.json({ limit: '64kb' }));

  const authRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
    message: 'Too many authentication attempts. Please wait before trying again.',
  });

  const aiRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    message: 'Rate limit reached. Please pause a moment before sending another message.',
  });

  // --- Public Auth Status & Session Routes ---
  app.get('/api/auth/status', (req, res) => {
    const token = extractBearerToken(req);
    const session = verifySignedSession(token);
    res.json({
      configured: isOwnerConfigured(),
      configSource: getAuthConfigSource(),
      authenticated: Boolean(session),
      expiresAt: session?.expiresAt ?? null,
    });
  });

  app.post('/api/auth/setup', authRateLimit, (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = claimFirstRunPasscode(passcode);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const session = issueSignedSession();
    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      configSource: getAuthConfigSource(),
    });
  });

  app.post('/api/auth/login', authRateLimit, (req, res) => {
    if (!isOwnerConfigured()) {
      res.status(409).json({ error: 'Owner passcode has not been set up yet.' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!verifyOwnerPasscode(passcode)) {
      res.status(401).json({ error: 'Incorrect passcode. Must match your 12+ character owner passcode.' });
      return;
    }
    const session = issueSignedSession();
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    revokeSession(token);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout-all', requireOwnerSession, (_req, res) => {
    revokeAllSessions();
    res.json({ ok: true });
  });

  // --- Protected Application API Routes ---
  app.get('/api/models', requireOwnerSession, (_req, res) => {
    res.json({
      models: getAvailableModels(),
      featureFlags: PHASE_FEATURE_FLAGS,
    });
  });

  app.post('/api/chat/stream', requireOwnerSession, aiRateLimit, async (req, res) => {
    const body = req.body ?? {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 8000) {
      res.status(400).json({ error: 'Message must be between 1 and 8,000 characters.' });
      return;
    }

    const preferredModel =
      typeof body.model === 'string' && body.model.length <= 100
        ? body.model.trim()
        : 'gemini-4-hydrogen';

    const rawHistory: unknown[] = Array.isArray(body.history) ? body.history : [];
    const history = rawHistory
      .slice(-24)
      .filter(
        (item: unknown): item is { role: 'user' | 'assistant'; content: string } =>
          Boolean(item) &&
          typeof item === 'object' &&
          ((item as { role?: string }).role === 'user' || (item as { role?: string }).role === 'assistant') &&
          typeof (item as { content?: string }).content === 'string'
      )
      .map((item) => ({
        role: item.role,
        content: item.content.slice(0, 8000),
      }));

    const personaInput = body.persona ?? {};
    const rawMode = personaInput.mode;
    const mode: AssistantMode =
      rawMode === 'jarvis' || rawMode === 'ultron' || rawMode === 'mix' ? rawMode : 'mix';

    const persona = {
      enabled: typeof personaInput.enabled === 'boolean' ? personaInput.enabled : true,
      mode,
      name:
        typeof personaInput.name === 'string' && personaInput.name.trim()
          ? personaInput.name.trim().slice(0, 60)
          : 'SENTINEL',
      systemPrompt:
        typeof personaInput.systemPrompt === 'string'
          ? personaInput.systemPrompt.slice(0, 4000)
          : '',
    };

    const mood = body.mood ? sanitizeMoodState(body.mood) : undefined;

    const rawMemories: unknown[] = Array.isArray(body.memories) ? body.memories : [];
    const safeMemories = rawMemories
      .slice(0, 12)
      .filter(
        (m: unknown): m is { content: string; category: string } =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as { content?: string }).content === 'string' &&
          typeof (m as { category?: string }).category === 'string'
      )
      .filter((m) => inspectMemorySafety(m.content).allowed)
      .map((m) => ({
        content: m.content.slice(0, 500),
        category: m.category.slice(0, 32),
      }));

    const systemInstruction = buildSystemInstruction(persona, safeMemories, mood);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const writeEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      for await (const event of streamChatWithFallback({
        preferredModel,
        systemInstruction,
        history,
        userMessage: message,
        signal: abortController.signal,
      })) {
        if (event.type === 'meta') {
          writeEvent('meta', {
            modelId: event.modelId,
            modelLabel: event.modelLabel,
            provider: event.provider,
            fallbackFrom: event.fallbackFrom,
          });
        } else if (event.type === 'chunk' && event.text) {
          writeEvent('chunk', { text: event.text });
        } else if (event.type === 'done') {
          writeEvent('done', { ok: true });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate a response right now.';
      writeEvent('error', { error: msg });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  app.post('/api/memories/extract', requireOwnerSession, aiRateLimit, async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message || message.length > 4000) {
      res.status(400).json({ error: 'Invalid message for memory extraction.' });
      return;
    }

    // Immediate sensitive-data guard before even sending to extractor
    const inputGuard = inspectMemorySafety(message);
    if (!inputGuard.allowed) {
      res.json({
        memories: [],
        blocked: true,
        reason: inputGuard.reason,
      });
      return;
    }

    const existing = Array.isArray(req.body?.existingMemories)
      ? req.body.existingMemories
          .filter((item: unknown): item is string => typeof item === 'string')
          .slice(0, 50)
      : [];

    const result = await extractMemoriesFromTurn(message, existing);
    res.json({
      memories: result.accepted,
      blocked: result.rejectedCount > 0,
      reason:
        result.rejectedCount > 0
          ? 'Sensitive details were detected and skipped automatically.'
          : undefined,
    });
  });

  // Explicit 501 gate for Phase 2 until enabled
  app.all('/api/research/*', requireOwnerSession, (_req, res) => {
    res.status(501).json({
      error: 'Phase 2 Web Research is currently OFF by default. It will be activated in Phase 2.',
    });
  });

  // Catch-all for unknown /api routes
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // --- Frontend Serving (Vite Dev Middleware vs Production Static) ---
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SENTINEL server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SENTINEL server:', err);
  process.exit(1);
});
