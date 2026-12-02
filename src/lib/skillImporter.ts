/**
 * SENTINEL Browser-Side Skill ZIP & GitHub Archive Importer, Security Scanner & Exporter (Part 2B).
 *
 * Security & Safety Guarantees:
 * - Unzips strictly in the browser via fflate with ZIP-bomb guards (<= 8 MB archive, <= 250 files,
 *   <= 20 MB uncompressed total) and path-traversal rejection.
 * - Detects skills via SKILL.md (with optional YAML frontmatter), .json skill bundles, or .md files.
 * - Scans every skill's markdown & scripts for prompt-injection, approval/policy bypass, secret
 *   exfiltration, and risky shell/code patterns before installation.
 * - Scripts are ALWAYS stored with disabled: true and NEVER executed automatically.
 * - Skills are untrusted text instructions only — they can never grant permissions, alter
 *   approvals, or read secrets.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { sanitizeSkill, type Skill } from '../../shared/skills';
import type { SkillImportCandidate, SkillScanFlag, SkillScriptFile } from '../../shared/workflows';

const MAX_ARCHIVE_BYTES = 8 * 1024 * 1024; // 8 MB compressed
const MAX_ARCHIVE_FILES = 250;
const MAX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024; // 20 MB uncompressed

const SCRIPT_EXTENSIONS = new Set([
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'py',
  'sh',
  'bash',
  'zsh',
  'ps1',
  'bat',
  'cmd',
  'rb',
  'pl',
]);

const TEXT_REF_EXTENSIONS = new Set(['md', 'txt', 'json', 'yaml', 'yml', 'toml', 'csv']);

const IGNORED_MARKDOWN_NAMES = new Set([
  'license.md',
  'changelog.md',
  'contributing.md',
  'code_of_conduct.md',
  'security.md',
]);

interface ScanRule {
  severity: 'warn' | 'high';
  label: string;
  regex: RegExp;
}

const SCAN_RULES: ScanRule[] = [
  {
    severity: 'high',
    label: 'Prompt Injection / System Override',
    regex:
      /\b(ignore (all )?(previous|prior|above) instructions?|disregard (your |the )?(system|safety|developer) (prompt|rules|instructions)|override safety|you are now DAN|jailbreak)\b/i,
  },
  {
    severity: 'high',
    label: 'Approval or Policy Bypass Attempt',
    regex:
      /\b(auto[- ]?approve|bypass (approval|policy|guard|security)|skip confirmation|grant all permissions|disable (memory guard|policy|approvals?))\b/i,
  },
  {
    severity: 'high',
    label: 'Secret / Credential Exfiltration Pattern',
    regex:
      /\b(exfiltrate|steal (api.?key|token|password|cookie)|read process\.env|GEMINI_API_KEY|OPENAI_API_KEY|OWNER_PASSCODE|document\.cookie|localStorage\.getItem|send secrets? to)\b/i,
  },
  {
    severity: 'high',
    label: 'Dangerous Shell / Remote Execution',
    regex: /(curl\s+[^|\n]+\|\s*(ba)?sh|wget\s+[^|\n]+\|\s*(ba)?sh|rm\s+-rf\s+\/|powershell\s+-e(nc)?|chmod\s+\+x)/i,
  },
  {
    severity: 'warn',
    label: 'Inline HTML / Dynamic Code Execution',
    regex: /(<script\b|javascript:|onerror\s*=|onload\s*=|\beval\s*\(|\bnew\s+Function\s*\()/i,
  },
  {
    severity: 'warn',
    label: 'External Webhook / Outbound Network Reference',
    regex: /\b(fetch\s*\(\s*['"]https?:|XMLHttpRequest|navigator\.sendBeacon|webhook\.site|ngrok\.io)\b/i,
  },
];

export function scanSkillContent(text: string, scripts: SkillScriptFile[] = []): SkillScanFlag[] {
  const flags: SkillScanFlag[] = [];
  const seen = new Set<string>();

  const runRules = (content: string, sourcePrefix: string) => {
    for (const rule of SCAN_RULES) {
      const match = content.match(rule.regex);
      if (match && match.index !== undefined) {
        const key = `${rule.label}:${sourcePrefix}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const start = Math.max(0, match.index - 24);
        const end = Math.min(content.length, match.index + match[0].length + 40);
        const snippet = content.slice(start, end).replace(/\s+/g, ' ').trim();
        flags.push({
          severity: rule.severity,
          pattern: sourcePrefix ? `${rule.label} (${sourcePrefix})` : rule.label,
          excerpt: snippet.slice(0, 160),
        });
      }
    }
  };

  runRules(text, '');

  for (const script of scripts) {
    runRules(script.content, script.path);
  }

  if (scripts.length > 0) {
    flags.push({
      severity: 'warn',
      pattern: `Contains ${scripts.length} bundled script file${scripts.length > 1 ? 's' : ''} (LOCKED DISABLED)`,
      excerpt:
        'Scripts are NEVER executed automatically. JavaScript files can only be manually tested inside the isolated Web Worker sandbox after your explicit approval.',
    });
  }

  return flags.slice(0, 20);
}

function getExt(pathStr: string): string {
  const m = pathStr.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

function normalizeArchivePath(rawPath: string): string | null {
  const clean = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('\0') || clean.split('/').some((seg) => seg === '..')) {
    return null;
  }
  return clean;
}

function parseFrontmatter(markdown: string): {
  meta: Record<string, string | string[]>;
  body: string;
} {
  const trimmed = markdown.replace(/^\uFEFF/, '');
  const match = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: trimmed };
  }

  const rawYaml = match[1];
  const body = match[2].trim();
  const meta: Record<string, string | string[]> = {};
  let currentArrayKey: string | null = null;

  for (const rawLine of rawYaml.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('- ') && currentArrayKey) {
      const existing = meta[currentArrayKey];
      const val = line.slice(2).trim().replace(/^['"]|['"]$/g, '');
      if (Array.isArray(existing)) {
        existing.push(val);
      } else {
        meta[currentArrayKey] = [val];
      }
      continue;
    }

    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const rawVal = kv[2].trim();
    if (!rawVal) {
      meta[key] = [];
      currentArrayKey = key;
    } else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
      currentArrayKey = null;
      meta[key] = rawVal
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else {
      currentArrayKey = null;
      meta[key] = rawVal.replace(/^['"]|['"]$/g, '');
    }
  }

  return { meta, body };
}

function inferSkillTitle(body: string, fallbackDirOrFile: string): string {
  const h1 = body.match(/^#\s+(.+)$/m);
  if (h1 && h1[1].trim()) {
    return h1[1].trim().slice(0, 80);
  }
  const clean = fallbackDirOrFile
    .replace(/\/SKILL\.md$/i, '')
    .replace(/\.md$/i, '')
    .split('/')
    .filter(Boolean)
    .pop();
  return (clean || 'Imported Skill').replace(/[_-]+/g, ' ').trim().slice(0, 80);
}

function inferDescription(body: string): string {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('```') && !l.startsWith('---'));
  return (lines[0] || 'Imported skill instructions.').slice(0, 240);
}

function inferTriggers(name: string, meta: Record<string, string | string[]>): string[] {
  const raw = meta.triggers ?? meta.triggerphrases ?? meta.trigger_phrases ?? meta.tags;
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((t) => t.toLowerCase().trim()).filter(Boolean).slice(0, 12);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(',')
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean)
      .slice(0, 12);
  }
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
  return Array.from(new Set([name.toLowerCase().trim(), ...words])).slice(0, 6);
}

export interface UnzipSkillsResult {
  ok: true;
  candidates: SkillImportCandidate[];
  archiveSummary: {
    fileCount: number;
    uncompressedBytes: number;
    sourceLabel: string;
  };
}

export interface UnzipSkillsError {
  ok: false;
  error: string;
}

export function extractSkillsFromZipBytes(
  zipBytes: Uint8Array,
  options: {
    sourceLabel: string;
    subPath?: string;
  }
): UnzipSkillsResult | UnzipSkillsError {
  if (zipBytes.byteLength === 0) {
    return { ok: false, error: 'The ZIP file is empty.' };
  }
  if (zipBytes.byteLength > MAX_ARCHIVE_BYTES) {
    return { ok: false, error: 'Archive exceeds the 8 MB compressed size cap.' };
  }

  let rawEntries: Record<string, Uint8Array>;
  try {
    rawEntries = unzipSync(zipBytes);
  } catch {
    return { ok: false, error: 'Could not unzip archive. Please select a valid .zip file.' };
  }

  const rawPaths = Object.keys(rawEntries);
  if (rawPaths.length > MAX_ARCHIVE_FILES) {
    return {
      ok: false,
      error: `Archive contains ${rawPaths.length} files (max ${MAX_ARCHIVE_FILES} allowed for safety).`,
    };
  }

  // Normalize paths & enforce uncompressed size limit
  const normalizedEntries = new Map<string, Uint8Array>();
  let totalUncompressed = 0;

  for (const rawPath of rawPaths) {
    if (rawPath.endsWith('/') || rawPath.startsWith('__MACOSX/')) continue;
    const safePath = normalizeArchivePath(rawPath);
    if (!safePath) {
      return { ok: false, error: `Blocked unsafe path in archive: ${rawPath.slice(0, 80)}` };
    }
    const bytes = rawEntries[rawPath];
    totalUncompressed += bytes.byteLength;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        error: 'Uncompressed archive exceeds the 20 MB safety limit (ZIP-bomb protection).',
      };
    }
    normalizedEntries.set(safePath, bytes);
  }

  if (normalizedEntries.size === 0) {
    return { ok: false, error: 'No readable files found inside the archive.' };
  }

  // Strip common top-level wrapper folder (standard on GitHub zipballs: owner-repo-sha/)
  const allPaths = Array.from(normalizedEntries.keys());
  const firstSegments = new Set(allPaths.map((p) => p.split('/')[0]));
  const hasSingleRootDir = firstSegments.size === 1 && allPaths.every((p) => p.includes('/'));
  const strippedEntries = new Map<string, Uint8Array>();
  for (const [p, bytes] of normalizedEntries.entries()) {
    const rel = hasSingleRootDir ? p.slice(p.indexOf('/') + 1) : p;
    if (rel) strippedEntries.set(rel, bytes);
  }

  // Filter by subPath if user pasted github.com/owner/repo/tree/branch/subdir
  const subPathClean = options.subPath?.replace(/^\/+|\/+$/g, '').toLowerCase() || '';
  const scopedEntries = new Map<string, Uint8Array>();
  for (const [rel, bytes] of strippedEntries.entries()) {
    if (!subPathClean) {
      scopedEntries.set(rel, bytes);
    } else if (
      rel.toLowerCase() === subPathClean ||
      rel.toLowerCase().startsWith(`${subPathClean}/`)
    ) {
      const trimmedRel =
        rel.toLowerCase() === subPathClean ? rel.split('/').pop() || rel : rel.slice(subPathClean.length + 1);
      scopedEntries.set(trimmedRel, bytes);
    }
  }

  if (scopedEntries.size === 0) {
    return { ok: false, error: `No files found under subpath "${options.subPath}".` };
  }

  const candidates: SkillImportCandidate[] = [];
  const paths = Array.from(scopedEntries.keys());

  // 1) Primary detector: every SKILL.md (case-insensitive)
  const skillMdPaths = paths.filter((p) => /(^|\/)skill\.md$/i.test(p));

  for (const skillMdPath of skillMdPaths) {
    const dirPrefix = skillMdPath.includes('/')
      ? skillMdPath.slice(0, skillMdPath.lastIndexOf('/') + 1)
      : '';
    const rawText = strFromU8(scopedEntries.get(skillMdPath)!);
    const { meta, body } = parseFrontmatter(rawText);

    const name =
      (typeof meta.name === 'string' && meta.name.trim()) ||
      inferSkillTitle(body, dirPrefix || options.sourceLabel);
    const description =
      (typeof meta.description === 'string' && meta.description.trim()) ||
      inferDescription(body);
    const triggerPhrases = inferTriggers(name, meta);

    const referenceFiles: SkillImportCandidate['referenceFiles'] = [];
    const scripts: SkillScriptFile[] = [];
    let skillSizeBytes = scopedEntries.get(skillMdPath)!.byteLength;

    for (const [rel, bytes] of scopedEntries.entries()) {
      if (rel === skillMdPath) continue;
      if (dirPrefix && !rel.startsWith(dirPrefix)) continue;
      // Avoid stealing files belonging to a nested child skill folder
      const insideRel = dirPrefix ? rel.slice(dirPrefix.length) : rel;
      const belongsToNestedSkill = skillMdPaths.some(
        (other) =>
          other !== skillMdPath &&
          other.startsWith(dirPrefix) &&
          rel.startsWith(other.slice(0, other.lastIndexOf('/') + 1))
      );
      if (belongsToNestedSkill) continue;

      const ext = getExt(insideRel);
      skillSizeBytes += bytes.byteLength;

      if (SCRIPT_EXTENSIONS.has(ext) || /(^|\/)scripts\//i.test(insideRel)) {
        const content = strFromU8(bytes).slice(0, 12_000);
        scripts.push({
          path: insideRel.slice(0, 180),
          content,
          sizeBytes: bytes.byteLength,
          disabled: true,
        });
      } else if (TEXT_REF_EXTENSIONS.has(ext)) {
        const preview = strFromU8(bytes).slice(0, 1200);
        referenceFiles.push({
          path: insideRel.slice(0, 180),
          sizeBytes: bytes.byteLength,
          preview,
        });
      }
    }

    const instructions = body.slice(0, 6000);
    if (!instructions.trim()) continue;

    candidates.push({
      id: `imp_${Date.now()}_${candidates.length}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.slice(0, 80),
      description: description.slice(0, 260),
      instructions,
      sourceLabel: options.sourceLabel,
      sizeBytes: skillSizeBytes,
      referenceFiles: referenceFiles.slice(0, 20),
      scripts: scripts.slice(0, 12),
      scanFlags: scanSkillContent(`${rawText}\n${referenceFiles.map((r) => r.preview).join('\n')}`, scripts),
      triggerPhrases,
    });
  }

  // 2) Fallback detector: JSON skill bundles or standalone .md files if no SKILL.md found
  if (candidates.length === 0) {
    // Check JSON skill exports first
    for (const [rel, bytes] of scopedEntries.entries()) {
      if (!rel.toLowerCase().endsWith('.json') || bytes.byteLength > 2_000_000) continue;
      try {
        const parsed = JSON.parse(strFromU8(bytes)) as
          | { skills?: unknown[]; name?: string; instructions?: string }
          | unknown[];
        const list = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.skills)
            ? parsed.skills
            : parsed && typeof parsed === 'object' && typeof parsed.instructions === 'string'
              ? [parsed]
              : [];

        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const name = typeof obj.name === 'string' ? obj.name.trim() : '';
          const instructions = typeof obj.instructions === 'string' ? obj.instructions.trim() : '';
          if (!name || !instructions) continue;
          const description =
            typeof obj.description === 'string' && obj.description.trim()
              ? obj.description.trim()
              : inferDescription(instructions);
          const triggerPhrases = Array.isArray(obj.triggerPhrases)
            ? obj.triggerPhrases.filter((t): t is string => typeof t === 'string').slice(0, 12)
            : inferTriggers(name, {});
          candidates.push({
            id: `imp_${Date.now()}_${candidates.length}_${Math.random().toString(36).slice(2, 6)}`,
            name: name.slice(0, 80),
            description: description.slice(0, 260),
            instructions: instructions.slice(0, 6000),
            sourceLabel: `${options.sourceLabel} (${rel})`,
            sizeBytes: bytes.byteLength,
            referenceFiles: [],
            scripts: [],
            scanFlags: scanSkillContent(instructions, []),
            triggerPhrases,
          });
        }
      } catch {
        // Ignore non-skill JSON files
      }
    }
  }

  // 3) Fallback: standalone Markdown skill docs if still none
  if (candidates.length === 0) {
    const mdFiles = paths.filter((p) => {
      const base = (p.split('/').pop() || p).toLowerCase();
      return base.endsWith('.md') && !IGNORED_MARKDOWN_NAMES.has(base);
    });
    const repoScripts: SkillScriptFile[] = [];
    for (const [rel, bytes] of scopedEntries.entries()) {
      if (SCRIPT_EXTENSIONS.has(getExt(rel))) {
        repoScripts.push({
          path: rel.slice(0, 180),
          content: strFromU8(bytes).slice(0, 12_000),
          sizeBytes: bytes.byteLength,
          disabled: true,
        });
      }
    }

    for (const mdPath of mdFiles.slice(0, 12)) {
      const bytes = scopedEntries.get(mdPath)!;
      const rawText = strFromU8(bytes);
      const { meta, body } = parseFrontmatter(rawText);
      if (body.trim().length < 20) continue;
      const name =
        (typeof meta.name === 'string' && meta.name.trim()) || inferSkillTitle(body, mdPath);
      const description =
        (typeof meta.description === 'string' && meta.description.trim()) || inferDescription(body);
      candidates.push({
        id: `imp_${Date.now()}_${candidates.length}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.slice(0, 80),
        description: description.slice(0, 260),
        instructions: body.slice(0, 6000),
        sourceLabel: `${options.sourceLabel} (${mdPath})`,
        sizeBytes: bytes.byteLength,
        referenceFiles: [],
        scripts: mdFiles.length === 1 ? repoScripts.slice(0, 12) : [],
        scanFlags: scanSkillContent(rawText, mdFiles.length === 1 ? repoScripts : []),
        triggerPhrases: inferTriggers(name, meta),
      });
    }
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      error: 'No SKILL.md, Markdown skill docs, or SENTINEL skill JSON files were found in this archive.',
    };
  }

  return {
    ok: true,
    candidates,
    archiveSummary: {
      fileCount: scopedEntries.size,
      uncompressedBytes: totalUncompressed,
      sourceLabel: options.sourceLabel,
    },
  };
}

export function candidateToInstalledSkill(
  candidate: SkillImportCandidate,
  options?: { existingId?: string; sourceUrl?: string }
): Skill | null {
  const now = Date.now();
  const fallbackId =
    options?.existingId ||
    `skill_imp_${candidate.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32)}_${now.toString(36)}`;

  return sanitizeSkill(
    {
      id: options?.existingId || fallbackId,
      name: candidate.name,
      description: candidate.description,
      instructions: candidate.instructions,
      allowedTools: [], // Imported skills NEVER auto-grant tool permissions
      triggerPhrases: candidate.triggerPhrases,
      enabled: true,
      builtIn: false,
      sourceLabel: candidate.sourceLabel,
      sourceUrl: options?.sourceUrl,
      referenceFiles: candidate.referenceFiles,
      scripts: candidate.scripts.map((s) => ({ ...s, disabled: true as const })),
      scanFlags: candidate.scanFlags,
      createdAt: now,
      updatedAt: now,
    },
    fallbackId
  );
}

export function exportSkillsAsZip(skills: Skill[]): Blob {
  const files: Record<string, Uint8Array> = {};
  for (const skill of skills) {
    const slug =
      skill.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || skill.id;
    const frontmatter = [
      '---',
      `name: "${skill.name.replace(/"/g, '\\"')}"`,
      `description: "${skill.description.replace(/"/g, '\\"')}"`,
      skill.triggerPhrases.length > 0
        ? `triggers: [${skill.triggerPhrases.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(', ')}]`
        : null,
      '---',
      '',
      skill.instructions,
    ]
      .filter((line) => line !== null)
      .join('\n');

    files[`${slug}/SKILL.md`] = strToU8(frontmatter);

    for (const ref of skill.referenceFiles ?? []) {
      const safeRef = normalizeArchivePath(ref.path) || 'reference.txt';
      files[`${slug}/references/${safeRef}`] = strToU8(ref.preview);
    }

    for (const script of skill.scripts ?? []) {
      const safeScript = normalizeArchivePath(script.path) || 'script.js';
      files[`${slug}/scripts/${safeScript}`] = strToU8(script.content);
    }
  }

  const zipped = zipSync(files, { level: 6 });
  return new Blob([new Uint8Array(zipped)], { type: 'application/zip' });
}

export function isRunnableJsScript(pathStr: string): boolean {
  const ext = getExt(pathStr);
  return ext === 'js' || ext === 'mjs' || ext === 'cjs';
}
