/**
 * Multi-Provider AI Router v2 with Gemini Function Calling, Custom OpenAI-Compatible Providers,
 * Reorderable Fallback Order, Live Health Tracking, and Structured Studio/Forge/Skill Helpers.
 *
 * Primary: Gemini API free-tier models via @google/genai (server-side only).
 * Optional free fallbacks: Groq, OpenRouter, Ollama, and user-added OpenAI-compatible providers.
 */
import { GoogleGenAI, Type, type Content, type Part } from '@google/genai';
import crypto from 'node:crypto';
import { inspectMemorySafety } from '../../shared/memoryGuard.ts';
import type { ProposedPhoneAction } from '../../shared/phoneActions.ts';
import type { AvailableModelOption, MemoryCategory } from '../../shared/phases.ts';
import type { LimitProofConfig } from '../../shared/policy.ts';
import { AGENT_LOOP_LIMITS, type PlanStep } from '../../shared/tasks.ts';
import {
  ALL_TOOL_NAMES,
  type NoteItem,
  type ReminderItem,
  type ToolName,
  type ToolStateMutation,
  type WebSource,
} from '../../shared/tools.ts';
import { emitRuntimeEvent, recordLatency, recordMetric } from '../core/eventBus.ts';
import {
  buildResponseCacheKey,
  createTimeoutSignal,
  getCachedResponse,
  isCircuitOpen,
  recordCircuitFailure,
  recordCircuitSuccess,
  setCachedResponse,
} from '../core/runtimeResilience.ts';
import {
  applyProviderOrder,
  formatFriendlyProviderError,
  getCustomProviderApiKey,
  getCustomProviderById,
  getCustomProviders,
  getProviderHealth,
  recordProviderHealth,
} from './customProviders.ts';
import { executeToolCall, getToolDeclarations, safeEvaluateMath } from './tools.ts';

export interface ChatTurnInput {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatImageInput {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  base64: string;
}

export interface StreamChatParams {
  preferredModel: string;
  systemInstruction: string;
  history: ChatTurnInput[];
  userMessage: string;
  image?: ChatImageInput | null;
  notes?: NoteItem[];
  reminders?: ReminderItem[];
  memories?: Array<{ content: string; category: string }>;
  knowledgeSnippets?: Array<{ title: string; snippet: string }>;
  allowedTools?: ToolName[];
  limitProof?: LimitProofConfig;
  cacheMeta?: {
    mode: string;
    personaEnabled: boolean;
    agentName?: string | null;
    skillsKey: string;
  };
  signal?: AbortSignal;
}

export type StreamEvent =
  | {
      type: 'meta';
      modelId: string;
      modelLabel: string;
      provider: string;
      fallbackFrom?: string;
      cachedReply?: boolean;
      localFallback?: boolean;
    }
  | {
      type: 'plan';
      steps: PlanStep[];
    }
  | {
      type: 'tool_call';
      id: string;
      name: string;
      args: Record<string, unknown>;
    }
  | {
      type: 'tool_result';
      id: string;
      name: string;
      ok: boolean;
      summary: string;
      sources?: WebSource[];
      stateMutation?: ToolStateMutation;
      proposedAction?: ProposedPhoneAction;
    }
  | {
      type: 'chunk';
      text: string;
    }
  | {
      type: 'done';
    };

let cachedGeminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedGeminiClient) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedGeminiClient;
}

export function getAvailableModels(): AvailableModelOption[] {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const hasOllama = Boolean(process.env.OLLAMA_BASE_URL?.trim());

  const groqModel = process.env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile';
  const openRouterModel = process.env.OPENROUTER_MODEL?.trim() || 'meta-llama/llama-3.3-70b-instruct:free';
  const ollamaModel = process.env.OLLAMA_MODEL?.trim() || 'llama3.2';

  const builtIns: AvailableModelOption[] = [
    {
      id: 'gemini-4-hydrogen',
      label: 'Gemini 4 Flash',
      provider: 'gemini',
      tier: 'free',
      available: hasGemini,
      description: 'Fast everyday free-tier Gemini model with full function calling.',
      modelName: 'gemini-4-hydrogen',
      health: getProviderHealth('gemini-4-hydrogen', hasGemini),
    },
    {
      id: 'gemini-3.1-flash-lite',
      label: 'Gemini 3.1 Flash Lite',
      provider: 'gemini',
      tier: 'free',
      available: hasGemini,
      description: 'Ultra-lightweight Gemini free-tier fallback for speed & tool calling.',
      modelName: 'gemini-3.1-flash-lite',
      health: getProviderHealth('gemini-3.1-flash-lite', hasGemini),
    },
    {
      id: `groq:${groqModel}`,
      label: `Groq (${groqModel})`,
      provider: 'groq',
      tier: 'free',
      available: hasGroq,
      description: 'Optional free-tier OpenAI-compatible fallback via GROQ_API_KEY.',
      modelName: groqModel,
      health: getProviderHealth(`groq:${groqModel}`, hasGroq),
    },
    {
      id: `openrouter:${openRouterModel}`,
      label: 'OpenRouter Free',
      provider: 'openrouter',
      tier: 'free',
      available: hasOpenRouter,
      description: 'Optional free OpenRouter route via OPENROUTER_API_KEY.',
      modelName: openRouterModel,
      health: getProviderHealth(`openrouter:${openRouterModel}`, hasOpenRouter),
    },
    {
      id: `ollama:${ollamaModel}`,
      label: `Ollama Local (${ollamaModel})`,
      provider: 'ollama',
      tier: 'local',
      available: hasOllama,
      description: 'Optional local private model via OLLAMA_BASE_URL.',
      modelName: ollamaModel,
      health: getProviderHealth(`ollama:${ollamaModel}`, hasOllama),
    },
  ];

  const customs: AvailableModelOption[] = getCustomProviders().map((cp) => ({
    id: cp.id,
    label: `${cp.name} (${cp.model})`,
    provider: 'custom',
    tier: 'free',
    available: true,
    isCustom: true,
    baseUrl: cp.baseUrl,
    modelName: cp.model,
    maskedKey: cp.maskedKey,
    description: `Custom OpenAI-compatible endpoint (${cp.baseUrl})`,
    health: getProviderHealth(cp.id, true),
  }));

  return applyProviderOrder([...builtIns, ...customs]);
}

