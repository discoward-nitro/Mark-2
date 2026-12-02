/**
 * Safe Server-Side Public GitHub Repository ZIP Fetcher (Item 4).
 *
 * Security Invariants:
 * - Strictly allowlists ONLY github.com, codeload.github.com, and api.github.com.
 * - Manually inspects every redirect hop against the allowlist AND assertSafePublicUrl (SSRF guard).
 * - Enforces a strict 8 MB download cap and 15s request timeout.
 * - Never unzips or executes anything on the server; returns base64 ZIP bytes for safe browser
 *   extraction and security review via fflate.
 */
import { assertSafePublicUrl } from './ssrfGuard.ts';

const ALLOWED_GITHUB_HOSTS = new Set([
  'github.com',
  'www.github.com',
  'codeload.github.com',
  'api.github.com',
]);

const MAX_ZIP_BYTES = 8 * 1024 * 1024; // 8 MB hard limit
const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 4;

export interface GitHubZipFetchResult {
  ok: boolean;
  error?: string;
  base64Zip?: string;
  filename?: string;
  repoLabel?: string;
  byteSize?: number;
}

function isAllowedGitHubHost(hostname: string): boolean {
  return ALLOWED_GITHUB_HOSTS.has(hostname.toLowerCase());
}

async function fetchAllowlistedUrl(
  url: string,
  accept: string
): Promise<{ ok: true; response: Response } | { ok: false; error: string }> {
  let currentUrl = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let parsed: URL;
    try {
      parsed = new URL(currentUrl);
    } catch {
      return { ok: false, error: 'Invalid GitHub URL format.' };
    }

    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only HTTPS GitHub URLs are permitted.' };
    }

    if (!isAllowedGitHubHost(parsed.hostname)) {
      return {
        ok: false,
        error: `Blocked non-GitHub host "${parsed.hostname}". Only github.com, codeload.github.com, and api.github.com are allowed.`,
      };
    }

    const ssrf = await assertSafePublicUrl(parsed.toString());
    if (!ssrf.safe) {
      return { ok: false, error: `SSRF guard blocked target: ${ssrf.reason || 'unsafe host'}` };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: accept,
          'User-Agent': 'SENTINEL-SkillImporter/1.0',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          return { ok: false, error: 'GitHub returned an empty redirect.' };
        }
        currentUrl = new URL(location, parsed).toString();
        continue;
      }

      return { ok: true, response: res };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { ok: false, error: 'GitHub download timed out after 15 seconds.' };
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Network error fetching GitHub archive.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, error: 'Too many redirects while fetching GitHub archive.' };
}

function parseGitHubRepoUrl(rawUrl: string): {
  ok: true;
  owner: string;
  repo: string;
  branch?: string;
  directZipUrl?: string;
} | { ok: false; error: string } {
  const cleaned = rawUrl.trim();
  if (!cleaned || cleaned.length > 400) {
    return { ok: false, error: 'Enter a valid public GitHub repository URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned.startsWith('http') ? cleaned : `https://${cleaned}`);
  } catch {
    return { ok: false, error: 'Invalid URL. Example: https://github.com/owner/repo' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only https:// GitHub URLs are supported.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!isAllowedGitHubHost(host)) {
    return {
      ok: false,
      error: `Only public GitHub URLs (github.com / codeload.github.com) are allowed, not "${host}".`,
    };
  }

  const parts = parsed.pathname.split('/').filter(Boolean);
  if (parts.length < 2) {
    return { ok: false, error: 'Include both owner and repository name (e.g. https://github.com/owner/repo).' };
  }

  const owner = parts[0].replace(/[^a-zA-Z0-9_.-]/g, '');
  const repo = parts[1].replace(/\.git$/i, '').replace(/[^a-zA-Z0-9_.-]/g, '');
  if (!owner || !repo) {
    return { ok: false, error: 'Could not parse GitHub owner/repo name.' };
  }

  // Direct codeload zip URL
  if (host === 'codeload.github.com' && parts[2] === 'zip') {
    return { ok: true, owner, repo, directZipUrl: parsed.toString() };
  }

  // github.com/owner/repo/tree/branch or /archive/refs/heads/branch.zip
  let branch: string | undefined;
  if (parts[2] === 'tree' && parts[3]) {
    branch = parts[3].replace(/[^a-zA-Z0-9._/-]/g, '');
  } else if (parts[2] === 'archive' && parts[parts.length - 1]?.endsWith('.zip')) {
    return { ok: true, owner, repo, directZipUrl: parsed.toString() };
  }

  return { ok: true, owner, repo, branch };
}

async function readResponseWithSizeLimit(
  response: Response
): Promise<{ ok: true; buffer: Buffer } | { ok: false; error: string }> {
  const declaredLen = Number(response.headers.get('content-length') || 0);
  if (declaredLen > MAX_ZIP_BYTES) {
    return {
      ok: false,
      error: `Repository archive is too large (${(declaredLen / (1024 * 1024)).toFixed(1)} MB). Max allowed is 8 MB.`,
    };
  }

  if (!response.body) {
    return { ok: false, error: 'GitHub returned an empty response body.' };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_ZIP_BYTES) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          error: 'Repository archive exceeded the 8 MB safety size limit and was stopped.',
        };
      }
      chunks.push(value);
    }
  }

  return { ok: true, buffer: Buffer.concat(chunks) };
}

