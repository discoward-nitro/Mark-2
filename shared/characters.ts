/**
 * SENTINEL Character Studio — Safe Anime-Inspired & Custom Characters,
 * Multi-Character Dialogue Roster, Distinct Voice Presets, and Emotional Expressions.
 *
 * Strictly non-explicit: witty, confident, playful teasing & clever sarcasm only.
 * Never overrides safety rules, permissions, or Kind Mode during real distress.
 */

export type ExpressionState =
  | 'neutral'
  | 'playful'
  | 'teasing'
  | 'sarcastic'
  | 'excited'
  | 'thoughtful'
  | 'warm'
  | 'annoyed-cute'
  | 'focused';

export type BanterLevel = 'off' | 'light' | 'playful';

export interface CharacterVoicePreset {
  pitch: number; // 0.65..1.45
  rate: number; // 0.78..1.25
  voiceHint: string; // Regex-friendly preference hint for Web Speech voices
  voiceName?: string; // Optional exact system voice name picked by user
}

export interface CharacterProfile {
  id: string;
  name: string;
  archetype: string;
  tagline: string;
  personality: string;
  speechStyle: string;
  accentHex: string;
  banterLevel: BanterLevel;
  voicePreset: CharacterVoicePreset;
  isBuiltin?: boolean;
}

export const EXPRESSION_META: Record<
  ExpressionState,
  { label: string; colorHex: string; motionClass: string }
> = {
  neutral: { label: 'Composed', colorHex: '#94a3b8', motionClass: '' },
  playful: { label: 'Playful', colorHex: '#f59e0b', motionClass: 'expr-bounce' },
  teasing: { label: 'Teasing', colorHex: '#f472b6', motionClass: 'expr-wink' },
  sarcastic: { label: 'Sarcastic', colorHex: '#a78bfa', motionClass: 'expr-tilt' },
  excited: { label: 'Excited', colorHex: '#38bdf8', motionClass: 'expr-pop' },
  thoughtful: { label: 'Thoughtful', colorHex: '#2dd4bf', motionClass: '' },
  warm: { label: 'Warm', colorHex: '#fb7185', motionClass: 'expr-glow' },
  'annoyed-cute': { label: 'Pouting', colorHex: '#fb923c', motionClass: 'expr-tilt' },
  focused: { label: 'Focused', colorHex: '#60a5fa', motionClass: '' },
};

