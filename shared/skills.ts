/**
 * SENTINEL Skills System (Step 3).
 * Skills guide instructions and workflow style ONLY.
 * A skill can NEVER grant extra permissions, bypass approval cards, or weaken safety rules.
 */
import { ALL_TOOL_NAMES, type ToolName } from './tools.ts';

export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  allowedTools: ToolName[];
  triggerPhrases: string[];
  enabled: boolean;
  builtIn?: boolean;
  createdAt: number;
  updatedAt: number;
}

const VALID_TOOL_SET = new Set<string>(ALL_TOOL_NAMES);

export function createPreinstalledSkills(now = Date.now()): Skill[] {
  return [
    {
      id: 'skill_script_writer',
      name: 'Script Writer',
      description: 'Turns a topic into a punchy hook, timed spoken script, pacing beats, and clear call-to-action.',
      instructions: `When writing a video or audio script:
1. Start with 3 strong opening hook options (under 8 seconds each) designed to stop scrolling.
2. Write the main script in short, spoken-friendly sentences with rough timestamps (e.g. [0:00-0:06], [0:06-0:25]).
3. Include brief [VISUAL] or [B-ROLL] cues inline so filming or editing is effortless.
4. End with one crisp, natural call-to-action—never sound robotic or overly salesy.
5. Remind the user to label AI-generated content if their platform requires disclosure.`,
      allowedTools: ['web_research', 'manage_notes'],
      triggerPhrases: ['script', 'video script', 'write a script', 'youtube script', 'tiktok script', 'reel script', 'hook'],
      enabled: true,
      builtIn: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'skill_youtube_packager',
      name: 'YouTube Packager',
      description: 'Creates high-CTR YouTube titles, SEO description, tags, and bold 2-4 word thumbnail text.',
      instructions: `When packaging a video for YouTube:
1. Give 5 distinct title options (curiosity, benefit, direct, bold contrast, short mobile-safe under 55 chars).
2. Write a ready-to-paste description with a strong 2-line hook above the fold, chapter timestamps placeholder, and clean summary.
3. Provide 10-15 relevant comma-separated tags plus 3 focused hashtags.
4. Suggest 3 short, punchy thumbnail text options (2-4 words max) and a simple visual concept for each.`,
      allowedTools: ['web_research', 'manage_notes'],
      triggerPhrases: ['youtube package', 'youtube title', 'thumbnail text', 'youtube description', 'youtube tags', 'packager'],
      enabled: true,
      builtIn: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'skill_social_caption',
      name: 'Social Caption Writer',
      description: 'Writes platform-ready captions and hashtags for Instagram, TikTok, Shorts, and X.',
      instructions: `When writing social captions:
1. Tailor tone and length to the target platform (Instagram: scannable line breaks + save/share CTA; TikTok: punchy 1-2 lines + conversation starter; X: crisp single insight).
2. Provide 2-3 caption variations (short, conversational, bold).
3. Include a balanced set of 5-10 targeted hashtags (mix of niche and broad—avoid spammy walls of tags).
4. Include a quick reminder to toggle AI-content disclosure when publishing AI-assisted visuals or audio.`,
      allowedTools: ['manage_notes'],
      triggerPhrases: ['caption', 'instagram caption', 'tiktok caption', 'hashtags', 'social post', 'post copy'],
      enabled: true,
      builtIn: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'skill_research_brief',
      name: 'Research Brief',
      description: 'Searches public sources, compares key findings, and delivers a structured brief with clickable links.',
      instructions: `When producing a Research Brief:
1. Use web_research (or read_webpage for pasted links) to gather fresh, verifiable public sources.
2. Structure the brief cleanly:
   - **Executive Summary** (2-3 crisp sentences)
   - **Key Findings** (bulleted facts with context)
   - **Points of Agreement vs. Differences** (if sources vary)
   - **Sources** (clickable markdown links for every referenced page)
3. Clearly note any gaps or uncertainty rather than guessing.`,
      allowedTools: ['web_research', 'read_webpage', 'get_current_datetime', 'manage_notes'],
      triggerPhrases: ['research', 'research brief', 'compare sources', 'fact check', 'investigate', 'summarize sources', 'look up'],
      enabled: true,
      builtIn: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'skill_video_storyboard',
      name: 'Video Storyboard',
      description: 'Breaks a video concept or script into a scene-by-scene shot list with framing, motion, and captions.',
      instructions: `When creating a Video Storyboard:
1. Break the concept into numbered scenes (typically 5-10 scenes for short-form, or structured acts for long-form).
2. For each scene include: **Scene #**, **Duration**, **Shot / Visual Framing**, **On-Screen Caption**, **Narration / Audio**, and **Transition**.
3. Keep visuals practical to shoot on a phone or assemble in SENTINEL's built-in Video Maker.`,
      allowedTools: ['manage_notes'],
      triggerPhrases: ['storyboard', 'shot list', 'scene breakdown', 'b-roll', 'visual plan', 'scenes'],
      enabled: true,
      builtIn: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function sanitizeSkill(raw: unknown, fallbackId: string): Skill | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
  const instructions = typeof obj.instructions === 'string' ? obj.instructions.trim().slice(0, 4000) : '';
  if (!name || !instructions) return null;

  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim().slice(0, 240)
      : 'Custom SENTINEL skill.';

  const allowedTools: ToolName[] = Array.isArray(obj.allowedTools)
    ? obj.allowedTools
        .filter((t): t is ToolName => typeof t === 'string' && VALID_TOOL_SET.has(t))
        .slice(0, 10)
    : [];

  const triggerPhrases: string[] = Array.isArray(obj.triggerPhrases)
    ? obj.triggerPhrases
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .map((p) => p.trim().toLowerCase().slice(0, 60))
        .slice(0, 16)
    : [];

  const now = Date.now();
  const id =
    typeof obj.id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(obj.id)
      ? obj.id
      : fallbackId;

  return {
    id,
    name,
    description,
    instructions,
    allowedTools,
    triggerPhrases,
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    builtIn: Boolean(obj.builtIn),
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : now,
  };
}

/**
 * Automatically selects up to 3 relevant enabled skills for the current user message.
 */
export function matchRelevantSkills(
  userMessage: string,
  skills: Skill[],
  forcedSkillIds?: string[]
): Skill[] {
  const enabled = skills.filter((s) => s.enabled);
  if (enabled.length === 0) return [];

  const lower = userMessage.toLowerCase();
  const forcedSet = new Set(forcedSkillIds ?? []);

  const scored = enabled.map((skill) => {
    let score = forcedSet.has(skill.id) ? 10 : 0;

    for (const phrase of skill.triggerPhrases) {
      const p = phrase.toLowerCase().trim();
      if (p.length >= 2 && lower.includes(p)) {
        score += p.includes(' ') ? 6 : 4;
      }
    }

    const nameWords = skill.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    for (const w of nameWords) {
      if (lower.includes(w)) score += 2;
    }

    return { skill, score };
  });

  return scored
    .filter((entry) => entry.score >= 4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((entry) => entry.skill);
}
