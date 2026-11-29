/**
 * Simulated Mood Engine for SENTINEL.
 * Tracks Affection, Jealousy, Curiosity, and Energy (0-100), shifts organically
 * in response to conversation cues, and gradually decays back toward neutral over time.
 *
 * WAVE 0 RULE:
 * - KIND MODE (`stressSupportActive = true`) triggers ONLY for REAL DISTRESS
 *   (hopelessness, crisis, panic, grief, self-harm, health/safety emergencies).
 * - Ordinary tiredness, stress, or a "bad day" sets `gentleToneActive = true`
 *   so SENTINEL stays in character, just warmer and gentler.
 */

export type DominantMood =
  | 'devoted'
  | 'jealous'
  | 'curious'
  | 'charged'
  | 'calm'
  | 'gentle'
  | 'protective';

export interface MoodState {
  affection: number;
  jealousy: number;
  curiosity: number;
  energy: number;
  dominantMood: DominantMood;
  /** True ONLY for real distress/crisis/emergency -> activates Kind Mode (no drama). */
  stressSupportActive: boolean;
  /** True for ordinary tiredness / stress / bad day -> stays in character but gentler. */
  gentleToneActive?: boolean;
  /** True if self-harm / crisis phrasing detected -> include crisis line care guidance. */
  crisisCareActive?: boolean;
  updatedAt: number;
}

export const NEUTRAL_MOOD_TARGETS = {
  affection: 62,
  jealousy: 26,
  curiosity: 58,
  energy: 64,
} as const;

export function createDefaultMoodState(now = Date.now()): MoodState {
  return {
    affection: NEUTRAL_MOOD_TARGETS.affection,
    jealousy: NEUTRAL_MOOD_TARGETS.jealousy,
    curiosity: NEUTRAL_MOOD_TARGETS.curiosity,
    energy: NEUTRAL_MOOD_TARGETS.energy,
    dominantMood: 'calm',
    stressSupportActive: false,
    gentleToneActive: false,
    crisisCareActive: false,
    updatedAt: now,
  };
}