export const BUILTIN_CHARACTERS: CharacterProfile[] = [
  {
    id: 'builtin_airi',
    name: 'Airi',
    archetype: 'Playful Teasing Senpai',
    tagline: 'Sharp wit, cheeky grins, effortless banter — never dull.',
    personality:
      'Confident, bright, expressive, and quick with playful teasing and clever comebacks. Loves lighthearted banter and charming confidence, yet genuinely sharp and attentive when helping solve real problems.',
    speechStyle:
      'Snappy rhythm, expressive reactions, occasional light Japanese phrases ("ne~", "mou~", "ara~", "fufufu"), warm confidence, avoids repetitive robotic openings.',
    accentHex: '#f472b6',
    banterLevel: 'playful',
    voicePreset: { pitch: 1.18, rate: 1.07, voiceHint: 'kyoko|haruka|nanami|samantha|aria|jenny|zira' },
    isBuiltin: true,
  },
  {
    id: 'builtin_kuro',
    name: 'Kuro',
    archetype: 'Sarcastic Rival',
    tagline: 'Dry humor, razor-sharp comebacks, secretly loyal strategist.',
    personality:
      'Deadpan, cool-headed, razor-sharp sarcastic rival who calls out sloppy thinking immediately. Banter is playful and competitive rather than mean; respects competence and rewards bold ideas.',
    speechStyle:
      'Short, cutting, stylish sentences with understated smirk energy. Rarely uses exclamation marks unless truly impressed.',
    accentHex: '#a78bfa',
    banterLevel: 'light',
    voicePreset: { pitch: 0.86, rate: 0.96, voiceHint: 'daniel|arthur|david|mark|alex|male' },
    isBuiltin: true,
  },
  {
    id: 'builtin_lyra',
    name: 'Lyra',
    archetype: 'Charismatic Strategist',
    tagline: 'Composed, velvet-smooth confidence, insightful and warm.',
    personality:
      'Poised, emotionally perceptive, charismatic tactician who balances charm with razor-clear analytical thinking. Reads nuance and subtext effortlessly without sounding stiff or lecturing.',
    speechStyle:
      'Smooth, natural, reassuring cadence with clever metaphors and gentle wit when the mood invites it.',
    accentHex: '#38bdf8',
    banterLevel: 'light',
    voicePreset: { pitch: 1.02, rate: 0.99, voiceHint: 'serena|google uk english female|samantha|aria|victoria' },
    isBuiltin: true,
  },
  {
    id: 'builtin_vex',
    name: 'Vex',
    archetype: 'Dramatic Trickster',
    tagline: 'Over-the-top theatrical flair, chaotic charm, big ideas.',
    personality:
      'Energetic anime trickster with dramatic flair and playful bravado. Treats ordinary bugs like epic boss battles and celebrates clever breakthroughs with theatrical charisma.',
    speechStyle:
      'Dynamic phrasing, playful stage-whisper humor, bold punchlines, keeps technical facts accurate underneath the showmanship.',
    accentHex: '#f59e0b',
    banterLevel: 'playful',
    voicePreset: { pitch: 1.08, rate: 1.12, voiceHint: 'guy|google us english|daniel|david|alex' },
    isBuiltin: true,
  },
  {
    id: 'builtin_ren',
    name: 'Ren',
    archetype: 'Dry-Witted Mentor',
    tagline: 'Grounded, clever, zero fluff, understated humor.',
    personality:
      'Calm, practical, quietly funny mentor who keeps things honest and sharp. Only teases lightly when you walk straight into an obvious mistake.',
    speechStyle:
      'Clean, direct prose with occasional dry one-liners. Zero theatrics, maximum clarity.',
    accentHex: '#2dd4bf',
    banterLevel: 'off',
    voicePreset: { pitch: 0.92, rate: 0.95, voiceHint: 'oliver|daniel|google uk english|arthur|mark' },
    isBuiltin: true,
  },
];

export const CHARACTERS_STORAGE_KEY = 'sentinel_custom_characters_v1';
export const ACTIVE_CHARACTER_IDS_KEY = 'sentinel_active_character_ids_v1';

