/**
 * Strict SSRF-Protected Public GitHub Repo ZIP Fetcher for SENTINEL Skills Importer.
 * - Allowlists ONLY https:// on github.com, api.github.com, and codeload.github.com.
 * - Re-validates EVERY redirect hop against both the host allowlist and assertSafePublicUrl.
 * - Enforces strict download size limit (8 MB) and timeout (15s).
 * - Never sends user secrets, cookies, or local memories to GitHub.
 */
import { assertSafePublicUrl } from './ssrfGuard.ts';

const ALLOWED_GITHUB_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'codeload.github.com',
]);

const MAX_ZIP_BYTES = 8 * 1024 * 1024; // 8 MB strict cap
const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 4;

export interface ParsedGitHubSource {
  owner: string;
  repo: string;
  branch?: string;
  subPath?: string;
  canonicalUrl: string;
}

export function parseGitHubRepoInput(
  rawInput: string
): { ok: true; parsed: ParsedGitHubSource } | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 400) {
    return { ok: false, error: 'Please enter a valid public GitHub repository URL.' };
  }

  // Allow shorthand "owner/repo"
  let normalized = trimmed;
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)) {
    normalized = `https://github.com/${trimmed}`;
  } else if (!/^https?:\/\//i.test(trimmed)) {
    normalized = `https://${trimmed}`;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalized);
  } catch {
    return { ok: false, error: 'Invalid GitHub URL format.' };
  }

  if (parsedUrl.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS GitHub URLs are permitted.' };
  }

  if (parsedUrl.username || parsedUrl.password) {
    return { ok: false, error: 'Embedded credentials in URLs are blocked.' };
  }

  const host = parsedUrl.hostname.toLowerCase();
  if (!ALLOWED_GITHUB_HOSTS.has(host)) {
    return {
      ok: false,
      error: 'Only public github.com, api.github.com, or codeload.github.com URLs are allowed.',
    };
  }

  const parts = parsedUrl.pathname
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length < 2) {
    return { ok: false, error: 'URL must include both repository owner and name (github.com/owner/repo).' };
  }

  let owner = '';
  let repo = '';
  let branch: string | undefined;
  let subPath: string | undefined;

  if (host === 'api.github.com' && parts[0] === 'repos' && parts.length >= 3) {
    owner = parts[1];
    repo = parts[2].replace(/\.git$/i, '');
    if (parts[3] === 'zipball' && parts[4]) {
      branch = parts.slice(4).join('/');
    }
  } else {
    owner = parts[0];
    repo = parts[1].replace(/\.git$/i, '');
    if ((parts[2] === 'tree' || parts[2] === 'blob') && parts[3]) {
      branch = parts[3];
      if (parts.length > 4) {
        subPath = parts.slice(4).join('/');
      }
    }
  }

  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repo)) {
    return { ok: false, error: 'Repository owner or name contains unsupported characters.' };
  }

  if (branch && (!/^[A-Za-z0-9_./-]{1,120}$/.test(branch) || branch.includes('..'))) {
    return { ok: false, error: 'Invalid GitHub branch or ref name.' };
  }

  if (subPath && (subPath.includes('..') || subPath.length > 220)) {
    return { ok: false, error: 'Invalid repository subpath.' };
  }

  return {
    ok: true,
    parsed: {
      owner,
      repo,
      branch,
      subPath,
      canonicalUrl: `https://github.com/${owner}/${repo}${branch ? `/tree/${branch}${subPath ? `/${subPath}` : ''}` : ''}`,
    },
  };
}

async function readBinaryWithLimit(
  response: Response,
  maxBytes: number
): Promise<{ ok: true; buffer: Buffer } | { ok: false; error: string }> {
  const declaredLen = Number(response.headers.get('content-length') || 0);
  if (declaredLen > maxBytes) {
    return {
      ok: false,
      error: `Repository archive exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit.`,
    };
  }

  if (!response.body) {
    return { ok: false, error: 'Empty response from GitHub.' };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return {
          ok: false,
          error: `Repository archive exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB size limit.`,
        };
      }
      chunks.push(value);
    }
  }

  return { ok: true, buffer: Buffer.concat(chunks) };
}

export async function fetchGitHubRepoZip(rawUrl: string): Promise<
  | {
      ok: true;
      zipBuffer: Buffer;
      repoLabel: string;
      canonicalUrl: string;
      subPath?: string;
    }
  | { ok: false; error: string; statusCode?: number }
> {
  const parsedRes = parseGitHubRepoInput(rawUrl);
  if (!parsedRes.ok) {
    return { ok: false, error: parsedRes.error, statusCode: 400 };
  }

  const { owner, repo, branch, subPath, canonicalUrl } = parsedRes.parsed;
  const startUrl = branch
    ? `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball/${encodeURIComponent(branch)}`
    : `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball`;

  let currentUrl = startUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const safety = await assertSafePublicUrl(currentUrl);
      if (!safety.safe || !safety.normalizedUrl) {
        return { ok: false, error: safety.reason || 'URL blocked by security policy.', statusCode: 400 };
      }

      const hopParsed = new URL(safety.normalizedUrl);
      const hopHost = hopParsed.hostname.toLowerCase();
      if (hopParsed.protocol !== 'https:' || !ALLOWED_GITHUB_HOSTS.has(hopHost)) {
        return {
          ok: false,
          error: `Blocked redirect to non-GitHub host (${hopHost}).`,
          statusCode: 400,
        };
      }

      const res = await fetch(safety.normalizedUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'SENTINEL-Skill-Importer/1.0',
          Accept: 'application/vnd.github+json, application/zip, application/octet-stream',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          return { ok: false, error: 'GitHub returned an incomplete redirect.', statusCode: 502 };
        }
        currentUrl = new URL(location, safety.normalizedUrl).toString();
        continue;
      }

      if (res.status === 404) {
        return {
          ok: false,
          error: 'Public GitHub repository or branch not found (404). Make sure the repo is public.',
          statusCode: 404,
        };
      }
      if (res.status === 403 || res.status === 429) {
        return {
          ok: false,
          error: 'GitHub rate limit reached. Wait a moment or download the .zip and import it locally.',
          statusCode: 429,
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          error: `GitHub returned HTTP ${res.status} while downloading the archive.`,
          statusCode: 502,
        };
      }

      const readRes = await readBinaryWithLimit(res, MAX_ZIP_BYTES);
      if (!readRes.ok) {
        return { ok: false, error: readRes.error, statusCode: 413 };
      }

      // Verify ZIP magic bytes ("PK")
      if (readRes.buffer.length < 4 || readRes.buffer[0] !== 0x50 || readRes.buffer[1] !== 0x4b) {
        return {
          ok: false,
          error: 'Downloaded response was not a valid ZIP archive.',
          statusCode: 502,
        };
      }

      return {
        ok: true,
        zipBuffer: readRes.buffer,
        repoLabel: `${owner}/${repo}${branch ? `@${branch}` : ''}`,
        canonicalUrl,
        subPath,
      };
    }

    return { ok: false, error: 'Too many redirects from GitHub.', statusCode: 502 };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        error: 'Timed out downloading the GitHub repository archive (15s limit).',
        statusCode: 504,
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error fetching GitHub archive.',
      statusCode: 502,
    };
  } finally {
    clearTimeout(timer);
  }
}
