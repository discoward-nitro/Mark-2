/**
 * Multi-Provider AI Router with Automatic 429/503 Fallback.
 *
 * Primary: Gemini API free-tier models via @google/genai (server-side only).
 * Optional free fallbacks: Groq, OpenRouter (free models), and local Ollama.
 * If the selected model returns 429, 503, 5xx, or a transient failure, the router
 * automatically falls back to the next available model/provider in the chain.
 */
import { GoogleGenAI, Type } from '@google/genai';
import { inspectMemorySafety } from '../../shared/memoryGuard.ts';
import type { AvailableModelOption, MemoryCategory } from '../../shared/phases.ts';

export interface ChatTurnInput {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamChatParams {
  preferredModel: string;
  systemInstruction: string;
  history: ChatTurnInput[];
  userMessage: string;
  signal?: AbortSignal;
}

export interface StreamEvent {
  type: 'meta' | 'chunk' | 'done';
  modelId?: string;
  modelLabel?: string;
  provider?: string;
  fallbackFrom?: string;
  text?: string;
}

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

  return [
    {
      id: 'gemini-4-hydrogen',
      label: 'Gemini 4 Flash',
      provider: 'gemini',
      tier: 'free',
      available: hasGemini,
      description: 'Fast, sharp everyday free-tier model (recommended primary).',
    },
    {
      id: 'gemini-3.1-flash-lite',
      label: 'Gemini 3.1 Flash Lite',
      provider: 'gemini',
      tier: 'free',
      available: hasGemini,
      description: 'Ultra-lightweight Gemini free-tier fallback for high speed.',
    },
    {
      id: `groq:${groqModel}`,
      label: `Groq (${groqModel})`,
      provider: 'groq',
      tier: 'free',
      available: hasGroq,
      description: 'Optional free-tier OpenAI-compatible fallback via GROQ_API_KEY.',
    },
    {
      id: `openrouter:${openRouterModel}`,
      label: `OpenRouter Free`,
      provider: 'openrouter',
      tier: 'free',
      available: hasOpenRouter,
      description: 'Optional free OpenRouter route via OPENROUTER_API_KEY.',
    },
    {
      id: `ollama:${ollamaModel}`,
      label: `Ollama Local (${ollamaModel})`,
      provider: 'ollama',
      tier: 'local',
      available: hasOllama,
      description: 'Optional local private model via OLLAMA_BASE_URL.',
    },
  ];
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

async function* streamFromGemini(
  modelId: string,
  params: StreamChatParams
): AsyncGenerator<string, void, unknown> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const contents = [
    ...params.history.slice(-24).map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    })),
    {
      role: 'user',
      parts: [{ text: params.userMessage }],
    },
  ];

  const stream = await ai.models.generateContentStream({
    model: modelId,
    contents,
    config: {
      systemInstruction: params.systemInstruction,
    },
  });

  for await (const chunk of stream) {
    if (params.signal?.aborted) break;
    if (chunk.text) {
      yield chunk.text;
    }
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
        // Ignore partial non-JSON SSE keepalives
      }
    }
  }
}

function buildFallbackChain(preferredModelId: string): AvailableModelOption[] {
  const available = getAvailableModels().filter((m) => m.available);
  if (available.length === 0) return [];

  const chosen = available.find((m) => m.id === preferredModelId);
  const rest = available.filter((m) => m.id !== preferredModelId);
  return chosen ? [chosen, ...rest] : available;
}

export async function* streamChatWithFallback(
  params: StreamChatParams
): AsyncGenerator<StreamEvent, void, unknown> {
  const chain = buildFallbackChain(params.preferredModel);
  if (chain.length === 0) {
    throw new Error('No AI provider is configured. Set GEMINI_API_KEY in server secrets.');
  }

  let lastError: unknown = null;
  const primaryLabel = chain[0].label;

  for (let i = 0; i < chain.length; i += 1) {
    const candidate = chain[i];
    let emittedAnyToken = false;

    try {
      let generator: AsyncGenerator<string, void, unknown>;

      if (candidate.provider === 'gemini') {
        generator = streamFromGemini(candidate.id, params);
      } else if (candidate.provider === 'groq') {
        const modelName = candidate.id.replace(/^groq:/, '');
        generator = streamFromOpenAICompatible(
          'https://api.groq.com/openai/v1/chat/completions',
          process.env.GROQ_API_KEY?.trim(),
          modelName,
          params
        );
      } else if (candidate.provider === 'openrouter') {
        const modelName = candidate.id.replace(/^openrouter:/, '');
        generator = streamFromOpenAICompatible(
          'https://openrouter.ai/api/v1/chat/completions',
          process.env.OPENROUTER_API_KEY?.trim(),
          modelName,
          params,
          { 'X-Title': 'SENTINEL Assistant' }
        );
      } else {
        const base = (process.env.OLLAMA_BASE_URL?.trim() || '').replace(/\/+$/, '');
        const modelName = candidate.id.replace(/^ollama:/, '');
        generator = streamFromOpenAICompatible(
          `${base}/v1/chat/completions`,
          undefined,
          modelName,
          params
        );
      }

      for await (const textChunk of generator) {
        if (!emittedAnyToken) {
          emittedAnyToken = true;
          yield {
            type: 'meta',
            modelId: candidate.id,
            modelLabel: candidate.label,
            provider: candidate.provider,
            fallbackFrom: i > 0 ? primaryLabel : undefined,
          };
        }
        yield { type: 'chunk', text: textChunk };
      }

      if (!emittedAnyToken) {
        yield {
          type: 'meta',
          modelId: candidate.id,
          modelLabel: candidate.label,
          provider: candidate.provider,
          fallbackFrom: i > 0 ? primaryLabel : undefined,
        };
      }
      yield { type: 'done' };
      return;
    } catch (err) {
      lastError = err;
      if (params.signal?.aborted) {
        return;
      }
      // Only fall back if we haven't streamed partial text yet and the error is retryable
      if (!emittedAnyToken && isRetryableProviderError(err) && i < chain.length - 1) {
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('All configured AI providers failed.');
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
  // Pre-screen the user message itself if it's obviously too short
  if (userMessage.trim().length < 8) {
    return { accepted: [], rejectedCount: 0 };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return { accepted: [], rejectedCount: 0 };
  }

  const existingPreview = existingMemories.slice(0, 30).join('\n- ');
  const prompt = `Analyze the user's message below and extract ONLY durable, genuinely useful personal facts, preferences, ongoing projects, or habits worth remembering in future chats.

STRICT RULES:
- Return an empty array [] for greetings, small talk, temporary questions, or anything already covered in EXISTING MEMORIES.
- NEVER extract passwords, PINs, API keys, tokens, credit/debit card numbers, bank details, SSNs, passport numbers, or government IDs.
- Keep each extracted fact short (under 140 characters), clear, and written in third person (e.g., "Prefers dark roast pour-over coffee").

EXISTING MEMORIES:
${existingPreview ? `- ${existingPreview}` : '(none)'}

USER MESSAGE:
${userMessage}`;

  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                content: { type: Type.STRING, description: 'Concise fact or preference.' },
                category: {
                  type: Type.STRING,
                  description: 'One of: preference, fact, project, habit, other',
                },
              },
              required: ['content', 'category'],
            },
          },
        },
      });

      const raw = (response.text ?? '[]').trim();
      const parsed = JSON.parse(raw) as Array<{ content?: string; category?: string }>;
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
    } catch (err) {
      if (isRetryableProviderError(err)) {
        continue;
      }
      return { accepted: [], rejectedCount: 0 };
    }
  }

  return { accepted: [], rejectedCount: 0 };
}