function isRetryableProviderError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
  if (status && [429, 500, 502, 503, 504].includes(Number(status))) {
    return true;
  }
  return /(429|503|502|504|RESOURCE_EXHAUSTED|UNAVAILABLE|OVERLOADED|rate.?limit|quota|temporarily unavailable|fetch failed|ECONNREFUSED|ETIMEDOUT)/i.test(
    msg
  );
}

/**
 * Detects simple short conversational prompts that can safely use the lightweight Gemini Flash Lite model
 * when Limit-Proof Mode light-model routing is enabled.
 */
function isSimpleLightQuery(params: StreamChatParams): boolean {
  if (params.image) return false;
  const msg = params.userMessage.trim();
  if (msg.length > 140) return false;
  if (/(research|search|compare|analyze|plan|script|code|explain in detail|http|https|calculate|remind|note|open app|whatsapp)/i.test(msg)) {
    return false;
  }
  return true;
}

/**
 * Builds a concise visible execution plan (depth <= 3) when a query involves multiple steps,
 * research, tools, or image inspection.
 */
function buildVisiblePlanSteps(params: StreamChatParams): PlanStep[] {
  const msg = params.userMessage.trim();
  const steps: PlanStep[] = [];
  const wantsResearch = /(research|search|look up|compare|latest|news|http|https)/i.test(msg);
  const wantsMath = /(\d+\s*[\+\-\*\/\^]\s*\d+|calculate|sqrt|percent)/i.test(msg);
  const wantsNoteOrRem = /(note|remind|reminder|todo|schedule)/i.test(msg);
  const hasImage = Boolean(params.image);
  const hasKb = Boolean(params.knowledgeSnippets && params.knowledgeSnippets.length > 0);

  if (!wantsResearch && !wantsMath && !wantsNoteOrRem && !hasImage && !hasKb && msg.length < 160) {
    return [];
  }

  let idx = 1;
  if (hasImage) {
    steps.push({ id: `ps_${idx}`, index: idx++, title: 'Inspect uploaded image/screenshot (Vision)', status: 'done', depth: 1 });
  }
  if (hasKb) {
    steps.push({ id: `ps_${idx}`, index: idx++, title: `Retrieve ${params.knowledgeSnippets!.length} Knowledge Base RAG snippet(s)`, status: 'done', depth: 1 });
  }
  if (wantsMath) {
    steps.push({ id: `ps_${idx}`, index: idx++, title: 'Evaluate calculation safely', toolName: 'calculate', status: 'running', depth: 1 });
  }
  if (wantsResearch) {
    steps.push({ id: `ps_${idx}`, index: idx++, title: 'Gather & verify free public web sources', toolName: 'web_research', status: 'running', depth: 1 });
  }
  if (wantsNoteOrRem) {
    steps.push({ id: `ps_${idx}`, index: idx++, title: 'Update notes or reminders', status: 'running', depth: 1 });
  }
  steps.push({ id: `ps_${idx}`, index: idx++, title: 'Synthesize final answer in SENTINEL persona', status: 'pending', depth: 2 });
  return steps.slice(0, AGENT_LOOP_LIMITS.maxSteps);
}

/**
 * Deterministic Local Brain Fallback (Wave C Limit-Proof Mode).
 * Works when ALL cloud models are rate-limited (429/503) or unconfigured.
 */
function buildLocalBrainFallbackReply(params: StreamChatParams): string {
  const msg = params.userMessage.trim();
  const lower = msg.toLowerCase();
  const parts: string[] = [];

  // 1. Try math calculation directly
  const mathMatch = msg.match(/([0-9().+\-*/^% ]{3,80})/);
  if (mathMatch && /[+\-*/^%]/.test(mathMatch[1]) && /\d/.test(mathMatch[1])) {
    try {
      const value = safeEvaluateMath(mathMatch[1].trim());
      parts.push(`**Local Calculator:** \`${mathMatch[1].trim()}\` = **${Number(value.toFixed(6))}**`);
    } catch {
      // Not a pure expression
    }
  }

  // 2. Date / Time check
  if (/(time|date|today|day is it)/i.test(lower)) {
    const now = new Date();
    parts.push(`**Local Clock:** ${now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} · ${now.toLocaleTimeString()}`);
  }

  // 3. Matching Knowledge Base snippets
  if (params.knowledgeSnippets && params.knowledgeSnippets.length > 0) {
    parts.push(
      `**From your Knowledge Base:**\n${params.knowledgeSnippets
        .slice(0, 2)
        .map((k) => `- **${k.title}**: ${k.snippet.slice(0, 220)}`)
        .join('\n')}`
    );
  }

  // 4. Matching Notes or Reminders
  if (/(note|notes)/i.test(lower) && params.notes && params.notes.length > 0) {
    parts.push(
      `**Saved Notes (${params.notes.length}):**\n${params.notes
        .slice(0, 4)
        .map((n) => `- **${n.title}**: ${n.body.slice(0, 100)}`)
        .join('\n')}`
    );
  }
  if (/(remind|reminder|reminders)/i.test(lower) && params.reminders && params.reminders.length > 0) {
    const open = params.reminders.filter((r) => !r.completed);
    parts.push(
      `**Open Reminders (${open.length}):**\n${open
        .slice(0, 5)
        .map((r) => `- ${r.text}${r.dueLabel ? ` _(${r.dueLabel})_` : ''}`)
        .join('\n')}`
    );
  }

  if (parts.length > 0) {
    return `Mou~ cloud models are catching their breath right now, so my **Local Brain Fallback** stepped in for you, senpai:\n\n${parts.join('\n\n')}`;
  }

  return `Mou~ all configured cloud AI providers are temporarily rate-limited or unreachable, so my **Local Brain Fallback** answered instead of leaving you hanging.\n\n- Try again in a moment, or add a free backup provider (Groq / OpenRouter / Ollama) in **Settings > Models**.\n- Meanwhile, I can still evaluate math, tell time, search your Knowledge Base, and manage your notes/reminders right here!`;
}

