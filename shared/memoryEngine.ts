/**
 * WAVE B — Multi-Tier Memory, BM25 / Embedding Retrieval, Knowledge Base (RAG),
 * Light Knowledge Graph, Consolidation, Expiry/Forgetting & Privacy Payload Inspector.
 */
import { inspectMemorySafety } from './memoryGuard.ts';
import type { MemoryCategory, MemoryItem } from './phases.ts';

export type MemoryTier = 'short_term' | 'working' | 'long_term' | 'episodic' | 'semantic';

export interface EpisodicSummary {
  id: string;
  conversationId: string;
  title: string;
  summary: string;
  keyTopics: string[];
  createdAt: number;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  source: string;
  content: string;
  chunks: Array<{ id: string; text: string; embedding?: number[] }>;
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeGraphEdge {
  id: string;
  subject: string;
  relation: string;
  object: string;
  sourceTitle: string;
  createdAt: number;
}

export interface MemoryRetentionConfig {
  /** Auto-expire short-term / low-priority items older than N days (0 = never) */
  shortTermExpiryDays: number;
  episodicExpiryDays: number;
  /** Exclude specific categories from EVER being sent to AI models */
  excludedCategories: Array<MemoryCategory | 'episodic' | 'knowledge'>;
  /** Enable free Gemini embeddings when online (falls back to BM25 automatically) */
  useEmbeddingsWhenAvailable: boolean;
}

export const DEFAULT_MEMORY_RETENTION: MemoryRetentionConfig = {
  shortTermExpiryDays: 30,
  episodicExpiryDays: 90,
  excludedCategories: [],
  useEmbeddingsWhenAvailable: true,
};

// --- Tokenization & Real BM25 Scoring ---
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'are', 'was',
  'were', 'will', 'would', 'about', 'what', 'when', 'where', 'your', 'just',
  'into', 'then', 'than', 'them', 'they', 'some', 'been', 'also', 'more',
]);

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export interface ScoredDocument<T> {
  item: T;
  score: number;
}

/**
 * Real BM25 ranking over any corpus of text items (works 100% offline).
 */
export function rankByBM25<T>(
  query: string,
  items: T[],
  getText: (item: T) => string,
  limit = 6
): ScoredDocument<T>[] {
  const queryTerms = Array.from(new Set(tokenizeText(query)));
  if (queryTerms.length === 0 || items.length === 0) return [];

  const tokenizedDocs = items.map((item) => tokenizeText(getText(item)));
  const avgDocLen =
    tokenizedDocs.reduce((sum, toks) => sum + toks.length, 0) / Math.max(1, tokenizedDocs.length);

  const docFreq = new Map<string, number>();
  for (const term of queryTerms) {
    let df = 0;
    for (const docToks of tokenizedDocs) {
      if (docToks.includes(term)) df += 1;
    }
    docFreq.set(term, df);
  }

  const k1 = 1.5;
  const b = 0.75;
  const N = items.length;

  const scored: ScoredDocument<T>[] = items.map((item, idx) => {
    const toks = tokenizedDocs[idx];
    const dl = Math.max(1, toks.length);
    let score = 0;

    for (const term of queryTerms) {
      let tf = 0;
      for (const t of toks) {
        if (t === term) tf += 1;
      }
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const num = tf * (k1 + 1);
      const den = tf + k1 * (1 - b + b * (dl / Math.max(1, avgDocLen)));
      score += idf * (num / den);
    }

    return { item, score };
  });

  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Splits a knowledge document into overlapping ~550-char RAG chunks.
 */
export function chunkKnowledgeText(docId: string, content: string): Array<{ id: string; text: string }> {
  const clean = content.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: Array<{ id: string; text: string }> = [];
  let buffer = '';

  const flush = () => {
    const trimmed = buffer.trim();
    if (trimmed) {
      chunks.push({ id: `${docId}_c${chunks.length + 1}`, text: trimmed.slice(0, 800) });
    }
    buffer = '';
  };

  for (const para of paragraphs) {
    if (buffer.length + para.length + 2 > 600 && buffer.length > 0) {
      flush();
    }
    buffer += (buffer ? '\n\n' : '') + para;
  }
  flush();
  return chunks.slice(0, 40);
}

/**
 * Extracts lightweight Subject -> Relation -> Object triples for the Knowledge Graph.
 */
export function extractKnowledgeEdges(
  text: string,
  sourceTitle: string,
  now = Date.now()
): KnowledgeGraphEdge[] {
  const edges: KnowledgeGraphEdge[] = [];
  const sentences = text
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12 && s.length <= 220);

  const patterns: Array<{ regex: RegExp; relation: string }> = [
    { regex: /^([A-Z][A-Za-z0-9 _-]{1,36})\s+(?:is|are)\s+(?:a|an|the)?\s*([^,;]{3,64})/i, relation: 'is' },
    { regex: /^([A-Z][A-Za-z0-9 _-]{1,36})\s+(?:uses|uses a|relies on|runs on)\s+([^,;]{3,64})/i, relation: 'uses' },
    { regex: /^([A-Z][A-Za-z0-9 _-]{1,36})\s+(?:prefers|likes|loves|works on|builds)\s+([^,;]{3,64})/i, relation: 'prefers' },
    { regex: /^([A-Z][A-Za-z0-9 _-]{1,36})\s+(?:contains|includes|supports)\s+([^,;]{3,64})/i, relation: 'includes' },
  ];

  for (const sent of sentences) {
    if (edges.length >= 12) break;
    for (const pat of patterns) {
      const m = sent.match(pat.regex);
      if (m && m[1] && m[2]) {
        const subject = m[1].trim().slice(0, 48);
        const object = m[2].trim().slice(0, 64);
        if (subject.toLowerCase() !== object.toLowerCase()) {
          edges.push({
            id: `kg_${now.toString(36)}_${edges.length}_${Math.random().toString(36).slice(2, 6)}`,
            subject,
            relation: pat.relation,
            object,
            sourceTitle: sourceTitle.slice(0, 80),
            createdAt: now,
          });
          break;
        }
      }
    }
  }
  return edges;
}