export async function fetchPublicGitHubRepoZip(rawUrl: string): Promise<GitHubZipFetchResult> {
  const parsed = parseGitHubRepoUrl(rawUrl);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  const { owner, repo } = parsed;
  const repoLabel = `${owner}/${repo}`;
  const candidateUrls: string[] = [];

  if (parsed.directZipUrl) {
    candidateUrls.push(parsed.directZipUrl);
  } else if (parsed.branch) {
    candidateUrls.push(
      `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zip/refs/heads/${encodeURIComponent(parsed.branch)}`
    );
  } else {
    // Query api.github.com to find exact default branch, with graceful fallback to main/master
    const metaRes = await fetchAllowlistedUrl(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      'application/vnd.github+json'
    );
    let defaultBranch = '';
    if (metaRes.ok && metaRes.response.ok) {
      const json = (await metaRes.response.json().catch(() => null)) as {
        default_branch?: string;
        size?: number;
      } | null;
      if (json && typeof json.size === 'number' && json.size > 16_000) {
        return {
          ok: false,
          error: `Repository "${repoLabel}" is too large (~${(json.size / 1024).toFixed(1)} MB) for safe skill import (max 8 MB ZIP).`,
        };
      }
      if (json && typeof json.default_branch === 'string' && json.default_branch.trim()) {
        defaultBranch = json.default_branch.trim();
      }
    }
    if (defaultBranch) {
      candidateUrls.push(
        `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zip/refs/heads/${encodeURIComponent(defaultBranch)}`
      );
    }
    for (const fallbackBranch of ['main', 'master']) {
      if (fallbackBranch !== defaultBranch) {
        candidateUrls.push(
          `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zip/refs/heads/${fallbackBranch}`
        );
      }
    }
  }

  let lastError = `Could not download ZIP archive for ${repoLabel}. Make sure the repository is public.`;
  for (const zipUrl of candidateUrls) {
    const resWrap = await fetchAllowlistedUrl(zipUrl, 'application/zip, application/octet-stream');
    if (!resWrap.ok) {
      lastError = resWrap.error;
      continue;
    }
    const { response } = resWrap;
    if (response.status === 404) {
      lastError = `Repository or branch not found on GitHub (${repoLabel}). Confirm it is public.`;
      continue;
    }
    if (!response.ok) {
      lastError = `GitHub returned HTTP ${response.status} while downloading ${repoLabel}.`;
      continue;
    }

    const bodyRead = await readResponseWithSizeLimit(response);
    if (!bodyRead.ok) {
      return { ok: false, error: bodyRead.error };
    }

    // Verify ZIP magic bytes (PK\x03\x04)
    if (
      bodyRead.buffer.length < 4 ||
      bodyRead.buffer[0] !== 0x50 ||
      bodyRead.buffer[1] !== 0x4b
    ) {
      return { ok: false, error: 'Downloaded file is not a valid ZIP archive.' };
    }

    return {
      ok: true,
      base64Zip: bodyRead.buffer.toString('base64'),
      filename: `${repo}.zip`,
      repoLabel,
      byteSize: bodyRead.buffer.length,
    };
  }

  return { ok: false, error: lastError };
}