/**
 * Gemini Streaming + Bounded Multi-Turn Function Calling Loop (max 5 rounds, 25s timeout, Vision supported).
 */
async function* streamFromGeminiWithTools(
  modelId: string,
  params: StreamChatParams
): AsyncGenerator<
  | { kind: 'chunk'; text: string }
  | { kind: 'tool_call'; id: string; name: string; args: Record<string, unknown> }
  | {
      kind: 'tool_result';
      id: string;
      name: string;
      ok: boolean;
      summary: string;
      sources?: WebSource[];
      stateMutation?: ToolStateMutation;
      proposedAction?: ProposedPhoneAction;
    },
  void,
  unknown
> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const historyLimit = params.limitProof?.enabled && params.limitProof.autoContextTrim ? 10 : 24;
  const declarations = getToolDeclarations(params.allowedTools);

  const userParts: Part[] = [{ text: params.userMessage }];
  if (params.image?.base64 && params.image?.mimeType) {
    userParts.push({
      inlineData: {
        mimeType: params.image.mimeType,
        data: params.image.base64,
      },
    });
  }

  const contents: Content[] = [
    ...params.history.slice(-historyLimit).map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    })),
    {
      role: 'user',
      parts: userParts,
    },
  ];

  const toolCtx = {
    notes: [...(params.notes ?? [])],
    reminders: [...(params.reminders ?? [])],
    allowedTools: params.allowedTools,
  };

  const loopStart = Date.now();
  for (let round = 0; round < AGENT_LOOP_LIMITS.maxSteps; round += 1) {
    if (params.signal?.aborted) break;
    if (Date.now() - loopStart > AGENT_LOOP_LIMITS.maxDurationMs) {
      yield { kind: 'chunk', text: '\n\n_(Reached bounded agent loop time limit — summarizing progress so far.)_' };
      break;
    }

    const stream = await ai.models.generateContentStream({
      model: modelId,
      contents,
      config: {
        systemInstruction: params.systemInstruction,
        ...(declarations.length > 0 ? { tools: [{ functionDeclarations: declarations }] } : {}),
      },
    });

    const collectedModelParts: Part[] = [];
    const pendingCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = [];

    for await (const chunk of stream) {
      if (params.signal?.aborted) break;

      const candidateParts = chunk.candidates?.[0]?.content?.parts;
      if (Array.isArray(candidateParts)) {
        for (const p of candidateParts) {
          collectedModelParts.push(p);
          if (p.functionCall?.name) {
            pendingCalls.push({
              id: p.functionCall.id || `tc_${crypto.randomBytes(4).toString('hex')}`,
              name: p.functionCall.name,
              args: (p.functionCall.args as Record<string, unknown>) ?? {},
            });
          }
        }
      }

      if (chunk.text) {
        yield { kind: 'chunk', text: chunk.text };
      }
    }

    if (pendingCalls.length === 0 || params.signal?.aborted) {
      return;
    }

    // Append model turn containing functionCall + any thoughtSignature parts
    contents.push({
      role: 'model',
      parts: collectedModelParts,
    });

    const responseParts: Part[] = [];

    for (const call of pendingCalls) {
      yield {
        kind: 'tool_call',
        id: call.id,
        name: call.name,
        args: call.args,
      };

      const result = await executeToolCall(call.name, call.args, toolCtx);

      yield {
        kind: 'tool_result',
        id: call.id,
        name: call.name,
        ok: result.ok,
        summary: result.summary,
        sources: result.sources,
        stateMutation: result.stateMutation,
        proposedAction: result.proposedAction,
      };

      responseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: result.modelPayload,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }
}

async function* streamFromOpenAICompatible(
  endpointUrl: string,
  apiKey: string | undefined,
  modelName: string,
  params: StreamChatParams,
  extraHeaders?: Record<string, string>
): AsyncGenerator<string, void, unknown> {
  const messages = [
    { role: 'system', content: params.systemInstruction },
    ...params.history.slice(-24).map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: params.userMessage },
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const response = await fetch(endpointUrl, {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      model: modelName,
      messages,
      stream: true,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const error = new Error(`Provider HTTP ${response.status}: ${errText.slice(0, 200)}`) as Error & {
      status?: number;
    };
    error.status = response.status;
    throw error;
  }

  if (!response.body) {
    throw new Error('Empty stream body from provider.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') return;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // Ignore SSE keepalives
      }
    }
  }
}