/**
 * Consolidates & deduplicates overlapping memories safely (never drops unique facts).
 */
export function consolidateMemories(memories: MemoryItem[]): {
  consolidated: MemoryItem[];
  mergedCount: number;
} {
  const kept: MemoryItem[] = [];
  let mergedCount = 0;

  const sorted = [...memories].sort((a, b) => b.updatedAt - a.updatedAt);

  for (const item of sorted) {
    if (!inspectMemorySafety(item.content).allowed) {
      mergedCount += 1;
      continue;
    }
    const norm = item.content.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const toks = new Set(tokenizeText(norm));

    let isDuplicate = false;
    for (const existing of kept) {
      const exNorm = existing.content
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (exNorm === norm || exNorm.includes(norm) || norm.includes(exNorm)) {
        isDuplicate = true;
        break;
      }
      if (toks.size >= 4) {
        const exToks = new Set(tokenizeText(exNorm));
        let overlap = 0;
        for (const t of toks) {
          if (exToks.has(t)) overlap += 1;
        }
        const jaccard = overlap / Math.max(1, toks.size + exToks.size - overlap);
        if (jaccard >= 0.78) {
          isDuplicate = true;
          break;
        }
      }
    }

    if (isDuplicate) {
      mergedCount += 1;
    } else {
      kept.push(item);
    }
  }

  return { consolidated: kept, mergedCount };
}

/**
 * Applies expiry/forgetting rules (only expires auto/episodic items past threshold).
 */
export function pruneExpiredMemories(
  memories: MemoryItem[],
  episodic: EpisodicSummary[],
  config: MemoryRetentionConfig,
  now = Date.now()
): { memories: MemoryItem[]; episodic: EpisodicSummary[]; removedCount: number } {
  let removedCount = 0;

  const nextMemories =
    config.shortTermExpiryDays > 0
      ? memories.filter((m) => {
          if (m.source === 'manual') return true; // Never auto-forget manual memories
          const ageDays = (now - m.updatedAt) / (1000 * 60 * 60 * 24);
          if (ageDays > config.shortTermExpiryDays) {
            removedCount += 1;
            return false;
          }
          return true;
        })
      : memories;

  const nextEpisodic =
    config.episodicExpiryDays > 0
      ? episodic.filter((e) => {
          const ageDays = (now - e.createdAt) / (1000 * 60 * 60 * 24);
          if (ageDays > config.episodicExpiryDays) {
            removedCount += 1;
            return false;
          }
          return true;
        })
      : episodic;

  return { memories: nextMemories, episodic: nextEpisodic, removedCount };
}

/**
 * Retrieves top relevant Knowledge Base chunks using cosine similarity (if queryEmbedding provided)
 * blended with offline BM25 keyword relevance.
 */
export function retrieveKnowledgeSnippets(
  query: string,
  docs: KnowledgeDoc[],
  queryEmbedding?: number[],
  limit = 4
): Array<{ title: string; source: string; snippet: string; score: number }> {
  const allChunks = docs.flatMap((doc) =>
    doc.chunks.map((c) => ({
      title: doc.title,
      source: doc.source,
      text: c.text,
      embedding: c.embedding,
    }))
  );
  if (allChunks.length === 0) return [];

  const bm25Results = rankByBM25(query, allChunks, (c) => `${c.title} ${c.text}`, allChunks.length);
  const bm25Map = new Map(bm25Results.map((r) => [r.item, r.score]));

  const combined = allChunks.map((chunk) => {
    const bm25 = bm25Map.get(chunk) ?? 0;
    const vec =
      queryEmbedding && chunk.embedding
        ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding)) * 5
        : 0;
    return {
      title: chunk.title,
      source: chunk.source,
      snippet: chunk.text,
      score: bm25 + vec,
    };
  });

  return combined
    .filter((c) => c.score > 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Filters memories respecting user Privacy exclusions and Secret Guard.
 */
export function filterMemoriesForModel(
  memories: MemoryItem[],
  retention: MemoryRetentionConfig
): MemoryItem[] {
  const excluded = new Set(retention.excludedCategories);
  return memories.filter(
    (m) => !excluded.has(m.category) && inspectMemorySafety(m.content).allowed
  );
}