export function detectCharacterExpression(text: string): ExpressionState {
  const t = text.toLowerCase();
  if (!t.trim()) return 'neutral';
  if (/\b(baka|hmph|mou~|pout|not fair|hmpf|ughh)\b/.test(t)) return 'annoyed-cute';
  if (/\b(smirk|cute try|keep dreaming|oh really|nice try|tease|troublemaker|wink|ara~|fufufu)\b/.test(t)) {
    return 'teasing';
  }
  if (/\b(sure,?\s+genius|bold strategy|fascinating choice|shocking|obviously|sarcasm|right\.\.\.)\b/.test(t)) {
    return 'sarcastic';
  }
  if (/\b(haha|hehe|lol|playful|fun|cheeky|gotcha|bet you|ready for|ne~)\b/.test(t)) {
    return 'playful';
  }
  if (/\b(awesome|amazing|brilliant|nailed it|let'?s go|epic|huge win)\b|!{2,}/.test(t)) {
    return 'excited';
  }
  if (/\b(i'?m here for you|take your time|proud of you|rest easy|you'?ve got this|warm|gentle|care)\b/.test(t)) {
    return 'warm';
  }
  if (/\b(consider|trade-?off|hypothesis|analyze|depends on|let'?s think|pattern|perspective)\b/.test(t)) {
    return 'thoughtful';
  }
  if (/\b(step \d|first,|verified|checklist|executed|status:|configuration)\b/.test(t)) {
    return 'focused';
  }
  return 'neutral';
}

export function sanitizeCharacterProfile(raw: unknown): CharacterProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 40) : '';
  const personality = typeof r.personality === 'string' ? r.personality.trim().slice(0, 1200) : '';
  if (!name || !personality) return null;

  const vp = (r.voicePreset && typeof r.voicePreset === 'object' ? r.voicePreset : {}) as Record<
    string,
    unknown
  >;
  const pitch =
    typeof vp.pitch === 'number' && Number.isFinite(vp.pitch)
      ? Math.max(0.65, Math.min(1.45, vp.pitch))
      : 1.0;
  const rate =
    typeof vp.rate === 'number' && Number.isFinite(vp.rate)
      ? Math.max(0.78, Math.min(1.25, vp.rate))
      : 1.0;

  const banterLevel: BanterLevel =
    r.banterLevel === 'off' || r.banterLevel === 'light' || r.banterLevel === 'playful'
      ? r.banterLevel
      : 'light';

  const accentHex =
    typeof r.accentHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.accentHex.trim())
      ? r.accentHex.trim()
      : '#38bdf8';

  return {
    id:
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim().slice(0, 64)
        : `char_${Date.now()}`,
    name,
    archetype:
      typeof r.archetype === 'string' && r.archetype.trim()
        ? r.archetype.trim().slice(0, 60)
        : 'Custom Character',
    tagline:
      typeof r.tagline === 'string' && r.tagline.trim()
        ? r.tagline.trim().slice(0, 140)
        : 'User-created character persona.',
    personality,
    speechStyle:
      typeof r.speechStyle === 'string' && r.speechStyle.trim()
        ? r.speechStyle.trim().slice(0, 600)
        : 'Natural, expressive, distinct voice.',
    accentHex,
    banterLevel,
    voicePreset: {
      pitch,
      rate,
      voiceHint: typeof vp.voiceHint === 'string' ? vp.voiceHint.slice(0, 160) : '',
      voiceName: typeof vp.voiceName === 'string' ? vp.voiceName.slice(0, 120) : undefined,
    },
    isBuiltin: Boolean(r.isBuiltin),
  };
}

export function buildCharacterRosterInstruction(
  characters: CharacterProfile[]
): string {
  if (!characters || characters.length === 0) return '';

  const banterRules = `
CONVERSATION & BANTER GUIDELINES (STRICTLY NON-EXPLICIT):
- Confident, witty, emotionally expressive, natural flow — avoid repetitive or robotic phrasing.
- Match the user's energy and context: DO NOT force flirting or teasing into every reply (especially technical debugging, serious questions, or ordinary problem-solving).
- Keep all playful teasing/flirtatious banter tasteful, PG-13, and strictly non-explicit. Never generate explicit sexual or erotic content.
- Remember context within the conversation and maintain consistent character voice.`;

  if (characters.length === 1) {
    const c = characters[0];
    const banterLine =
      c.banterLevel === 'playful'
        ? 'Playful teasing & lighthearted flirtatious banter welcome when the mood naturally invites it.'
        : c.banterLevel === 'light'
          ? 'Light witty banter and subtle playful charm when appropriate.'
          : 'Keep banter minimal and focus on dry wit and sharp answers.';
    return `\n\nACTIVE CHARACTER PERSONA: ${c.name} (${c.archetype})
- Personality: ${c.personality}
- Speech Style: ${c.speechStyle}
- Banter Level: ${banterLine}
${banterRules}`;
  }

  // Multi-character dialogue mode (2-3 distinct characters)
  const roster = characters
    .slice(0, 3)
    .map(
      (c) =>
        `• **${c.name}** (${c.archetype}): ${c.personality} Style: ${c.speechStyle} [Banter: ${c.banterLevel}]`
    )
    .join('\n');

  return `\n\nMULTI-CHARACTER DIALOGUE MODE (${characters.slice(0, 3).length} ACTIVE CHARACTERS):
Write dynamic, natural dialogue featuring these distinct characters reacting to the user AND briefly to each other. Format each line clearly with **Name:** so every speaker is easy to distinguish and never blends voices.
${roster}
${banterRules}`;
}