function buildFallbackChain(
  preferredModelId: string,
  preferLightModel = false
): AvailableModelOption[] {
  const available = getAvailableModels().filter((m) => m.available);
  if (available.length === 0) return [];

  const targetId = preferLightModel ? 'gemini-3.1-flash-lite' : preferredModelId;
  const chosen = available.find((m) => m.id === targetId);
  const rest = available.filter((m) => m.id !== targetId);
  const ordered = chosen ? [chosen, ...rest] : available;

  // Move any open-circuit providers to the end so healthy fallbacks run first
  const healthyFirst = ordered.filter((m) => !isCircuitOpen(m.id));
  const openCircuit = ordered.filter((m) => isCircuitOpen(m.id));
  return [...healthyFirst, ...openCircuit];
}

export async function* streamChatWithFallback(
  params: StreamChatParams
): AsyncGenerator<StreamEvent, void, unknown> {
  recordMetric('chatRequests');
  const limitProof = params.limitProof;

  // 1. Response Cache Check (Wave A & C Limit-Proof — 0 quota for repeated safe prompts)
  const canCache =
    Boolean(limitProof?.enabled && limitProof.responseCacheEnabled) &&
    !params.image &&
    params.history.length <= 2 &&
    !/(note|remind|time|date|today|open app|whatsapp|search|latest|news)/i.test(params.userMessage);

  const cacheKey =
    canCache && params.cacheMeta
      ? buildResponseCacheKey({
          message: params.userMessage,
          mode: params.cacheMeta.mode,
          personaEnabled: params.cacheMeta.personaEnabled,
          agentName: params.cacheMeta.agentName,
          skillsKey: params.cacheMeta.skillsKey,
        })
      : '';

  if (cacheKey) {
    const cached = getCachedResponse(cacheKey);
    if (cached) {
      yield {
        type: 'meta',
        modelId: 'cache',
        modelLabel: cached.modelLabel,
        provider: 'cache',
        cachedReply: true,
      };
      yield { type: 'chunk', text: cached.reply };
      yield { type: 'done' };
      return;
    }
  }

  // 2. Visible Execution Plan Card (Wave A — bounded depth <= 3)
  const planSteps = buildVisiblePlanSteps(params);
  if (planSteps.length > 0) {
    yield { type: 'plan', steps: planSteps };
  }

  const useLightFirst =
    Boolean(limitProof?.enabled && limitProof.lightModelForSimpleQueries) &&
    isSimpleLightQuery(params);

  const chain = buildFallbackChain(params.preferredModel, useLightFirst);
  if (chain.length === 0) {
    if (limitProof?.enabled && limitProof.localBrainFallback) {
      recordMetric('localBrainFallbacks');
      yield {
        type: 'meta',
        modelId: 'local-brain',
        modelLabel: 'Local Brain Fallback',
        provider: 'local',
        localFallback: true,
      };
      yield { type: 'chunk', text: buildLocalBrainFallbackReply(params) };
      yield { type: 'done' };
      return;
    }
    throw new Error(
      'No AI provider is configured. Set GEMINI_API_KEY in Settings > Secrets or add a free provider in Settings > Models.'
    );
  }

  let lastFriendlyMessage = 'All configured AI providers failed.';
  const primaryLabel = chain[0].label;

  for (let i = 0; i < chain.length; i += 1) {
    const candidate = chain[i];
    let emittedAnyOutput = false;
    let accumulatedReply = '';
    let hadToolCalls = false;
    const startedAt = Date.now();
    const { signal: guardedSignal, cleanup } = createTimeoutSignal(
      params.signal,
      AGENT_LOOP_LIMITS.maxDurationMs + 5000
    );

    try {
      if (candidate.provider === 'gemini') {
        for await (const ev of streamFromGeminiWithTools(candidate.id, {
          ...params,
          signal: guardedSignal,
        })) {
          if (!emittedAnyOutput) {
            emittedAnyOutput = true;
            const lat = Date.now() - startedAt;
            recordLatency(lat);
            recordCircuitSuccess(candidate.id);
            if (i > 0) recordMetric('fallbackSwitches');
            recordProviderHealth(candidate.id, {
              status: 'healthy',
              lastError: undefined,
              lastStatusCode: 200,
              lastLatencyMs: lat,
            });
            yield {
              type: 'meta',
              modelId: candidate.id,
              modelLabel: candidate.label,
              provider: candidate.provider,
              fallbackFrom: i > 0 ? primaryLabel : undefined,
            };
          }

          if (ev.kind === 'chunk') {
            accumulatedReply += ev.text;
            yield { type: 'chunk', text: ev.text };
          } else if (ev.kind === 'tool_call') {
            hadToolCalls = true;
            yield { type: 'tool_call', id: ev.id, name: ev.name, args: ev.args };
          } else if (ev.kind === 'tool_result') {
            yield {
              type: 'tool_result',
              id: ev.id,
              name: ev.name,
              ok: ev.ok,
              summary: ev.summary,
              sources: ev.sources,
              stateMutation: ev.stateMutation,
              proposedAction: ev.proposedAction,
            };
          }
        }
      } else {
        let endpointUrl = '';
        let apiKey: string | undefined;
        let modelName = candidate.modelName || candidate.id;
        let extraHeaders: Record<string, string> | undefined;

        if (candidate.provider === 'groq') {
          modelName = candidate.id.replace(/^groq:/, '');
          endpointUrl = 'https://api.groq.com/openai/v1/chat/completions';
          apiKey = process.env.GROQ_API_KEY?.trim();
        } else if (candidate.provider === 'openrouter') {
          modelName = candidate.id.replace(/^openrouter:/, '');
          endpointUrl = 'https://openrouter.ai/api/v1/chat/completions';
          apiKey = process.env.OPENROUTER_API_KEY?.trim();
          extraHeaders = { 'X-Title': 'SENTINEL Assistant' };
        } else if (candidate.provider === 'ollama') {
          const base = (process.env.OLLAMA_BASE_URL?.trim() || '').replace(/\/+$/, '');
          modelName = candidate.id.replace(/^ollama:/, '');
          endpointUrl = `${base}/v1/chat/completions`;
        } else {
          const stored = getCustomProviderById(candidate.id);
          if (!stored) throw new Error('Custom provider no longer exists.');
          endpointUrl = stored.baseUrl.endsWith('/chat/completions')
            ? stored.baseUrl
            : `${stored.baseUrl}/chat/completions`;
          apiKey = getCustomProviderApiKey(stored) || undefined;
          modelName = stored.model;
        }

        for await (const textChunk of streamFromOpenAICompatible(
          endpointUrl,
          apiKey,
          modelName,
          { ...params, signal: guardedSignal },
          extraHeaders
        )) {
          if (!emittedAnyOutput) {
            emittedAnyOutput = true;
            const lat = Date.now() - startedAt;
            recordLatency(lat);
            recordCircuitSuccess(candidate.id);
            if (i > 0) recordMetric('fallbackSwitches');
            recordProviderHealth(candidate.id, {
              status: 'healthy',
              lastError: undefined,
              lastStatusCode: 200,
              lastLatencyMs: lat,
            });
            yield {
              type: 'meta',
              modelId: candidate.id,
              modelLabel: candidate.label,
              provider: candidate.provider,
              fallbackFrom: i > 0 ? primaryLabel : undefined,
            };
          }
          accumulatedReply += textChunk;
          yield { type: 'chunk', text: textChunk };
        }
      }

      if (!emittedAnyOutput) {
        recordCircuitSuccess(candidate.id);
        recordProviderHealth(candidate.id, {
          status: 'healthy',
          lastLatencyMs: Date.now() - startedAt,
        });
        yield {
          type: 'meta',
          modelId: candidate.id,
          modelLabel: candidate.label,
          provider: candidate.provider,
          fallbackFrom: i > 0 ? primaryLabel : undefined,
        };
      }

      if (planSteps.length > 0) {
        yield {
          type: 'plan',
          steps: planSteps.map((s) => ({ ...s, status: 'done' })),
        };
      }

      if (cacheKey && !hadToolCalls && accumulatedReply.trim()) {
        setCachedResponse(cacheKey, accumulatedReply, candidate.label);
      }

      emitRuntimeEvent('chat', `Served reply via ${candidate.label} (${Date.now() - startedAt}ms).`);
      yield { type: 'done' };
      return;
    } catch (err) {
      if (params.signal?.aborted) return;

      const friendly = formatFriendlyProviderError(err, candidate.label);
      lastFriendlyMessage = friendly.friendlyMessage;
      recordCircuitFailure(candidate.id, friendly.friendlyMessage);
      recordProviderHealth(candidate.id, {
        status: friendly.statusCode === 429 ? 'cooldown' : 'degraded',
        lastError: friendly.friendlyMessage,
        lastStatusCode: friendly.statusCode,
        lastLatencyMs: Date.now() - startedAt,
      });

      if (!emittedAnyOutput && isRetryableProviderError(err) && i < chain.length - 1) {
        continue;
      }

      // If all providers failed and Local Brain Fallback is enabled, deliver local reply instead of failing
      if (!emittedAnyOutput && limitProof?.enabled && limitProof.localBrainFallback) {
        recordMetric('localBrainFallbacks');
        emitRuntimeEvent('chat', 'Activated Local Brain Fallback after upstream provider errors.');
        yield {
          type: 'meta',
          modelId: 'local-brain',
          modelLabel: 'Local Brain Fallback',
          provider: 'local',
          fallbackFrom: candidate.label,
          localFallback: true,
        };
        yield { type: 'chunk', text: buildLocalBrainFallbackReply(params) };
        yield { type: 'done' };
        return;
      }

      throw new Error(friendly.friendlyMessage);
    } finally {
      cleanup();
    }
  }

  if (limitProof?.enabled && limitProof.localBrainFallback) {
    recordMetric('localBrainFallbacks');
    yield {
      type: 'meta',
      modelId: 'local-brain',
      modelLabel: 'Local Brain Fallback',
      provider: 'local',
      localFallback: true,
    };
    yield { type: 'chunk', text: buildLocalBrainFallbackReply(params) };
    yield { type: 'done' };
    return;
  }

  throw new Error(lastFriendlyMessage);
}

