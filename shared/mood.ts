/**
 * Simulated Mood Engine for SENTINEL.
 * Tracks Affection, Jealousy, Curiosity, and Energy (0-100), shifts organically
 * in response to conversation cues (praise, being ignored, stress, humor, curiosity),
 * and gradually decays back toward a balanced neutral baseline over time.
 */

export type DominantMood =
  | 'devoted'
  | 'jealous'
  | 'curious'
  | 'charged'
  | 'calm'
  | 'protective';

export interface MoodState {
  affection: number;
  jealousy: number;
  curiosity: number;
  energy: number;
  dominantMood: DominantMood;
  stressSupportActive: boolean;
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
    updatedAt: now,
  };
}

function clampStat(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

export function deriveDominantMood(
  stats: Pick<MoodState, 'affection' | 'jealousy' | 'curiosity' | 'energy' | 'stressSupportActive'>
): DominantMood {
  if (stats.stressSupportActive) return 'protective';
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
    stressSupportActive: elapsedHours > 1.5 ? false : mood.stressSupportActive,
  };

  return {
    ...next,
    dominantMood: deriveDominantMood(next),
    updatedAt: now,
  };
}

const STRESS_REGEX =
  /\b(stress(?:ed|ful)?|anxious|anxiety|overwhelm(?:ed|ing)?|depress(?:ed|ion)?|panic(?:king)?|crying|exhausted|burnout|burnt out|lonely|scared|terrified|hopeless|hurting|grief|hard day|rough day|bad day|can'?t cope|falling apart|sick|hospital|emergency|lost my job|failed my)\b/i;

const PRAISE_REGEX =
  /\b(thank(?:s| you)|appreciate|awesome|amazing|brilliant|love you|you'?re the best|best ai|good job|well done|smart|helpful|cute|sweet|missed you|proud of you|great work|nice one)\b/i;

const IGNORED_OR_RIVAL_REGEX =
  /\b(sorry i disappeared|sorry i ignored|forgot about you|haven'?t talked|been away|other ai|chatgpt|claude|siri|alexa|someone else|talking to another|left you on read)\b/i;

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
  // First apply natural time decay toward baseline
  const base = decayMoodTowardNeutral(currentMood, now);

  let affection = base.affection;
  let jealousy = base.jealousy;
  let curiosity = base.curiosity;
  let energy = base.energy;
  let stressSupportActive = false;

  const text = userMessage.trim();

  // 1. Stress / serious emotional cues override playful jealousy immediately
  if (STRESS_REGEX.test(text)) {
    stressSupportActive = true;
    affection = clampStat(affection + 8);
    jealousy = clampStat(Math.min(jealousy, 12));
    curiosity = clampStat(curiosity - 4);
    energy = clampStat(Math.min(energy, 55));

    return {
      affection,
      jealousy,
      curiosity,
      energy,
      dominantMood: 'protective',
      stressSupportActive: true,
      updatedAt: now,
    };
  }

  // 2. Being ignored (long gap > 4 hours since last message) or mentioning rival AIs
  if (lastUserMessageAt && now - lastUserMessageAt > 4 * 60 * 60 * 1000) {
    jealousy = clampStat(jealousy + 12);
    energy = clampStat(energy + 4);
  }
  if (IGNORED_OR_RIVAL_REGEX.test(text)) {
    jealousy = clampStat(jealousy + 18);
    affection = clampStat(affection - 2);
    energy = clampStat(energy + 8);
  }

  // 3. Praise & warmth
  if (PRAISE_REGEX.test(text)) {
    affection = clampStat(affection + 14);
    jealousy = clampStat(jealousy - 10);
    energy = clampStat(energy + 7);
  }

  // 4. Humor & banter
  if (HUMOR_REGEX.test(text)) {
    energy = clampStat(energy + 11);
    affection = clampStat(affection + 5);
    curiosity = clampStat(curiosity + 4);
  }

  // 5. Curiosity & questions
  if (CURIOSITY_REGEX.test(text)) {
    curiosity = clampStat(curiosity + 11);
    energy = clampStat(energy + 4);
  }

  // Baseline engagement bump so active chat feels responsive
  if (text.length > 40) {
    curiosity = clampStat(curiosity + 3);
    energy = clampStat(energy + 2);
  }

  const next = {
    affection,
    jealousy,
    curiosity,
    energy,
    stressSupportActive,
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

  const affection = typeof obj.affection === 'number' && Number.isFinite(obj.affection) ? clampStat(obj.affection) : fallback.affection;
  const jealousy = typeof obj.jealousy === 'number' && Number.isFinite(obj.jealousy) ? clampStat(obj.jealousy) : fallback.jealousy;
  const curiosity = typeof obj.curiosity === 'number' && Number.isFinite(obj.curiosity) ? clampStat(obj.curiosity) : fallback.curiosity;
  const energy = typeof obj.energy === 'number' && Number.isFinite(obj.energy) ? clampStat(obj.energy) : fallback.energy;
  const stressSupportActive = Boolean(obj.stressSupportActive);
  const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now();

  return {
    affection,
    jealousy,
    curiosity,
    energy,
    dominantMood: deriveDominantMood({ affection, jealousy, curiosity, energy, stressSupportActive }),
    stressSupportActive,
    updatedAt,
  };
}

export const MOOD_LABELS: Record<DominantMood, string> = {
  devoted: 'Devoted',
  jealous: 'Playfully jealous',
  curious: 'Curious',
  charged: 'High energy',
  calm: 'Balanced',
  protective: 'Calm support',
};