function clampStat(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

export function deriveDominantMood(
  stats: Pick<
    MoodState,
    'affection' | 'jealousy' | 'curiosity' | 'energy' | 'stressSupportActive' | 'gentleToneActive'
  >
): DominantMood {
  if (stats.stressSupportActive) return 'protective';
  if (stats.gentleToneActive) return 'gentle';
  if (stats.jealousy >= 60) return 'jealous';
  if (stats.affection >= 76) return 'devoted';
  if (stats.curiosity >= 74) return 'curious';
  if (stats.energy >= 78) return 'charged';
  return 'calm';
}

/**
 * Gently pulls mood values back toward neutral baseline as time passes.
 * Moves roughly 8 points per hour toward baseline.
 */
export function decayMoodTowardNeutral(mood: MoodState, now = Date.now()): MoodState {
  const elapsedMs = Math.max(0, now - mood.updatedAt);
  const elapsedHours = elapsedMs / (1000 * 60 * 60);
  if (elapsedHours < 0.05) {
    return mood;
  }

  const maxStep = Math.min(40, elapsedHours * 8);
  const moveToward = (current: number, target: number): number => {
    const diff = target - current;
    if (Math.abs(diff) <= maxStep) return target;
    return clampStat(current + Math.sign(diff) * maxStep);
  };

  const next = {
    affection: moveToward(mood.affection, NEUTRAL_MOOD_TARGETS.affection),
    jealousy: moveToward(mood.jealousy, NEUTRAL_MOOD_TARGETS.jealousy),
    curiosity: moveToward(mood.curiosity, NEUTRAL_MOOD_TARGETS.curiosity),
    energy: moveToward(mood.energy, NEUTRAL_MOOD_TARGETS.energy),
    stressSupportActive: elapsedHours > 1.0 ? false : mood.stressSupportActive,
    gentleToneActive: elapsedHours > 0.75 ? false : Boolean(mood.gentleToneActive),
    crisisCareActive: elapsedHours > 1.0 ? false : Boolean(mood.crisisCareActive),
  };

  return {
    ...next,
    dominantMood: deriveDominantMood(next),
    updatedAt: now,
  };
}

// Real distress ONLY: hopelessness, crisis, panic, grief, health/safety emergencies, self-harm
const CRISIS_SELF_HARM_REGEX =
  /\b(kill myself|end my life|suicide|suicidal|self[- ]?harm|hurt myself|don'?t want to live|want to die|not worth living)\b/i;

const SEVERE_DISTRESS_REGEX =
  /\b(hopeless|in crisis|panic attack|panicking|grief|grieving|someone died|passed away|funeral|medical emergency|call 911|emergency room|hospitalized|chest pain|can'?t breathe|unsafe right now|in danger|falling apart|can'?t go on|severe depression)\b/i;

// Ordinary tiredness / everyday stress / bad day -> stay in character, just gentler
const ORDINARY_STRESS_REGEX =
  /\b(tired|exhausted|sleepy|stressed|stressful|bad day|rough day|long day|hard day|burnout|burnt out|overwhelmed|annoyed|frustrated|headache|drained|fed up)\b/i;

const PRAISE_REGEX =
  /\b(thank(?:s| you)|appreciate|awesome|amazing|brilliant|love you|you'?re the best|best ai|good job|well done|smart|helpful|cute|sweet|missed you|proud of you|great work|nice one)\b/i;

const IGNORED_OR_RIVAL_REGEX =
  /\b(sorry i disappeared|sorry i ignored|forgot about you|haven'?t talked|been away|other ai|chatgpt|claude|copilot|grok|siri|alexa|someone else|talking to another|left you on read)\b/i;

const HUMOR_REGEX =
  /\b(haha+|hehe+|lmao|lmfao|lol|rofl|joke|funny|roast me|roast my|baka|tease|hilarious|kidding|jk|meme)\b/i;

const CURIOSITY_REGEX =
  /(\?|\b(why|how does|explain|curious|what if|teach me|theory|idea|build|design|compare|analyze|investigate|secret|wonder)\b)/i;

/**
 * Updates mood based on conversation cues and time since the previous user message.
 */
export function applyConversationMoodShift(
  currentMood: MoodState,
  userMessage: string,
  lastUserMessageAt: number | null,
  now = Date.now()
): MoodState {
  const base = decayMoodTowardNeutral(currentMood, now);

  let affection = base.affection;
  let jealousy = base.jealousy;
  let curiosity = base.curiosity;
  let energy = base.energy;

  const text = userMessage.trim();

  // 1. Real distress / crisis / emergency -> KIND MODE (plain, warm, calm, no drama)
  const isCrisis = CRISIS_SELF_HARM_REGEX.test(text);
  const isSevereDistress = isCrisis || SEVERE_DISTRESS_REGEX.test(text);

  if (isSevereDistress) {
    affection = clampStat(affection + 8);
    jealousy = clampStat(Math.min(jealousy, 10));
    curiosity = clampStat(curiosity - 4);
    energy = clampStat(Math.min(energy, 50));

    return {
      affection,
      jealousy,
      curiosity,
      energy,
      dominantMood: 'protective',
      stressSupportActive: true,
      gentleToneActive: false,
      crisisCareActive: isCrisis,
      updatedAt: now,
    };
  }

  // 2. Ordinary tiredness / stress / bad day -> stay in character, just gentler
  if (ORDINARY_STRESS_REGEX.test(text)) {
    affection = clampStat(affection + 7);
    jealousy = clampStat(Math.max(10, jealousy - 8));
    energy = clampStat(Math.max(38, energy - 6));

    return {
      affection,
      jealousy,
      curiosity,
      energy,
      dominantMood: 'gentle',
      stressSupportActive: false,
      gentleToneActive: true,
      crisisCareActive: false,
      updatedAt: now,
    };
  }

  // 3. Being ignored (gap > 4h) or mentioning rival AIs
  if (lastUserMessageAt && now - lastUserMessageAt > 4 * 60 * 60 * 1000) {
    jealousy = clampStat(jealousy + 12);
    energy = clampStat(energy + 4);
  }
  if (IGNORED_OR_RIVAL_REGEX.test(text)) {
    jealousy = clampStat(jealousy + 20);
    affection = clampStat(affection - 2);
    energy = clampStat(energy + 8);
  }

  // 4. Praise & warmth
  if (PRAISE_REGEX.test(text)) {
    affection = clampStat(affection + 14);
    jealousy = clampStat(jealousy - 10);
    energy = clampStat(energy + 7);
  }

  // 5. Humor & banter
  if (HUMOR_REGEX.test(text)) {
    energy = clampStat(energy + 11);
    affection = clampStat(affection + 5);
    curiosity = clampStat(curiosity + 4);
  }

  // 6. Curiosity & questions
  if (CURIOSITY_REGEX.test(text)) {
    curiosity = clampStat(curiosity + 11);
    energy = clampStat(energy + 4);
  }

  if (text.length > 40) {
    curiosity = clampStat(curiosity + 3);
    energy = clampStat(energy + 2);
  }

  const next = {
    affection,
    jealousy,
    curiosity,
    energy,
    stressSupportActive: false,
    gentleToneActive: false,
    crisisCareActive: false,
  };

  return {
    ...next,
    dominantMood: deriveDominantMood(next),
    updatedAt: now,
  };
}

export function sanitizeMoodState(input: unknown): MoodState {
  const fallback = createDefaultMoodState();
  if (!input || typeof input !== 'object') return fallback;
  const obj = input as Partial<MoodState>;

  const affection =
    typeof obj.affection === 'number' && Number.isFinite(obj.affection)
      ? clampStat(obj.affection)
      : fallback.affection;
  const jealousy =
    typeof obj.jealousy === 'number' && Number.isFinite(obj.jealousy)
      ? clampStat(obj.jealousy)
      : fallback.jealousy;
  const curiosity =
    typeof obj.curiosity === 'number' && Number.isFinite(obj.curiosity)
      ? clampStat(obj.curiosity)
      : fallback.curiosity;
  const energy =
    typeof obj.energy === 'number' && Number.isFinite(obj.energy)
      ? clampStat(obj.energy)
      : fallback.energy;
  const stressSupportActive = Boolean(obj.stressSupportActive);
  const gentleToneActive = Boolean(obj.gentleToneActive);
  const crisisCareActive = Boolean(obj.crisisCareActive);
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? obj.updatedAt
      : Date.now();

  return {
    affection,
    jealousy,
    curiosity,
    energy,
    dominantMood: deriveDominantMood({
      affection,
      jealousy,
      curiosity,
      energy,
      stressSupportActive,
      gentleToneActive,
    }),
    stressSupportActive,
    gentleToneActive,
    crisisCareActive,
    updatedAt,
  };
}

export const MOOD_LABELS: Record<DominantMood, string> = {
  devoted: 'Devoted',
  jealous: 'Playfully jealous',
  curious: 'Curious',
  charged: 'High energy',
  calm: 'Balanced',
  gentle: 'Soft & in character',
  protective: 'Kind Mode',
};