// --- Structured JSON Helpers (Gemini Free Primary + Fallback) ---
async function generateStructuredJson<T>(prompt: string, responseSchema: Record<string, unknown>): Promise<T> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: unknown;

  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      const raw = (response.text ?? '{}').trim();
      return JSON.parse(raw) as T;
    } catch (err) {
      lastError = err;
      if (isRetryableProviderError(err)) continue;
      throw new Error(formatFriendlyProviderError(err, model).friendlyMessage);
    }
  }

  throw new Error(formatFriendlyProviderError(lastError, 'Gemini').friendlyMessage);
}

export interface ExtractedMemoryCandidate {
  content: string;
  category: MemoryCategory;
}

const VALID_CATEGORIES = new Set<MemoryCategory>(['preference', 'fact', 'project', 'habit', 'other']);

export async function extractMemoriesFromTurn(
  userMessage: string,
  existingMemories: string[]
): Promise<{ accepted: ExtractedMemoryCandidate[]; rejectedCount: number }> {
  if (userMessage.trim().length < 8) {
    return { accepted: [], rejectedCount: 0 };
  }
  const ai = getGeminiClient();
  if (!ai) return { accepted: [], rejectedCount: 0 };

  const existingPreview = existingMemories.slice(0, 30).join('\n- ');
  const prompt = `Analyze the user's message below and extract ONLY durable, genuinely useful personal facts, preferences, ongoing projects, or habits worth remembering in future chats.

STRICT RULES:
- Return an empty array [] for greetings, small talk, temporary questions, or anything already covered in EXISTING MEMORIES.
- NEVER extract passwords, PINs, API keys, tokens, credit/debit card numbers, bank details, SSNs, passport numbers, or government IDs.
- Keep each extracted fact short (under 140 characters), clear, and written in third person.

EXISTING MEMORIES:
${existingPreview ? `- ${existingPreview}` : '(none)'}

USER MESSAGE:
${userMessage}`;

  try {
    const parsed = await generateStructuredJson<Array<{ content?: string; category?: string }>>(prompt, {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          content: { type: Type.STRING, description: 'Concise fact or preference.' },
          category: { type: Type.STRING, description: 'One of: preference, fact, project, habit, other' },
        },
        required: ['content', 'category'],
      },
    });
    if (!Array.isArray(parsed)) return { accepted: [], rejectedCount: 0 };

    const accepted: ExtractedMemoryCandidate[] = [];
    let rejectedCount = 0;

    for (const item of parsed.slice(0, 4)) {
      const text = typeof item.content === 'string' ? item.content.trim().slice(0, 300) : '';
      if (!text) continue;
      const guard = inspectMemorySafety(text);
      if (!guard.allowed) {
        rejectedCount += 1;
        continue;
      }
      const cat = VALID_CATEGORIES.has(item.category as MemoryCategory)
        ? (item.category as MemoryCategory)
        : 'other';
      const duplicate = existingMemories.some(
        (existing) => existing.toLowerCase().trim() === text.toLowerCase()
      );
      if (!duplicate) {
        accepted.push({ content: text, category: cat });
      }
    }
    return { accepted, rejectedCount };
  } catch {
    return { accepted: [], rejectedCount: 0 };
  }
}

