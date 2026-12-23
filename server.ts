/**
 * SENTINEL v2 Full-Stack Express Server (Port 3000).
 * Serves protected /api/* routes (owner passcode auth, streaming chat with Gemini function calling,
 * SSRF-protected free web research & page reader, Skills/Agents/Studio/Evolve AI helpers,
 * encrypted custom OpenAI-compatible & video providers, and optional YouTube OAuth)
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
  addCustomOpenAIProvider,
  clearTtsProvider,
  clearVideoProvider,
  configureTtsProvider,
  configureVideoProvider,
  getTtsProviderStatus,
  getVideoProviderStatus,
  invokeExternalVideoProvider,
  removeCustomOpenAIProvider,
  setFallbackOrder,
  synthesizeCustomTts,
} from './server/ai/customProviders.ts';
import {
  discoverAllProviderModels,
  extractMemoriesFromTurn,
  generateAgentDraft,
  generateEvolveProposals,
  generateFreeEmbedding,
  generateSkillDraft,
  generateStudioScript,
  getAvailableModels,
  getLastDiscoveryAt,
  getProviderDiagnostics,
  getRecommendedDefaultModelId,
  interpretHoloCommand,
  interpretIntegrationCommand,
  orchestrateMultiAgent,
  runAiLabComparison,
  runCyberCoreAnalysis,
  runDigitalTwinSimulation,
  streamChatWithFallback,
  suggestSkillFromPatterns,
  summarizeConversationEpisodic,
  summarizePublicPage,
  type ChatImageInput,
} from './server/ai/providerRouter.ts';
import {
  emitRuntimeEvent,
  getRecentRuntimeEvents,
  getRuntimeTelemetry,
  installCrashRecoveryHooks,
} from './server/core/eventBus.ts';
import {
  clearResponseCache,
  getAllCircuitStates,
  getResponseCacheStats,
  resetCircuit,
} from './server/core/runtimeResilience.ts';
import {
  createScheduledTask,
  deleteScheduledTask,
  getTickSecretStatus,
  listScheduledTasks,
  matchTriggerTasks,
  processSchedulerTick,
  rejectAwaitingTask,
  runScheduledTaskNow,
  toggleTaskPause,
  verifyTickSecret,
} from './server/core/taskScheduler.ts';
import {
  addWebhookTarget,
  deleteWebhookTarget,
  listWebhooks,
  sendSignedWebhook,
} from './server/core/webhooks.ts';
import {
  buildProviderAuthUrl,
  completeProviderOAuthCallback,
  createScheduledPost,
  deleteScheduledPost,
  disconnectIntegration,
  executeIntegrationAction,
  listAllIntegrationStatuses,
  listScheduledPosts,
} from './server/integrations/hub.ts';
import { renderOAuthResultHtml } from './server/integrations/oauthState.ts';
import { fetchGitHubRepoZip } from './server/research/githubFetch.ts';
import { assertSafePublicUrl } from './server/research/ssrfGuard.ts';
import { readPublicWebpage } from './server/research/webResearch.ts';
import {
  createYouTubeAuthUrl,
  disconnectYouTube,
  getYouTubeStatus,
  handleYouTubeCallback,
  uploadVideoToYouTube,
} from './server/youtube.ts';
import { PHASE_FEATURE_FLAGS } from './shared/featureFlags.ts';
import { DEFAULT_HOLO_SCENE, parseLocalHoloCommand, sanitizeHoloConfig } from './shared/holoScene.ts';
import type { IntegrationProviderId } from './shared/integrations.ts';
import { BASE_MARK2_CAPABILITIES, type Mark2CapabilityEntry } from './shared/mark2.ts';
import { inspectMemorySafety } from './shared/memoryGuard.ts';
import { sanitizeMoodState } from './shared/mood.ts';
import { sanitizeCharacterProfile, type CharacterProfile } from './shared/characters.ts';
import { buildSystemInstruction, type AssistantMode } from './shared/persona.ts';
import {
  DEFAULT_LIMIT_PROOF_CONFIG,
  sanitizePolicyMap,
  type LimitProofConfig,
} from './shared/policy.ts';
import { ALL_TOOL_NAMES, type NoteItem, type ReminderItem, type ToolName } from './shared/tools.ts';

installCrashRecoveryHooks();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const VALID_TOOL_SET = new Set<string>(ALL_TOOL_NAMES);
const VALID_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

async function startServer() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Strict security headers (iframe-compatible)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Larger JSON body ONLY for owner-approved YouTube upload (50mb) and Vision chat images (6mb)
  app.use('/api/youtube/upload', express.json({ limit: '50mb' }));
  app.use('/api/chat/stream', express.json({ limit: '6mb' }));
  // Default strict 128KB request body size limit across all other API routes
  app.use(express.json({ limit: '128kb' }));

  const authRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 5,
    message: 'Too many authentication attempts. Please wait before trying again.',
  });

  const aiRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 30,
    message: 'Rate limit reached. Please pause a moment before sending another request.',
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

  // --- Models, Provider List-Models Discovery, Custom Providers & Video Provider Routes ---
  app.get('/api/models', requireOwnerSession, async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    if (forceRefresh || getLastDiscoveryAt() === 0) {
      await discoverAllProviderModels();
    }
    res.json({
      models: getAvailableModels(),
      providers: getProviderDiagnostics(),
      recommendedDefaultModelId: getRecommendedDefaultModelId(),
      lastDiscoveryAt: getLastDiscoveryAt(),
      videoProvider: getVideoProviderStatus(),
      ttsProvider: getTtsProviderStatus(),
      featureFlags: PHASE_FEATURE_FLAGS,
    });
  });

  app.post('/api/providers', requireOwnerSession, async (req, res) => {
    const { name, baseUrl, apiKey, model } = req.body ?? {};
    const result = await addCustomOpenAIProvider({
      name: typeof name === 'string' ? name : '',
      baseUrl: typeof baseUrl === 'string' ? baseUrl : '',
      apiKey: typeof apiKey === 'string' ? apiKey : '',
      model: typeof model === 'string' ? model : '',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    await discoverAllProviderModels();
    res.status(201).json({
      models: getAvailableModels(),
      providers: getProviderDiagnostics(),
      recommendedDefaultModelId: getRecommendedDefaultModelId(),
      lastDiscoveryAt: getLastDiscoveryAt(),
    });
  });

  app.delete('/api/providers/:id', requireOwnerSession, async (req, res) => {
    const id = String(req.params.id || '');
    const removed = removeCustomOpenAIProvider(id);
    if (!removed) {
      res.status(404).json({ error: 'Custom provider not found.' });
      return;
    }
    await discoverAllProviderModels();
    res.json({
      models: getAvailableModels(),
      providers: getProviderDiagnostics(),
      recommendedDefaultModelId: getRecommendedDefaultModelId(),
      lastDiscoveryAt: getLastDiscoveryAt(),
    });
  });

  app.put('/api/providers/order', requireOwnerSession, (req, res) => {
    const order = Array.isArray(req.body?.order) ? req.body.order : [];
    setFallbackOrder(order);
    res.json({
      models: getAvailableModels(),
      providers: getProviderDiagnostics(),
      recommendedDefaultModelId: getRecommendedDefaultModelId(),
      lastDiscoveryAt: getLastDiscoveryAt(),
    });
  });

  app.post('/api/providers/video', requireOwnerSession, async (req, res) => {
    const { name, baseUrl, apiKey, model } = req.body ?? {};
    const result = await configureVideoProvider({
      name: typeof name === 'string' ? name : '',
      baseUrl: typeof baseUrl === 'string' ? baseUrl : '',
      apiKey: typeof apiKey === 'string' ? apiKey : '',
      model: typeof model === 'string' ? model : '',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ videoProvider: result.status });
  });

  app.delete('/api/providers/video', requireOwnerSession, (_req, res) => {
    clearVideoProvider();
    res.json({ videoProvider: getVideoProviderStatus() });
  });

  app.post('/api/studio/video-provider/generate', requireOwnerSession, aiRateLimit, async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt || prompt.length > 1000) {
      res.status(400).json({ error: 'Prompt must be between 1 and 1,000 characters.' });
      return;
    }
    const result = await invokeExternalVideoProvider(prompt);
    res.status(result.ok ? 200 : 400).json(result);
  });

  // --- Part 2A: Optional Custom TTS Provider Routes ---
  app.get('/api/providers/tts', requireOwnerSession, (_req, res) => {
    res.json({ ttsProvider: getTtsProviderStatus() });
  });

  app.post('/api/providers/tts', requireOwnerSession, async (req, res) => {
    const { name, baseUrl, apiKey, model, voice } = req.body ?? {};
    const result = await configureTtsProvider({
      name: typeof name === 'string' ? name : '',
      baseUrl: typeof baseUrl === 'string' ? baseUrl : '',
      apiKey: typeof apiKey === 'string' ? apiKey : '',
      model: typeof model === 'string' ? model : '',
      voice: typeof voice === 'string' ? voice : '',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ttsProvider: result.status });
  });

  app.delete('/api/providers/tts', requireOwnerSession, (_req, res) => {
    clearTtsProvider();
    res.json({ ttsProvider: getTtsProviderStatus() });
  });

  app.post('/api/tts/speak', requireOwnerSession, aiRateLimit, async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 1500) {
      res.status(400).json({ error: 'Text must be between 1 and 1,500 characters.' });
      return;
    }
    const voiceOverride = typeof req.body?.voice === 'string' ? req.body.voice.trim() : undefined;
    const speed = typeof req.body?.speed === 'number' ? req.body.speed : undefined;

    const result = await synthesizeCustomTts({ text, voiceOverride, speed });
    if (!result.ok) {
      res.status(result.statusCode || 502).json({
        error: result.error,
        ttsProvider: getTtsProviderStatus(),
      });
      return;
    }

    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Sentinel-TTS-Usage', String(result.usageCount));
    res.send(result.audioBuffer);
  });

  // --- Part 2B: SSRF-Protected Public GitHub Repo ZIP Fetcher ---
  app.post('/api/skills/fetch-github', requireOwnerSession, aiRateLimit, async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url || url.length > 400) {
      res.status(400).json({ error: 'Enter a public GitHub repository URL (e.g. https://github.com/owner/repo).' });
      return;
    }
    const fetched = await fetchGitHubRepoZip(url);
    if (!fetched.ok) {
      res.status(fetched.statusCode || 400).json({ error: fetched.error });
      return;
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Repo-Label', encodeURIComponent(fetched.repoLabel));
    res.setHeader('X-Canonical-Url', encodeURIComponent(fetched.canonicalUrl));
    if (fetched.subPath) {
      res.setHeader('X-Sub-Path', encodeURIComponent(fetched.subPath));
    }
    res.send(fetched.zipBuffer);
  });

  // --- Streaming Chat with Function Calling, Skills & Custom Agents ---
  app.post('/api/chat/stream', requireOwnerSession, aiRateLimit, async (req, res) => {
    const body = req.body ?? {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 8000) {
      res.status(400).json({ error: 'Message must be between 1 and 8,000 characters.' });
      return;
    }

    const requestedModel =
      typeof body.model === 'string' && body.model.length <= 140 ? body.model.trim() : '';
    const preferredModel =
      requestedModel && requestedModel !== 'gemini-4-hydrogen'
        ? requestedModel
        : getRecommendedDefaultModelId();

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
      matureMode: Boolean(personaInput.matureMode),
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

    const rawSkills: unknown[] = Array.isArray(body.activeSkills) ? body.activeSkills : [];
    const matchedSkills = rawSkills
      .slice(0, 3)
      .filter(
        (s: unknown): s is { name: string; instructions: string } =>
          Boolean(s) &&
          typeof s === 'object' &&
          typeof (s as { name?: string }).name === 'string' &&
          typeof (s as { instructions?: string }).instructions === 'string'
      )
      .map((s) => ({
        name: s.name.slice(0, 80),
        instructions: s.instructions.slice(0, 2000),
      }));

    const rawAgent = body.activeAgent;
    const activeAgent =
      rawAgent && typeof rawAgent === 'object' && typeof rawAgent.name === 'string' && typeof rawAgent.personality === 'string'
        ? {
            name: String(rawAgent.name).slice(0, 60),
            personality: String(rawAgent.personality).slice(0, 2500),
            rules: typeof rawAgent.rules === 'string' ? rawAgent.rules.slice(0, 2000) : '',
          }
        : null;

    const allowedToolsBase: ToolName[] = Array.isArray(body.allowedTools)
      ? (body.allowedTools as unknown[]).filter(
          (t): t is ToolName => typeof t === 'string' && VALID_TOOL_SET.has(t)
        )
      : [...ALL_TOOL_NAMES];

    // Wave C Policy Engine: remove any tools explicitly set to 'deny'
    const policy = sanitizePolicyMap(body.policy);
    const allowedTools = allowedToolsBase.filter((tool) => policy[tool] !== 'deny');

    // Wave C Vision: validate optional uploaded image (PNG/JPEG/WebP, <= 4MB base64)
    let imageInput: ChatImageInput | null = null;
    if (
      policy.vision_upload !== 'deny' &&
      body.image &&
      typeof body.image === 'object' &&
      typeof body.image.mimeType === 'string' &&
      VALID_IMAGE_MIMES.has(body.image.mimeType) &&
      typeof body.image.base64 === 'string' &&
      body.image.base64.length > 0 &&
      body.image.base64.length <= 5_500_000
    ) {
      imageInput = {
        mimeType: body.image.mimeType as ChatImageInput['mimeType'],
        base64: body.image.base64,
      };
    }

    // Wave B RAG: validated Knowledge Base snippets
    const rawKb: unknown[] = Array.isArray(body.knowledgeSnippets) ? body.knowledgeSnippets : [];
    const knowledgeSnippets = rawKb
      .slice(0, 5)
      .filter(
        (k: unknown): k is { title: string; snippet: string; source?: string } =>
          Boolean(k) &&
          typeof k === 'object' &&
          typeof (k as { title?: string }).title === 'string' &&
          typeof (k as { snippet?: string }).snippet === 'string'
      )
      .map((k) => ({
        title: k.title.slice(0, 100),
        snippet: k.snippet.slice(0, 650),
        source: typeof k.source === 'string' ? k.source.slice(0, 120) : undefined,
      }));

    // Wave C Limit-Proof Mode configuration
    const lpRaw = body.limitProof && typeof body.limitProof === 'object' ? body.limitProof : {};
    const limitProof: LimitProofConfig = {
      enabled: typeof lpRaw.enabled === 'boolean' ? lpRaw.enabled : DEFAULT_LIMIT_PROOF_CONFIG.enabled,
      responseCacheEnabled:
        typeof lpRaw.responseCacheEnabled === 'boolean'
          ? lpRaw.responseCacheEnabled
          : DEFAULT_LIMIT_PROOF_CONFIG.responseCacheEnabled,
      autoContextTrim:
        typeof lpRaw.autoContextTrim === 'boolean'
          ? lpRaw.autoContextTrim
          : DEFAULT_LIMIT_PROOF_CONFIG.autoContextTrim,
      lightModelForSimpleQueries:
        typeof lpRaw.lightModelForSimpleQueries === 'boolean'
          ? lpRaw.lightModelForSimpleQueries
          : DEFAULT_LIMIT_PROOF_CONFIG.lightModelForSimpleQueries,
      localBrainFallback:
        typeof lpRaw.localBrainFallback === 'boolean'
          ? lpRaw.localBrainFallback
          : DEFAULT_LIMIT_PROOF_CONFIG.localBrainFallback,
    };

    const notes: NoteItem[] = Array.isArray(body.notes)
      ? (body.notes as unknown[])
          .slice(0, 30)
          .filter((n): n is NoteItem => Boolean(n) && typeof n === 'object' && typeof (n as NoteItem).id === 'string')
      : [];

    const reminders: ReminderItem[] = Array.isArray(body.reminders)
      ? (body.reminders as unknown[])
          .slice(0, 30)
          .filter((r): r is ReminderItem => Boolean(r) && typeof r === 'object' && typeof (r as ReminderItem).id === 'string')
      : [];

    // Wave A: Match any keyword trigger tasks non-blockingly
    const triggeredTasks = matchTriggerTasks(message);

    const activeCharacters: CharacterProfile[] = Array.isArray(body.activeCharacters)
      ? body.activeCharacters
          .slice(0, 3)
          .map((c: unknown) => sanitizeCharacterProfile(c))
          .filter((c: CharacterProfile | null): c is CharacterProfile => c !== null)
      : [];

    const systemInstruction = buildSystemInstruction(
      persona,
      safeMemories,
      mood,
      matchedSkills,
      activeAgent,
      knowledgeSnippets,
      activeCharacters
    );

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
        image: imageInput,
        notes,
        reminders,
        memories: safeMemories,
        knowledgeSnippets,
        allowedTools,
        limitProof,
        cacheMeta: {
          mode: persona.mode,
          personaEnabled: persona.enabled,
          agentName: activeAgent?.name ?? null,
          skillsKey: matchedSkills.map((s) => s.name).sort().join(','),
        },
        signal: abortController.signal,
      })) {
        if (event.type === 'meta') {
          writeEvent('meta', {
            modelId: event.modelId,
            modelLabel: event.modelLabel,
            provider: event.provider,
            fallbackFrom: event.fallbackFrom,
            cachedReply: event.cachedReply,
            localFallback: event.localFallback,
            skillsUsed: matchedSkills.map((s) => s.name),
            triggeredTaskTitles: triggeredTasks.map((t) => t.title),
          });
        } else if (event.type === 'plan') {
          writeEvent('plan', { steps: event.steps });
        } else if (event.type === 'tool_call') {
          writeEvent('tool_call', {
            id: event.id,
            name: event.name,
            args: event.args,
          });
        } else if (event.type === 'tool_result') {
          writeEvent('tool_result', {
            id: event.id,
            name: event.name,
            ok: event.ok,
            summary: event.summary,
            sources: event.sources,
            stateMutation: event.stateMutation,
            proposedAction: event.proposedAction,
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

  // --- Memory Extraction ---
  app.post('/api/memories/extract', requireOwnerSession, aiRateLimit, async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message || message.length > 4000) {
      res.status(400).json({ error: 'Invalid message for memory extraction.' });
      return;
    }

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

  // --- Step 8: Public Page Reader (SSRF Protected) ---
  app.post('/api/research/read-page', requireOwnerSession, aiRateLimit, async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url || url.length > 1000) {
      res.status(400).json({ error: 'Please paste a valid public http:// or https:// URL.' });
      return;
    }

    const page = await readPublicWebpage(url);
    if (!page.ok) {
      res.status(400).json({ error: page.error || 'Could not read that webpage.' });
      return;
    }

    try {
      const summaryData = await summarizePublicPage(page.url, page.title, page.text);
      res.json({
        url: page.url,
        title: page.title,
        summary: summaryData.summary,
        keyPoints: summaryData.keyPoints,
        excerpt: page.text.slice(0, 1400),
      });
    } catch {
      // Offline / quota fallback: return clean excerpt directly
      res.json({
        url: page.url,
        title: page.title,
        summary: 'Page loaded cleanly. Showing the readable text excerpt below.',
        keyPoints: [],
        excerpt: page.text.slice(0, 2000),
      });
    }
  });

  // --- Step 3: Skill Generator ---
  app.post('/api/skills/generate', requireOwnerSession, aiRateLimit, async (req, res) => {
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (!description || description.length > 1500) {
      res.status(400).json({ error: 'Describe the skill in 5 to 1,500 characters.' });
      return;
    }
    try {
      const draft = await generateSkillDraft(description);
      res.json({ draft });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Could not draft skill.' });
    }
  });

  // --- Step 4: Agent Forge Generator ---
  app.post('/api/agents/generate', requireOwnerSession, aiRateLimit, async (req, res) => {
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (!description || description.length > 1500) {
      res.status(400).json({ error: 'Describe the assistant in 5 to 1,500 characters.' });
      return;
    }
    const availableSkills = Array.isArray(req.body?.availableSkills)
      ? (req.body.availableSkills as unknown[])
          .slice(0, 20)
          .filter(
            (s): s is { id: string; name: string } =>
              Boolean(s) &&
              typeof s === 'object' &&
              typeof (s as { id?: string }).id === 'string' &&
              typeof (s as { name?: string }).name === 'string'
          )
      : [];
    try {
      const draft = await generateAgentDraft(description, availableSkills);
      res.json({ draft });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Could not forge agent.' });
    }
  });

  // --- Step 5a: Creator Studio Script Generator ---
  app.post('/api/studio/script', requireOwnerSession, aiRateLimit, async (req, res) => {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    const platform = typeof req.body?.platform === 'string' ? req.body.platform.trim() : 'YouTube Shorts';
    const durationSec = Number(req.body?.durationSec) || 60;
    const tone = typeof req.body?.tone === 'string' ? req.body.tone.trim() : 'Energetic and clear';
    if (!topic || topic.length > 800) {
      res.status(400).json({ error: 'Enter a topic between 1 and 800 characters.' });
      return;
    }
    try {
      const result = await generateStudioScript({ topic, platform, durationSec, tone });
      res.json({ script: result });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Could not generate script.' });
    }
  });

  // --- Step 10: Evolve Self-Improvement Suggestions ---
  app.post('/api/evolve/suggest', requireOwnerSession, aiRateLimit, async (req, res) => {
    const focus = typeof req.body?.focus === 'string' ? req.body.focus.trim().slice(0, 300) : '';
    try {
      const proposals = await generateEvolveProposals(focus);
      res.json({ proposals });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Could not generate suggestions.' });
    }
  });

  // --- Step 6: Optional Official YouTube OAuth Routes ---
  app.get('/api/youtube/status', requireOwnerSession, (_req, res) => {
    res.json(getYouTubeStatus());
  });

  app.get('/api/youtube/auth-url', requireOwnerSession, (_req, res) => {
    const result = createYouTubeAuthUrl();
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ url: result.url });
  });

  app.get(['/api/youtube/callback', '/api/youtube/callback/'], async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const result = code && state ? await handleYouTubeCallback(code, state) : { ok: false, error: 'Missing code or state.' };

    const safeMessage = result.ok
      ? 'YouTube connected! You can close this window.'
      : result.error || 'Could not complete YouTube OAuth.';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html>
  <body style="background:#05080F;color:#E1F5FE;font-family:system-ui,sans-serif;padding:24px;text-align:center;">
    <p>${safeMessage.replace(/[<>&"]/g, '')}</p>
    <script>
      if (window.opener) {
        window.opener.postMessage({ type: 'YOUTUBE_OAUTH_RESULT', ok: ${result.ok ? 'true' : 'false'} }, '*');
        setTimeout(() => window.close(), 600);
      }
    </script>
  </body>
</html>`);
  });

  app.post('/api/youtube/disconnect', requireOwnerSession, (_req, res) => {
    disconnectYouTube();
    res.json(getYouTubeStatus());
  });

  app.post('/api/youtube/upload', requireOwnerSession, aiRateLimit, async (req, res) => {
    const { title, description, tags, privacyStatus, videoBase64, mimeType, approved } = req.body ?? {};
    if (approved !== true) {
      res.status(403).json({ error: 'Explicit user approval is required before uploading to YouTube.' });
      return;
    }
    if (typeof videoBase64 !== 'string' || !videoBase64) {
      res.status(400).json({ error: 'No video file data provided.' });
      return;
    }
    const privacy =
      privacyStatus === 'public' || privacyStatus === 'unlisted' || privacyStatus === 'private'
        ? privacyStatus
        : 'private';

    const result = await uploadVideoToYouTube({
      title: typeof title === 'string' ? title : 'SENTINEL Video',
      description: typeof description === 'string' ? description : '',
      tags: Array.isArray(tags) ? tags.filter((t: unknown): t is string => typeof t === 'string') : [],
      privacyStatus: privacy,
      videoBase64,
      mimeType: typeof mimeType === 'string' ? mimeType : 'video/webm',
    });

    res.status(result.ok ? 200 : 400).json(result);
  });

  // --- WAVE A: External Wakeup (/api/tick) & Task Queue / Scheduler Routes ---
  const handleTickRoute = (req: express.Request, res: express.Response) => {
    const headerSecret =
      typeof req.headers['x-tick-secret'] === 'string' ? req.headers['x-tick-secret'].trim() : '';
    const querySecret = typeof req.query.secret === 'string' ? req.query.secret.trim() : '';
    const bearer = extractBearerToken(req);

    const isOwner = Boolean(verifySignedSession(bearer));
    const isValidTick = verifyTickSecret(headerSecret || querySecret);

    if (!isOwner && !isValidTick) {
      res.status(401).json({
        error: 'Unauthorized tick. Provide owner session Bearer token or valid X-Tick-Secret header.',
      });
      return;
    }

    const result = processSchedulerTick();
    res.json({ ok: true, ...result });
  };

  app.post('/api/tick', aiRateLimit, handleTickRoute);
  app.get('/api/tick', aiRateLimit, handleTickRoute);

  app.get('/api/tasks', requireOwnerSession, (_req, res) => {
    res.json({
      tasks: listScheduledTasks(),
      tick: getTickSecretStatus(),
    });
  });

  app.post('/api/tasks', requireOwnerSession, (req, res) => {
    const body = req.body ?? {};
    const created = createScheduledTask({
      title: typeof body.title === 'string' ? body.title : '',
      instruction: typeof body.instruction === 'string' ? body.instruction : '',
      scheduleType: body.scheduleType,
      delayMinutes: body.delayMinutes,
      intervalMinutes: body.intervalMinutes,
      triggerPattern: typeof body.triggerPattern === 'string' ? body.triggerPattern : '',
      requiresApproval: Boolean(body.requiresApproval),
    });
    if (!created.ok) {
      res.status(400).json({ error: created.error });
      return;
    }
    res.status(201).json({ task: created.task, tasks: listScheduledTasks() });
  });

  app.post('/api/tasks/:id/run', requireOwnerSession, (req, res) => {
    const task = runScheduledTaskNow(String(req.params.id || ''), false);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task, tasks: listScheduledTasks() });
  });

  app.post('/api/tasks/:id/approve', requireOwnerSession, (req, res) => {
    const task = runScheduledTaskNow(String(req.params.id || ''), true);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task, tasks: listScheduledTasks() });
  });

  app.post('/api/tasks/:id/reject', requireOwnerSession, (req, res) => {
    const task = rejectAwaitingTask(String(req.params.id || ''));
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task, tasks: listScheduledTasks() });
  });

  app.post('/api/tasks/:id/toggle', requireOwnerSession, (req, res) => {
    const task = toggleTaskPause(String(req.params.id || ''));
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task, tasks: listScheduledTasks() });
  });

  app.delete('/api/tasks/:id', requireOwnerSession, (req, res) => {
    const removed = deleteScheduledTask(String(req.params.id || ''));
    if (!removed) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ tasks: listScheduledTasks() });
  });

  // --- WAVE B: Free Embeddings & Episodic Chat Summary ---
  app.post('/api/embeddings', requireOwnerSession, aiRateLimit, async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for embedding.' });
      return;
    }
    const embedding = await generateFreeEmbedding(text);
    res.json({
      embedding,
      fallback: embedding ? 'gemini' : 'bm25',
    });
  });

  app.post('/api/memories/summarize-chat', requireOwnerSession, aiRateLimit, async (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title : 'Conversation';
    const transcript = typeof req.body?.transcript === 'string' ? req.body.transcript : '';
    if (!transcript.trim()) {
      res.status(400).json({ error: 'Transcript is empty.' });
      return;
    }
    const result = await summarizeConversationEpisodic(title, transcript);
    res.json(result);
  });

  // --- WAVE C: Multi-Agent Supervisor & Skill Suggestions ---
  app.post('/api/agents/orchestrate', requireOwnerSession, aiRateLimit, async (req, res) => {
    const body = req.body ?? {};
    const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
    if (!goal || goal.length > 1500) {
      res.status(400).json({ error: 'Goal must be between 1 and 1,500 characters.' });
      return;
    }

    const rawAgents: unknown[] = Array.isArray(body.agents) ? body.agents : [];
    const agents = rawAgents
      .slice(0, 3)
      .filter(
        (a): a is { name: string; tagline: string; personality: string; rules: string } =>
          Boolean(a) && typeof a === 'object' && typeof (a as { name?: string }).name === 'string'
      )
      .map((a) => ({
        name: String(a.name).slice(0, 60),
        tagline: typeof a.tagline === 'string' ? a.tagline.slice(0, 120) : '',
        personality: typeof a.personality === 'string' ? a.personality.slice(0, 500) : '',
        rules: typeof a.rules === 'string' ? a.rules.slice(0, 400) : '',
      }));

    const personaInput = body.persona ?? {};
    const mode: AssistantMode =
      personaInput.mode === 'jarvis' || personaInput.mode === 'ultron' || personaInput.mode === 'mix'
        ? personaInput.mode
        : 'mix';
    const sentinelSystemInstruction = buildSystemInstruction(
      {
        enabled: typeof personaInput.enabled === 'boolean' ? personaInput.enabled : true,
        mode,
        name: typeof personaInput.name === 'string' ? personaInput.name.slice(0, 60) : 'SENTINEL',
        systemPrompt:
          typeof personaInput.systemPrompt === 'string'
            ? personaInput.systemPrompt.slice(0, 3000)
            : '',
      },
      []
    );

    try {
      const report = await orchestrateMultiAgent({ goal, agents, sentinelSystemInstruction });
      emitRuntimeEvent('chat', `Multi-Agent Supervisor completed (${report.delegations.length} delegations, depth=${report.depthUsed}).`);
      res.json({ report });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Multi-agent orchestration failed.' });
    }
  });

  app.post('/api/skills/suggest', requireOwnerSession, aiRateLimit, async (req, res) => {
    const recentMessages = Array.isArray(req.body?.recentMessages)
      ? (req.body.recentMessages as unknown[])
          .filter((m): m is string => typeof m === 'string')
          .slice(0, 15)
      : [];
    const existingSkills = Array.isArray(req.body?.existingSkills)
      ? (req.body.existingSkills as unknown[])
          .filter((s): s is string => typeof s === 'string')
          .slice(0, 30)
      : [];
    try {
      const suggestion = await suggestSkillFromPatterns(recentMessages, existingSkills);
      res.json({ suggestion });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Could not analyze patterns.' });
    }
  });

  // --- WAVE D: Signed Outbound Webhooks & System Health / Monitoring ---
  app.get('/api/webhooks', requireOwnerSession, (_req, res) => {
    res.json({ webhooks: listWebhooks() });
  });

  app.post('/api/webhooks', requireOwnerSession, async (req, res) => {
    const { name, url, secret } = req.body ?? {};
    const result = await addWebhookTarget({
      name: typeof name === 'string' ? name : '',
      url: typeof url === 'string' ? url : '',
      secret: typeof secret === 'string' ? secret : '',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ webhooks: result.webhooks });
  });

  app.delete('/api/webhooks/:id', requireOwnerSession, (req, res) => {
    const removed = deleteWebhookTarget(String(req.params.id || ''));
    if (!removed) {
      res.status(404).json({ error: 'Webhook not found.' });
      return;
    }
    res.json({ webhooks: listWebhooks() });
  });

  app.post('/api/webhooks/:id/send', requireOwnerSession, aiRateLimit, async (req, res) => {
    if (req.body?.approved !== true) {
      res.status(403).json({ error: 'Explicit user approval is required before sending any outbound webhook.' });
      return;
    }
    const eventName = typeof req.body?.event === 'string' ? req.body.event : 'sentinel.manual_ping';
    const payloadData =
      req.body?.data && typeof req.body.data === 'object'
        ? (req.body.data as Record<string, unknown>)
        : { message: 'Approved ping from SENTINEL' };
    const result = await sendSignedWebhook(String(req.params.id || ''), eventName, payloadData);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.get('/api/system/health', requireOwnerSession, (_req, res) => {
    res.json({
      telemetry: getRuntimeTelemetry(),
      cache: getResponseCacheStats(),
      circuits: getAllCircuitStates(),
      tick: getTickSecretStatus(),
      events: getRecentRuntimeEvents(40),
    });
  });

  app.post('/api/system/cache/clear', requireOwnerSession, (_req, res) => {
    clearResponseCache();
    emitRuntimeEvent('system', 'Owner cleared server LRU response cache.');
    res.json({ ok: true, cache: getResponseCacheStats() });
  });

  app.post('/api/system/circuits/reset', requireOwnerSession, (req, res) => {
    const providerId = typeof req.body?.providerId === 'string' ? req.body.providerId : '';
    if (providerId) {
      resetCircuit(providerId);
    } else {
      for (const c of getAllCircuitStates()) {
        resetCircuit(c.providerId);
      }
    }
    emitRuntimeEvent('system', 'Owner reset circuit breakers.');
    res.json({ ok: true, circuits: getAllCircuitStates() });
  });

  // --- MARK-2: Master Control Protocol, CyberCore (Authorized Only), Digital Twin & AI Lab ---
  app.get('/api/mark2/capabilities', requireOwnerSession, async (req, res) => {
    if (req.query.refresh === '1' || getLastDiscoveryAt() === 0) {
      await discoverAllProviderModels().catch(() => undefined);
    }
    const providers = getProviderDiagnostics();
    const models = getAvailableModels();
    const video = getVideoProviderStatus();
    const tts = getTtsProviderStatus();
    const youtube = getYouTubeStatus();
    const telemetry = getRuntimeTelemetry();
    const circuits = getAllCircuitStates();
    const workingProviders = providers.filter((p) => p.status === 'ok').length;
    const anyAiReady = workingProviders > 0 && models.some((m) => m.available);

    const capabilities: Mark2CapabilityEntry[] = BASE_MARK2_CAPABILITIES.map((cap) => {
      if (cap.id === 'intel_research') {
        return {
          ...cap,
          state: anyAiReady ? 'available' : 'unavailable',
          engine: anyAiReady
            ? `${workingProviders} live AI provider(s) + DuckDuckGo/Wikipedia`
            : 'No live AI provider verified (check Settings > Models)',
        };
      }
      if (cap.id === 'video_gen') {
        return video.configured
          ? {
              ...cap,
              state: 'available',
              engine: `Canvas Maker (free) + BYO Video API (${video.name || 'configured'})`,
              requirementNote: 'External video API uses your configured BYO endpoint.',
            }
          : cap;
      }
      if (cap.id === 'audio_voice') {
        return tts.configured
          ? {
              ...cap,
              state: 'available',
              engine: `Voice Studio + Web Speech + Custom TTS (${tts.name || 'configured'})`,
            }
          : cap;
      }
      if (cap.id === 'digital_ops') {
        return {
          ...cap,
          engine: `/api/tick + ${listWebhooks().length} Webhook(s) + YouTube: ${youtube.connected ? 'connected' : youtube.configured ? 'ready' : 'not set'}`,
        };
      }
      if (cap.id === 'digital_twin' && !anyAiReady) {
        return { ...cap, state: 'unavailable', requirementNote: 'Needs a live AI provider configured in Settings > Models.' };
      }
      return cap;
    });

    res.json({
      inspectedAt: Date.now(),
      capabilities,
      summary: {
        implemented: capabilities.filter((c) => c.state === 'implemented').length,
        available: capabilities.filter((c) => c.state === 'available').length,
        experimental: capabilities.filter((c) => c.state === 'experimental').length,
        unavailable: capabilities.filter((c) => c.state === 'unavailable').length,
        total: capabilities.length,
      },
      runtime: {
        workingProviders,
        totalModels: models.length,
        openCircuits: circuits.filter((c) => c.state !== 'closed').length,
        youtubeConnected: youtube.connected,
        videoApiConfigured: video.configured,
        customTtsConfigured: tts.configured,
        webhooksCount: listWebhooks().length,
        scheduledTasksCount: listScheduledTasks().length,
        telemetry,
      },
    });
  });

  app.post('/api/mark2/digital-twin', requireOwnerSession, aiRateLimit, async (req, res) => {
    const proposal = typeof req.body?.proposal === 'string' ? req.body.proposal.trim() : '';
    const context = typeof req.body?.context === 'string' ? req.body.context.trim() : '';
    const constraints = typeof req.body?.constraints === 'string' ? req.body.constraints.trim() : '';
    if (!proposal || proposal.length > 2000) {
      res.status(400).json({ error: 'Proposal must be between 1 and 2,000 characters.' });
      return;
    }
    try {
      const sim = await runDigitalTwinSimulation({ proposal, context, constraints });
      emitRuntimeEvent('system', 'Digital Twin simulation completed.');
      res.json({ simulation: sim });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Digital Twin simulation failed.' });
    }
  });

  app.post('/api/mark2/cybercore', requireOwnerSession, aiRateLimit, async (req, res) => {
    if (req.body?.authorizedTargetConfirmed !== true) {
      res.status(403).json({
        error: 'Authorization confirmation required. Confirm you own or have explicit permission to assess this target.',
      });
      return;
    }
    const mode = typeof req.body?.mode === 'string' ? req.body.mode : '';

    if (mode === 'passive_headers') {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawUrl || rawUrl.length > 500) {
        res.status(400).json({ error: 'Enter a valid public https:// or http:// URL.' });
        return;
      }

      let currentUrl = rawUrl;
      let response: Response | null = null;
      for (let hop = 0; hop <= 2; hop += 1) {
        const safety = await assertSafePublicUrl(currentUrl);
        if (!safety.safe || !safety.normalizedUrl) {
          res.status(400).json({ error: safety.reason || 'URL blocked by SSRF safety guard.' });
          return;
        }
        currentUrl = safety.normalizedUrl;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const resp = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: { 'User-Agent': 'SENTINEL-CyberCore-PassiveCheck/2.0' },
          });
          await resp.body?.cancel().catch(() => undefined);
          if (resp.status >= 300 && resp.status < 400) {
            const loc = resp.headers.get('location');
            if (!loc || hop === 2) {
              response = resp;
              break;
            }
            currentUrl = new URL(loc, currentUrl).toString();
            continue;
          }
          response = resp;
          break;
        } catch (err) {
          res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach target URL.' });
          return;
        } finally {
          clearTimeout(timer);
        }
      }

      if (!response) {
        res.status(502).json({ error: 'No HTTP response received.' });
        return;
      }

      const h = response.headers;
      const isHttps = currentUrl.startsWith('https://');
      const hsts = h.get('strict-transport-security') || '';
      const csp = h.get('content-security-policy') || '';
      const xcto = h.get('x-content-type-options') || '';
      const xfo = h.get('x-frame-options') || '';
      const rp = h.get('referrer-policy') || '';
      const pp = h.get('permissions-policy') || '';
      const serverBanner = h.get('server') || h.get('x-powered-by') || null;

      const checks: Array<{
        header: string;
        present: boolean;
        value: string;
        status: 'pass' | 'warn' | 'fail';
        guidance: string;
      }> = [
        {
          header: 'HTTPS Transport',
          present: isHttps,
          value: isHttps ? 'Enabled' : 'Plain HTTP',
          status: isHttps ? 'pass' : 'fail',
          guidance: isHttps ? 'Encrypted transport active.' : 'Redirect all HTTP traffic to HTTPS.',
        },
        {
          header: 'Strict-Transport-Security',
          present: Boolean(hsts),
          value: hsts.slice(0, 120) || 'Missing',
          status: hsts ? 'pass' : isHttps ? 'warn' : 'fail',
          guidance: hsts ? 'HSTS instructs browsers to enforce HTTPS.' : 'Add max-age=31536000; includeSubDomains.',
        },
        {
          header: 'Content-Security-Policy',
          present: Boolean(csp),
          value: csp ? `${csp.slice(0, 90)}${csp.length > 90 ? '…' : ''}` : 'Missing',
          status: csp ? 'pass' : 'warn',
          guidance: csp ? 'CSP helps mitigate XSS and injection risks.' : 'Define a restrictive Content-Security-Policy.',
        },
        {
          header: 'X-Content-Type-Options',
          present: Boolean(xcto),
          value: xcto.slice(0, 60) || 'Missing',
          status: xcto.toLowerCase() === 'nosniff' ? 'pass' : 'warn',
          guidance: 'Set X-Content-Type-Options: nosniff to prevent MIME sniffing.',
        },
        {
          header: 'Clickjacking Guard (X-Frame-Options / frame-ancestors)',
          present: Boolean(xfo) || /frame-ancestors/i.test(csp),
          value: xfo || (/frame-ancestors/i.test(csp) ? 'Via CSP frame-ancestors' : 'Missing'),
          status: xfo || /frame-ancestors/i.test(csp) ? 'pass' : 'warn',
          guidance: 'Set X-Frame-Options: DENY/SAMEORIGIN or CSP frame-ancestors.',
        },
        {
          header: 'Referrer-Policy',
          present: Boolean(rp),
          value: rp.slice(0, 80) || 'Missing',
          status: rp ? 'pass' : 'warn',
          guidance: 'Use strict-origin-when-cross-origin or no-referrer.',
        },
        {
          header: 'Permissions-Policy',
          present: Boolean(pp),
          value: pp ? `${pp.slice(0, 90)}${pp.length > 90 ? '…' : ''}` : 'Missing',
          status: pp ? 'pass' : 'warn',
          guidance: 'Restrict unused browser features (camera, mic, geolocation, usb).',
        },
      ];

      const passed = checks.filter((c) => c.status === 'pass').length;
      const failed = checks.filter((c) => c.status === 'fail').length;
      const score = Math.max(0, Math.min(100, Math.round(((passed * 100) / checks.length) - failed * 12)));
      const grade: 'A' | 'B' | 'C' | 'D' | 'F' =
        score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 45 ? 'D' : 'F';

      emitRuntimeEvent('system', `CyberCore passive header check run (grade ${grade}).`);
      res.json({
        headerAudit: {
          url: currentUrl,
          status: response.status,
          checkedAt: Date.now(),
          score,
          grade,
          checks,
          serverInfoDisclosure: serverBanner ? serverBanner.slice(0, 120) : null,
        },
      });
      return;
    }

    if (mode === 'threat_model' || mode === 'log_triage' || mode === 'cve_review') {
      const targetSummary = typeof req.body?.targetSummary === 'string' ? req.body.targetSummary.trim() : '';
      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      if (!targetSummary || !content || content.length > 5000) {
        res.status(400).json({ error: 'Provide an authorized target summary and material (1–5,000 characters).' });
        return;
      }
      try {
        const report = await runCyberCoreAnalysis({ mode, targetSummary, content });
        emitRuntimeEvent('system', `CyberCore defensive review completed (${mode}, ${report.findings.length} findings).`);
        res.json({ report });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'CyberCore defensive analysis failed.' });
      }
      return;
    }

    res.status(400).json({ error: 'Invalid CyberCore assessment mode.' });
  });

  app.post('/api/mark2/ai-lab', requireOwnerSession, aiRateLimit, async (req, res) => {
    const goal = typeof req.body?.goal === 'string' ? req.body.goal.trim() : '';
    const hardware = typeof req.body?.hardware === 'string' ? req.body.hardware.trim() : '';
    if (!goal || goal.length > 1200) {
      res.status(400).json({ error: 'Describe your AI Lab goal (1–1,200 characters).' });
      return;
    }
    const discoveredModels = getAvailableModels()
      .filter((m) => m.available)
      .map((m) => m.id);
    try {
      const report = await runAiLabComparison({ goal, hardware, discoveredModels });
      emitRuntimeEvent('system', 'AI Lab model comparison generated.');
      res.json({ report });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'AI Lab evaluation failed.' });
    }
  });

  // --- UNIVERSAL API INTEGRATIONS (YouTube, Instagram, Discord, GitHub, Telegram, Google) ---
  const VALID_PROVIDERS = new Set<string>(['youtube', 'instagram', 'discord', 'github', 'telegram', 'google']);
  const OAUTH_HUB_PROVIDERS = new Set<string>(['instagram', 'discord', 'github', 'google']);

  app.get('/api/integrations', requireOwnerSession, (_req, res) => {
    res.json({
      integrations: listAllIntegrationStatuses(),
      scheduledPosts: listScheduledPosts(),
    });
  });

  app.get('/api/integrations/:provider/auth-url', requireOwnerSession, (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!VALID_PROVIDERS.has(provider)) {
      res.status(404).json({ error: 'Unknown integration provider.' });
      return;
    }
    if (provider === 'youtube') {
      const result = createYouTubeAuthUrl();
      res.status(result.ok ? 200 : 400).json(result);
      return;
    }
    const result = buildProviderAuthUrl(provider as IntegrationProviderId, res);
    res.status(result.ok ? 200 : 400).json(result);
  });

  const handleHubOAuthCallback = async (req: express.Request, res: express.Response) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!OAUTH_HUB_PROVIDERS.has(provider)) {
      res.status(404).send(renderOAuthResultHtml(provider || 'provider', false, 'Unsupported OAuth callback.'));
      return;
    }
    const result = await completeProviderOAuthCallback(
      provider as 'instagram' | 'discord' | 'github' | 'google',
      req,
      res
    );
    if (result.ok) {
      emitRuntimeEvent('system', `Connected ${provider} integration via official OAuth.`);
      res.status(200).send(renderOAuthResultHtml(provider, true));
    } else {
      res.status(400).send(renderOAuthResultHtml(provider, false, result.error));
    }
  };
  // Register both with and without trailing slash per OAuth rules
  app.get('/api/integrations/:provider/callback', (req, res) => {
    void handleHubOAuthCallback(req, res);
  });
  app.get('/api/integrations/:provider/callback/', (req, res) => {
    void handleHubOAuthCallback(req, res);
  });

  app.post('/api/integrations/:provider/disconnect', requireOwnerSession, (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!VALID_PROVIDERS.has(provider)) {
      res.status(404).json({ error: 'Unknown integration provider.' });
      return;
    }
    disconnectIntegration(provider as IntegrationProviderId);
    emitRuntimeEvent('system', `Disconnected ${provider} integration.`);
    res.json({ integrations: listAllIntegrationStatuses() });
  });

  app.post('/api/integrations/:provider/action', requireOwnerSession, aiRateLimit, async (req, res) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!VALID_PROVIDERS.has(provider)) {
      res.status(404).json({ error: 'Unknown integration provider.' });
      return;
    }
    const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
    const params = req.body?.params && typeof req.body.params === 'object' ? req.body.params : {};
    const approved = req.body?.approved === true;
    const result = await executeIntegrationAction(provider as IntegrationProviderId, action, params, approved);
    res.status(result.ok ? 200 : result.requiresConfirmation ? 403 : 400).json(result);
  });

  app.get('/api/integrations/schedule', requireOwnerSession, (_req, res) => {
    res.json({ scheduledPosts: listScheduledPosts() });
  });

  app.post('/api/integrations/schedule', requireOwnerSession, (req, res) => {
    const body = req.body ?? {};
    const provider = body.provider === 'youtube' ? 'youtube' : 'instagram';
    const contentType =
      body.contentType === 'video' || body.contentType === 'short' || body.contentType === 'photo'
        ? body.contentType
        : 'reel';
    const post = createScheduledPost({
      provider,
      contentType,
      title: typeof body.title === 'string' ? body.title : 'Scheduled Post',
      caption: typeof body.caption === 'string' ? body.caption : '',
      mediaUrl: typeof body.mediaUrl === 'string' ? body.mediaUrl : undefined,
      scheduledFor:
        typeof body.scheduledFor === 'string'
          ? body.scheduledFor
          : new Date(Date.now() + 86400_000).toISOString().slice(0, 16),
      note: typeof body.note === 'string' ? body.note : undefined,
    });
    res.status(201).json({ post, scheduledPosts: listScheduledPosts() });
  });

  app.delete('/api/integrations/schedule/:id', requireOwnerSession, (req, res) => {
    const removed = deleteScheduledPost(String(req.params.id || ''));
    if (!removed) {
      res.status(404).json({ error: 'Scheduled post not found.' });
      return;
    }
    res.json({ scheduledPosts: listScheduledPosts() });
  });

  app.post('/api/integrations/command', requireOwnerSession, aiRateLimit, async (req, res) => {
    const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    if (!command || command.length > 600) {
      res.status(400).json({ error: 'Enter a command between 1 and 600 characters.' });
      return;
    }
    const statuses = listAllIntegrationStatuses();
    try {
      const interpreted = await interpretIntegrationCommand({
        command,
        statuses: statuses.map((s) => ({ id: s.id, connected: s.connected, configured: s.configured })),
      });
      let parsedParams: Record<string, string | number | boolean> = {};
      try {
        const rawObj = JSON.parse(interpreted.paramsJson);
        if (rawObj && typeof rawObj === 'object') {
          for (const [k, v] of Object.entries(rawObj as Record<string, unknown>)) {
            if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
              parsedParams[k] = v;
            }
          }
        }
      } catch {
        parsedParams = {};
      }

      const targetStatus = statuses.find((s) => s.id === interpreted.provider);
      const isSchedule = interpreted.provider === 'schedule';
      const canRun = isSchedule || Boolean(targetStatus?.connected);

      // Automatically execute safe READ actions immediately when connected!
      let autoResult: unknown = null;
      let autoError: string | null = null;
      if (!interpreted.requiresConfirmation && canRun && !isSchedule && interpreted.provider !== 'none') {
        const exec = await executeIntegrationAction(
          interpreted.provider as IntegrationProviderId,
          interpreted.action,
          parsedParams,
          false
        );
        if (exec.ok) autoResult = exec.data;
        else autoError = exec.error || 'Action failed.';
      }

      res.json({
        plan: {
          understood: interpreted.provider !== 'none',
          provider: interpreted.provider,
          action: interpreted.action,
          summary: interpreted.summary,
          params: parsedParams,
          requiresConfirmation: interpreted.requiresConfirmation,
          confirmationReason: interpreted.confirmationReason,
          canExecuteNow: canRun,
          missingRequirement: !canRun && targetStatus
            ? targetStatus.configured
              ? `Connect your ${targetStatus.name} account first.`
              : `Missing env var(s): ${targetStatus.missingEnvVars.join(', ')}`
            : undefined,
        },
        autoResult,
        autoError,
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to interpret command.' });
    }
  });

  // --- HOLO PLAYGROUND: AI Structured 3D Scene Generator ---
  app.post('/api/holo/interpret', requireOwnerSession, aiRateLimit, async (req, res) => {
    const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    if (!command || command.length > 400) {
      res.status(400).json({ error: 'Command must be between 1 and 400 characters.' });
      return;
    }
    const baseConfig = sanitizeHoloConfig(req.body?.currentConfig, DEFAULT_HOLO_SCENE);
    try {
      const aiRaw = await interpretHoloCommand({ command, currentConfig: baseConfig as unknown as Record<string, unknown> });
      const config = sanitizeHoloConfig(aiRaw as Partial<typeof DEFAULT_HOLO_SCENE>, baseConfig);
      res.json({ config, source: 'ai' });
    } catch {
      // Seamless local fallback so the 3D playground stays responsive even on quota limits
      const config = parseLocalHoloCommand(command, baseConfig);
      res.json({ config, source: 'local_fallback' });
    }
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
    console.log(`SENTINEL v2 server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'dev'})`);
    // Probe provider list-models endpoints on startup to pick working defaults automatically
    void discoverAllProviderModels()
      .then((snap) => {
        const geminiDiag = snap.providers.find((p) => p.provider === 'gemini');
        console.log(
          `[SENTINEL Models] Startup discovery complete — default: ${snap.recommendedDefaultModelId} | Gemini: ${
            geminiDiag?.status === 'ok'
              ? `OK (${geminiDiag.workingDefaultModels.join(', ')})`
              : geminiDiag?.errorMessage || geminiDiag?.status
          }`
        );
      })
      .catch((err) => {
        console.warn('[SENTINEL Models] Startup model discovery error:', err);
      });
  });
}

startServer().catch((err) => {
  console.error('Failed to start SENTINEL server:', err);
  process.exit(1);
});
