/**
 * SENTINEL Free Web Research & Safe Page Reader (Steps 2 & 8).
 * - Uses free endpoints only (DuckDuckGo HTML + Wikipedia Search/Summary API fallback).
 * - Strict SSRF protection on every request & redirect hop.
 * - Strict size limit (512 KB) and timeout (10 seconds).
 * - NEVER forwards user API keys, cookies, or memories to external websites.
 */
import type { WebSource } from '../../shared/tools.ts';
import { assertSafePublicUrl } from './ssrfGuard.ts';

const MAX_RESPONSE_BYTES = 512 * 1024; // 512 KB cap
const FETCH_TIMEOUT_MS = 10_000; // 10 seconds cap
const MAX_REDIRECTS = 3;

export interface FetchedPageResult {
  ok: boolean;
  url: string;
  title: string;
  text: string;
  error?: string;
}

export interface SearchResearchResult {
  query: string;
  provider: 'duckduckgo' | 'wikipedia' | 'mixed';
  sources: WebSource[];
  excerpts: Array<{ title: string; url: string; content: string }>;
  note?: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : ' ';
    });
}

function extractTitleAndText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()).slice(0, 180) : '';

  const stripped = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(header|footer|nav)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|br|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const cleaned = decodeHtmlEntities(stripped)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, text: cleaned };
}

async function readResponseWithLimit(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
        }
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  }

  const merged = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * Performs an SSRF-safe public HTTP(S) GET request with manual redirect verification,
 * strict timeout, and strict response byte cap.
 */
export async function safeFetchPublicText(
  rawUrl: string,
  acceptHeader = 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9'
): Promise<{ ok: boolean; finalUrl: string; contentType: string; body: string; error?: string }> {
  let currentUrl = rawUrl.trim();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const safety = await assertSafePublicUrl(currentUrl);
    if (!safety.safe || !safety.normalizedUrl) {
      return {
        ok: false,
        finalUrl: currentUrl,
        contentType: '',
        body: '',
        error: safety.reason || 'URL blocked by safety policy.',
      };
    }
    currentUrl = safety.normalizedUrl;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'SENTINEL-ResearchBot/2.0 (+public-web-reader)',
          Accept: acceptHeader,
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          return {
            ok: false,
            finalUrl: currentUrl,
            contentType: '',
            body: '',
            error: 'Too many redirects or invalid redirect target.',
          };
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (!response.ok) {
        return {
          ok: false,
          finalUrl: currentUrl,
          contentType: response.headers.get('content-type') || '',
          body: '',
          error: `Website returned HTTP ${response.status}.`,
        };
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/') &&
        !contentType.includes('application/json') &&
        !contentType.includes('application/xhtml') &&
        !contentType.includes('application/xml')
      ) {
        return {
          ok: false,
          finalUrl: currentUrl,
          contentType,
          body: '',
          error: `Unsupported content type (${contentType.split(';')[0]}). Only text/HTML pages can be read.`,
        };
      }

      const body = await readResponseWithLimit(response, MAX_RESPONSE_BYTES);
      return { ok: true, finalUrl: currentUrl, contentType, body };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Request timed out after 10 seconds.'
          : err instanceof Error
            ? err.message
            : 'Could not reach that webpage.';
      return { ok: false, finalUrl: currentUrl, contentType: '', body: '', error: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, finalUrl: currentUrl, contentType: '', body: '', error: 'Redirect limit reached.' };
}

export async function readPublicWebpage(rawUrl: string): Promise<FetchedPageResult> {
  const fetched = await safeFetchPublicText(rawUrl);
  if (!fetched.ok) {
    return {
      ok: false,
      url: fetched.finalUrl,
      title: '',
      text: '',
      error: fetched.error,
    };
  }

  if (fetched.contentType.includes('application/json') || fetched.contentType.includes('text/plain')) {
    return {
      ok: true,
      url: fetched.finalUrl,
      title: new URL(fetched.finalUrl).hostname,
      text: fetched.body.slice(0, 8000),
    };
  }

  const { title, text } = extractTitleAndText(fetched.body);
  return {
    ok: true,
    url: fetched.finalUrl,
    title: title || new URL(fetched.finalUrl).hostname,
    text: text.slice(0, 8000),
  };
}