export async function generateSkillDraft(description: string): Promise<{
  name: string;
  description: string;
  instructions: string;
  allowedTools: ToolName[];
  triggerPhrases: string[];
}> {
  const prompt = `Design a reusable SENTINEL assistant Skill from this plain-English request.
Available tools (choose only relevant ones from this exact list): ${ALL_TOOL_NAMES.join(', ')}.
Remember: Skills guide instructions and quality ONLY—they can NEVER grant extra permissions or bypass user approval cards.

USER REQUEST:
${description.slice(0, 1200)}`;

  const draft = await generateStructuredJson<{
    name?: string;
    description?: string;
    instructions?: string;
    allowedTools?: string[];
    triggerPhrases?: string[];
  }>(prompt, {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: 'Short skill title (2-4 words)' },
      description: { type: Type.STRING, description: '1-sentence summary of what the skill does' },
      instructions: { type: Type.STRING, description: 'Clear markdown instructions for the AI' },
      allowedTools: { type: Type.ARRAY, items: { type: Type.STRING } },
      triggerPhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: ['name', 'description', 'instructions', 'allowedTools', 'triggerPhrases'],
  });

  const validToolSet = new Set<string>(ALL_TOOL_NAMES);
  return {
    name: (draft.name || 'Custom Skill').trim().slice(0, 80),
    description: (draft.description || 'User-created SENTINEL skill.').trim().slice(0, 240),
    instructions: (draft.instructions || 'Follow user instructions carefully.').trim().slice(0, 4000),
    allowedTools: (draft.allowedTools ?? []).filter((t): t is ToolName => validToolSet.has(t)),
    triggerPhrases: (draft.triggerPhrases ?? [])
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      .map((p) => p.trim().toLowerCase().slice(0, 60))
      .slice(0, 10),
  };
}

export async function generateAgentDraft(
  description: string,
  availableSkills: Array<{ id: string; name: string }>
): Promise<{
  name: string;
  tagline: string;
  personality: string;
  rules: string;
  allowedTools: ToolName[];
  skillIds: string[];
}> {
  const skillList = availableSkills.map((s) => `${s.id} (${s.name})`).join(', ');
  const prompt = `Forge a custom AI assistant profile for SENTINEL Agent Forge based on the user's description.
Available tools (choose only relevant ones): ${ALL_TOOL_NAMES.join(', ')}.
Available skill IDs (choose matching IDs if helpful): ${skillList || 'none'}.
Rules: The assistant acts ONLY when the user messages it and can NEVER exceed SENTINEL's safety boundaries or bypass Approve/Reject cards.

USER DESCRIPTION:
${description.slice(0, 1200)}`;

  const draft = await generateStructuredJson<{
    name?: string;
    tagline?: string;
    personality?: string;
    rules?: string;
    allowedTools?: string[];
    skillIds?: string[];
  }>(prompt, {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING },
      tagline: { type: Type.STRING },
      personality: { type: Type.STRING },
      rules: { type: Type.STRING },
      allowedTools: { type: Type.ARRAY, items: { type: Type.STRING } },
      skillIds: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: ['name', 'tagline', 'personality', 'rules', 'allowedTools', 'skillIds'],
  });

  const validToolSet = new Set<string>(ALL_TOOL_NAMES);
  const validSkillIds = new Set(availableSkills.map((s) => s.id));

  return {
    name: (draft.name || 'Custom Agent').trim().slice(0, 60),
    tagline: (draft.tagline || 'Specialist assistant').trim().slice(0, 140),
    personality: (draft.personality || 'Helpful, clear specialist assistant.').trim().slice(0, 2500),
    rules: (draft.rules || 'Be accurate, concise, and transparent.').trim().slice(0, 2000),
    allowedTools: (draft.allowedTools ?? []).filter((t): t is ToolName => validToolSet.has(t)),
    skillIds: (draft.skillIds ?? []).filter((id) => validSkillIds.has(id)),
  };
}

export interface StudioScriptResult {
  hookOptions: string[];
  scriptSections: Array<{ timing: string; spoken: string; visualCue: string }>;
  shotList: Array<{ scene: number; shot: string; durationSec: number; caption: string }>;
  title: string;
  description: string;
  tags: string[];
  hashtags: string[];
  thumbnailText: string[];
}

export async function generateStudioScript(params: {
  topic: string;
  platform: string;
  durationSec: number;
  tone: string;
}): Promise<StudioScriptResult> {
  const prompt = `Create a complete, ready-to-shoot creator studio script package.
Topic: ${params.topic.slice(0, 600)}
Platform: ${params.platform.slice(0, 40)}
Target length: ~${Math.min(Math.max(params.durationSec, 15), 600)} seconds
Tone: ${params.tone.slice(0, 60)}

Deliver:
- 4 punchy hook options
- Full timed script sections (timing, spoken lines, visualCue)
- Practical shotList (4-8 scenes with scene number, shot visual idea, durationSec, and short on-screen caption for the Video Maker)
- Engaging title, description, 10 tags, 6 hashtags (starting with #), and 3 bold 2-4 word thumbnailText ideas.`;

  return generateStructuredJson<StudioScriptResult>(prompt, {
    type: Type.OBJECT,
    properties: {
      hookOptions: { type: Type.ARRAY, items: { type: Type.STRING } },
      scriptSections: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            timing: { type: Type.STRING },
            spoken: { type: Type.STRING },
            visualCue: { type: Type.STRING },
          },
          required: ['timing', 'spoken', 'visualCue'],
        },
      },
      shotList: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            scene: { type: Type.INTEGER },
            shot: { type: Type.STRING },
            durationSec: { type: Type.INTEGER },
            caption: { type: Type.STRING },
          },
          required: ['scene', 'shot', 'durationSec', 'caption'],
        },
      },
      title: { type: Type.STRING },
      description: { type: Type.STRING },
      tags: { type: Type.ARRAY, items: { type: Type.STRING } },
      hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
      thumbnailText: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'hookOptions',
      'scriptSections',
      'shotList',
      'title',
      'description',
      'tags',
      'hashtags',
      'thumbnailText',
    ],
  });
}

export async function summarizePublicPage(
  url: string,
  title: string,
  pageText: string
): Promise<{ summary: string; keyPoints: string[] }> {
  const prompt = `Summarize this public webpage clearly and neutrally in plain English. Do not invent facts outside the provided text.

URL: ${url}
TITLE: ${title}
PAGE EXCERPT:
${pageText.slice(0, 6500)}`;

  return generateStructuredJson<{ summary: string; keyPoints: string[] }>(prompt, {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING, description: 'Concise 2-4 sentence summary.' },
      keyPoints: { type: Type.ARRAY, items: { type: Type.STRING }, description: '3-6 crisp bullet points.' },
    },
    required: ['summary', 'keyPoints'],
  });
}

export interface EvolveProposal {
  id: string;
  title: string;
  category: string;
  impact: string;
  rationale: string;
  aiStudioPrompt: string;
}

export async function generateEvolveProposals(focusArea: string): Promise<EvolveProposal[]> {
  const prompt = `You are SENTINEL proposing safe, free-tier, high-value upgrades for yourself so your owner can review and optionally copy any idea as a prompt into Google AI Studio.
Rules:
- Never propose bypassing approvals, storing website passwords, auto-clicking other apps, or paid services.
- Propose 5 concrete, beginner-friendly improvements focused on: ${focusArea || 'mobile HUD UX, productivity tools, offline support, and creator studio workflow'}.
- Each proposal must include a complete, ready-to-paste aiStudioPrompt the owner can paste directly into AI Studio.`;

  const list = await generateStructuredJson<Array<Omit<EvolveProposal, 'id'>>>(prompt, {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        category: { type: Type.STRING },
        impact: { type: Type.STRING },
        rationale: { type: Type.STRING },
        aiStudioPrompt: { type: Type.STRING },
      },
      required: ['title', 'category', 'impact', 'rationale', 'aiStudioPrompt'],
    },
  });

  return (Array.isArray(list) ? list : []).slice(0, 6).map((item, idx) => ({
    id: `evo_${Date.now().toString(36)}_${idx}`,
    title: item.title,
    category: item.category,
    impact: item.impact,
    rationale: item.rationale,
    aiStudioPrompt: item.aiStudioPrompt,
  }));
}

// --- WAVE B: Free Gemini Embeddings (graceful null fallback to BM25) ---
export async function generateFreeEmbedding(text: string): Promise<number[] | null> {
  const ai = getGeminiClient();
  const clean = text.trim().slice(0, 2000);
  if (!ai || !clean) return null;

  for (const model of ['gemini-embedding-2', 'text-embedding-004']) {
    try {
      const res = await ai.models.embedContent({
        model,
        contents: clean,
      });
      const values = res.embeddings?.[0]?.values;
      if (Array.isArray(values) && values.length > 0) {
        return values.slice(0, 512);
      }
    } catch {
      // Try next embedding model or fall back to BM25 silently
    }
  }
  return null;
}