async function searchDuckDuckGoFree(query: string): Promise<WebSource[]> {
  const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const fetched = await safeFetchPublicText(searchUrl, 'text/html');
  if (!fetched.ok || !fetched.body) return [];

  const results: WebSource[] = [];
  const linkRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;

  const snippets: string[] = [];
  let sMatch: RegExpExecArray | null;
  while ((sMatch = snippetRegex.exec(fetched.body)) !== null) {
    const rawSnip = sMatch[1] || sMatch[2] || '';
    snippets.push(decodeHtmlEntities(rawSnip.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()));
  }

  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = linkRegex.exec(fetched.body)) !== null && results.length < 5) {
    let href = decodeHtmlEntities(match[1]);
    const rawTitle = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

    // Unwrap DuckDuckGo redirect links (?uddg=...)
    if (href.includes('uddg=')) {
      try {
        const u = new URL(href.startsWith('//') ? `https:${href}` : href, 'https://duckduckgo.com');
        const unwrapped = u.searchParams.get('uddg');
        if (unwrapped) href = unwrapped;
      } catch {
        // ignore
      }
    } else if (href.startsWith('//')) {
      href = `https:${href}`;
    }

    if (href.startsWith('http://') || href.startsWith('https://')) {
      results.push({
        title: rawTitle.slice(0, 140) || href,
        url: href,
        snippet: (snippets[idx] || '').slice(0, 260),
      });
    }
    idx += 1;
  }

  return results;
}

async function searchWikipediaFree(query: string): Promise<{
  sources: WebSource[];
  excerpts: Array<{ title: string; url: string; content: string }>;
}> {
  const apiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&srlimit=4&format=json&utf8=1`;
  const fetched = await safeFetchPublicText(apiUrl, 'application/json');
  if (!fetched.ok || !fetched.body) return { sources: [], excerpts: [] };

  try {
    const data = JSON.parse(fetched.body) as {
      query?: { search?: Array<{ title: string; snippet?: string }> };
    };
    const items = data.query?.search ?? [];
    const sources: WebSource[] = [];
    const excerpts: Array<{ title: string; url: string; content: string }> = [];

    for (const item of items.slice(0, 3)) {
      const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`;
      const cleanSnippet = decodeHtmlEntities((item.snippet || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      sources.push({
        title: `${item.title} — Wikipedia`,
        url: pageUrl,
        snippet: cleanSnippet.slice(0, 260),
      });

      // Fetch crisp REST summary for top 2 matches
      if (excerpts.length < 2) {
        const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          item.title.replace(/ /g, '_')
        )}`;
        const sumRes = await safeFetchPublicText(sumUrl, 'application/json');
        if (sumRes.ok && sumRes.body) {
          try {
            const sumData = JSON.parse(sumRes.body) as { extract?: string };
            if (sumData.extract) {
              excerpts.push({
                title: `${item.title} — Wikipedia`,
                url: pageUrl,
                content: sumData.extract.slice(0, 2200),
              });
            }
          } catch {
            // ignore
          }
        }
      }
    }

    return { sources, excerpts };
  } catch {
    return { sources: [], excerpts: [] };
  }
}

/**
 * Performs free public web research:
 * 1) Tries DuckDuckGo HTML free search + reads top public page safely.
 * 2) Falls back to / enriches with Wikipedia API if DDG returns empty or rate-limits.
 */
export async function searchWebFree(query: string): Promise<SearchResearchResult> {
  const cleanQuery = query.trim().slice(0, 300);
  if (!cleanQuery) {
    return { query: '', provider: 'wikipedia', sources: [], excerpts: [], note: 'Empty search query.' };
  }

  const ddgSources = await searchDuckDuckGoFree(cleanQuery);
  const excerpts: Array<{ title: string; url: string; content: string }> = [];

  if (ddgSources.length > 0) {
    // Safely read top 2 public pages for grounded content
    for (const src of ddgSources.slice(0, 2)) {
      const page = await readPublicWebpage(src.url);
      if (page.ok && page.text.length > 120) {
        excerpts.push({
          title: page.title || src.title,
          url: page.url,
          content: page.text.slice(0, 2500),
        });
      }
    }

    // If DuckDuckGo snippets exist but pages couldn't be read, supplement with Wikipedia
    if (excerpts.length === 0) {
      const wiki = await searchWikipediaFree(cleanQuery);
      return {
        query: cleanQuery,
        provider: wiki.sources.length > 0 ? 'mixed' : 'duckduckgo',
        sources: [...ddgSources.slice(0, 4), ...wiki.sources.slice(0, 2)],
        excerpts: wiki.excerpts,
      };
    }

    return {
      query: cleanQuery,
      provider: 'duckduckgo',
      sources: ddgSources,
      excerpts,
    };
  }

  // Fallback to Wikipedia API (100% free & reliable)
  const wiki = await searchWikipediaFree(cleanQuery);
  return {
    query: cleanQuery,
    provider: 'wikipedia',
    sources: wiki.sources,
    excerpts: wiki.excerpts,
    note:
      wiki.sources.length === 0
        ? 'No public search results found. You can also paste any public URL directly for SENTINEL to read.'
        : 'Used free Wikipedia API fallback for reliable public sources.',
  };
}