// --- WAVE B: Episodic Chat Summarizer ---
export async function summarizeConversationEpisodic(
  title: string,
  transcript: string
): Promise<{ summary: string; keyTopics: string[] }> {
  const cleanTranscript = transcript.trim().slice(0, 6000);
  if (!cleanTranscript) {
    return { summary: 'Short conversation with no durable highlights.', keyTopics: [] };
  }
  try {
    return await generateStructuredJson<{ summary: string; keyTopics: string[] }>(
      `Create a concise 2-sentence episodic summary and 3-5 topic tags for this conversation. Never include passwords, API keys, or sensitive numbers.

TITLE: ${title.slice(0, 100)}
TRANSCRIPT:
${cleanTranscript}`,
      {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          keyTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['summary', 'keyTopics'],
      }
    );
  } catch {
    return {
      summary: `${title.slice(0, 80)} — ${cleanTranscript.slice(0, 180)}...`,
      keyTopics: title
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4)
        .slice(0, 4),
    };
  }
}

// --- WAVE C: Multi-Agent Supervisor (Bounded Depth <= 2, Final Voice = SENTINEL Persona) ---
export interface MultiAgentReport {
  goal: string;
  depthUsed: number;
  delegations: Array<{
    agentName: string;
    subtask: string;
    contribution: string;
  }>;
  finalAnswer: string;
}

export async function orchestrateMultiAgent(params: {
  goal: string;
  agents: Array<{ name: string; tagline: string; personality: string; rules: string }>;
  sentinelSystemInstruction: string;
}): Promise<MultiAgentReport> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const boundedAgents = params.agents.slice(0, 3);
  const roster =
    boundedAgents.length > 0
      ? boundedAgents
          .map((a, i) => `${i + 1}. ${a.name} (${a.tagline}): ${a.personality.slice(0, 260)}`)
          .join('\n')
      : '1. Strategist: breaks down practical steps\n2. Critic: spots risks, bugs, and edge cases';

  const result = await generateStructuredJson<{
    delegations?: Array<{ agentName?: string; subtask?: string; contribution?: string }>;
    finalAnswer?: string;
  }>(
    `You are SENTINEL's Multi-Agent Supervisor (STRICT MAX RECURSION DEPTH = 2; no sub-agent may spawn further agents; no outside actions or approvals bypassed).

GOAL:
${params.goal.slice(0, 1200)}

AVAILABLE SPECIALIST AGENTS:
${roster}

STEP 1: Assign 2-3 focused subtasks to the specialist agents above and record each agent's concise contribution.
STEP 2: Synthesize the finalAnswer for the user using SENTINEL's active persona & mode voice below:
${params.sentinelSystemInstruction.slice(0, 2200)}`,
    {
      type: Type.OBJECT,
      properties: {
        delegations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              agentName: { type: Type.STRING },
              subtask: { type: Type.STRING },
              contribution: { type: Type.STRING },
            },
            required: ['agentName', 'subtask', 'contribution'],
          },
        },
        finalAnswer: { type: Type.STRING },
      },
      required: ['delegations', 'finalAnswer'],
    }
  );

  return {
    goal: params.goal.slice(0, 300),
    depthUsed: Math.min(2, AGENT_LOOP_LIMITS.maxMultiAgentDepth),
    delegations: (result.delegations ?? []).slice(0, 3).map((d) => ({
      agentName: String(d.agentName || 'Specialist').slice(0, 60),
      subtask: String(d.subtask || '').slice(0, 200),
      contribution: String(d.contribution || '').slice(0, 900),
    })),
    finalAnswer: String(result.finalAnswer || 'Mission synthesized.').slice(0, 5000),
  };
}

// --- WAVE C: Skill Suggestions from Repeated Patterns (Owner Approval Required) ---
export async function suggestSkillFromPatterns(
  recentUserMessages: string[],
  existingSkillNames: string[]
): Promise<{
  name: string;
  description: string;
  instructions: string;
  triggerPhrases: string[];
  detectedPattern: string;
}> {
  const sample = recentUserMessages.slice(0, 12).map((m, i) => `${i + 1}. ${m.slice(0, 180)}`).join('\n');
  const existing = existingSkillNames.slice(0, 20).join(', ');
  const draft = await generateStructuredJson<{
    name?: string;
    description?: string;
    instructions?: string;
    triggerPhrases?: string[];
    detectedPattern?: string;
  }>(
    `Look at the user's recent chat messages and propose ONE high-value reusable SENTINEL Skill that is NOT already in [${existing || 'none'}].
Remember: skills guide formatting and workflow ONLY; they never grant extra permissions.

RECENT MESSAGES:
${sample || 'General daily planning, coding help, and quick research'}`,
    {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        description: { type: Type.STRING },
        instructions: { type: Type.STRING },
        triggerPhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
        detectedPattern: { type: Type.STRING },
      },
      required: ['name', 'description', 'instructions', 'triggerPhrases', 'detectedPattern'],
    }
  );

  return {
    name: String(draft.name || 'Smart Workflow Skill').slice(0, 80),
    description: String(draft.description || 'Suggested from your recent chat patterns.').slice(0, 220),
    instructions: String(draft.instructions || 'Provide concise, structured steps.').slice(0, 2500),
    triggerPhrases: (draft.triggerPhrases ?? [])
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      .slice(0, 6),
    detectedPattern: String(draft.detectedPattern || 'Recurring workflow detected in recent chats.').slice(0, 180),
  };
}
