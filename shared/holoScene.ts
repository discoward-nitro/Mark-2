/**
 * SENTINEL Holo Playground — Structured 3D Particle Scene Contract & Offline Parser.
 * Used by both server AI interpreter (/api/holo/interpret) and client Three.js engine.
 */

export type HoloShapeType =
  | 'sphere'
  | 'galaxy'
  | 'planet'
  | 'dragon'
  | 'face'
  | 'eye'
  | 'dna'
  | 'torus'
  | 'vortex'
  | 'heart';

export type HoloInteractionMode = 'orbit' | 'follow' | 'attract' | 'repel';

export interface HoloSceneConfig {
  shape: HoloShapeType;
  label: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  interactionMode: HoloInteractionMode;
  particleCount: number; // 2000..16000
  particleSize: number; // 1.0..6.0
  gravity: number; // -1.0..1.5
  spinSpeed: number; // 0..2.5
  turbulence: number; // 0..1.5
  cameraZoom: number; // 6..22
  morphSpeed: number; // 0.8..5.0
  summary?: string;
}

export const HOLO_SHAPES: Array<{ id: HoloShapeType; label: string }> = [
  { id: 'galaxy', label: 'Galaxy' },
  { id: 'dragon', label: 'Dragon' },
  { id: 'planet', label: 'Planet' },
  { id: 'eye', label: 'Holo Eye' },
  { id: 'face', label: 'Human Face' },
  { id: 'sphere', label: 'Neural Sphere' },
  { id: 'dna', label: 'DNA Helix' },
  { id: 'torus', label: 'Energy Knot' },
  { id: 'vortex', label: 'Gravity Vortex' },
  { id: 'heart', label: 'Quantum Heart' },
];

export const DEFAULT_HOLO_SCENE: HoloSceneConfig = {
  shape: 'galaxy',
  label: 'Cyan-Amber Spiral Galaxy',
  primaryColor: '#00E5FF',
  secondaryColor: '#1E88FF',
  accentColor: '#FFB300',
  interactionMode: 'orbit',
  particleCount: 9000,
  particleSize: 2.6,
  gravity: 0.15,
  spinSpeed: 0.45,
  turbulence: 0.25,
  cameraZoom: 12.5,
  morphSpeed: 2.4,
  summary: 'Holographic laboratory core initialized.',
};

const COLOR_MAP: Record<string, string> = {
  blue: '#1E88FF',
  cyan: '#00E5FF',
  aqua: '#00F5D4',
  electric: '#00B8FF',
  amber: '#FFB300',
  gold: '#FFC107',
  orange: '#FF8F00',
  crimson: '#FF1744',
  red: '#FF2A54',
  purple: '#A855F7',
  violet: '#8B5CF6',
  pink: '#F472B6',
  emerald: '#10B981',
  green: '#22C55E',
  white: '#E2F8FF',
};

export function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

export function sanitizeHoloConfig(
  raw: Partial<HoloSceneConfig> | null | undefined,
  base: HoloSceneConfig = DEFAULT_HOLO_SCENE
): HoloSceneConfig {
  const validShapes = new Set<HoloShapeType>(HOLO_SHAPES.map((s) => s.id));
  const validModes = new Set<HoloInteractionMode>(['orbit', 'follow', 'attract', 'repel']);
  const clamp = (n: unknown, min: number, max: number, fb: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;

  return {
    shape: raw?.shape && validShapes.has(raw.shape) ? raw.shape : base.shape,
    label:
      typeof raw?.label === 'string' && raw.label.trim()
        ? raw.label.trim().slice(0, 60)
        : base.label,
    primaryColor: sanitizeHex(raw?.primaryColor, base.primaryColor),
    secondaryColor: sanitizeHex(raw?.secondaryColor, base.secondaryColor),
    accentColor: sanitizeHex(raw?.accentColor, base.accentColor),
    interactionMode:
      raw?.interactionMode && validModes.has(raw.interactionMode)
        ? raw.interactionMode
        : base.interactionMode,
    particleCount: Math.round(clamp(raw?.particleCount, 2000, 16000, base.particleCount)),
    particleSize: Number(clamp(raw?.particleSize, 1.0, 6.0, base.particleSize).toFixed(2)),
    gravity: Number(clamp(raw?.gravity, -1.0, 1.5, base.gravity).toFixed(2)),
    spinSpeed: Number(clamp(raw?.spinSpeed, 0, 2.5, base.spinSpeed).toFixed(2)),
    turbulence: Number(clamp(raw?.turbulence, 0, 1.5, base.turbulence).toFixed(2)),
    cameraZoom: Number(clamp(raw?.cameraZoom, 6, 22, base.cameraZoom).toFixed(1)),
    morphSpeed: Number(clamp(raw?.morphSpeed, 0.8, 5.0, base.morphSpeed).toFixed(2)),
    summary: typeof raw?.summary === 'string' ? raw.summary.slice(0, 200) : base.summary,
  };
}

/**
 * Deterministic local parser for instant/offline Holo Playground commands.
 * Understands shapes, morphing ("transform sphere into galaxy"), colors,
 * finger tracking, attraction/repulsion, gravity, and spin/zoom hints.
 */
export function parseLocalHoloCommand(command: string, current: HoloSceneConfig): HoloSceneConfig {
  const text = command.toLowerCase();
  const next: HoloSceneConfig = { ...current };

  const shapeKeywords: Array<[HoloShapeType, RegExp, string]> = [
    ['dragon', /\bdragon\b|\bserpent\b|\bwyrm\b/, 'Holographic Particle Dragon'],
    ['planet', /\bplanet\b|\bsaturn\b|\bglobe\b|\bworld\b|\bringed\b/, 'Rotating Ringed Planet'],
    ['face', /\bface\b|\bhuman\b|\bhead\b|\bportrait\b|\bmask\b/, 'Sculpted Holographic Face'],
    ['eye', /\beye\b|\biris\b|\bpupil\b|\bwatcher\b/, 'Giant Holographic Eye'],
    ['galaxy', /\bgalaxy\b|\bspiral\b|\bnebula\b|\bmilky way\b|\bcosmos\b/, 'Spiral Particle Galaxy'],
    ['dna', /\bdna\b|\bhelix\b|\bgenome\b|\bstrand\b/, 'Bio-Digital DNA Helix'],
    ['torus', /\btorus\b|\bknot\b|\bdonut\b|\bportal\b|\bring\b/, 'Quantum Energy Knot'],
    ['vortex', /\bvortex\b|\bblack hole\b|\bwhirlpool\b|\btornado\b|\bsingularity\b/, 'Gravity Vortex'],
    ['heart', /\bheart\b|\blove\b/, 'Volumetric Particle Heart'],
    ['sphere', /\bsphere\b|\borb\b|\bball\b/, 'Neural Energy Sphere'],
  ];

  // If "transform X into Y", prioritize target shape mentioned AFTER "into"/"to"
  const transformMatch = text.match(/(?:transform|morph|turn|convert)\s+.+?\s+(?:into|to)\s+(.+)$/);
  const searchTarget = transformMatch ? transformMatch[1] : text;

  for (const [id, regex, label] of shapeKeywords) {
    if (regex.test(searchTarget)) {
      next.shape = id;
      next.label = label;
      break;
    }
  }

  // Color detection
  const matchedColors: string[] = [];
  for (const [name, hex] of Object.entries(COLOR_MAP)) {
    if (new RegExp(`\\b${name}\\b`).test(text)) {
      matchedColors.push(hex);
    }
  }
  if (matchedColors.length >= 1) {
    next.primaryColor = matchedColors[0];
    next.secondaryColor = matchedColors[1] ?? matchedColors[0];
  }
  if (matchedColors.length >= 3) {
    next.accentColor = matchedColors[2];
  }

  // Interaction modes
  if (/\bfollow\b|\bfinger\b|\bcursor\b|\bhand\b|\btouch\b|\bmouse\b/.test(text)) {
    next.interactionMode = 'follow';
  } else if (/\brepel\b|\bpush\b|\bscatter\b|\bexplode\b/.test(text)) {
    next.interactionMode = 'repel';
  } else if (/\battract\b|\bpull\b|\bmagnet\b/.test(text)) {
    next.interactionMode = 'attract';
  } else if (/\borbit\b|\bfree camera\b|\brotate around\b/.test(text)) {
    next.interactionMode = 'orbit';
  }

  // Physics adjustments
  if (/\bzero gravity\b|\bfloat\b|\bno gravity\b/.test(text)) next.gravity = 0;
  else if (/\bheavy gravity\b|\bhigh gravity\b|\bfall\b/.test(text)) next.gravity = 1.0;
  else if (/\banti[- ]?gravity\b|\brise\b/.test(text)) next.gravity = -0.6;

  if (/\bfast\b|\bspin faster\b|\bhyper\b/.test(text)) next.spinSpeed = 1.35;
  else if (/\bslow\b|\bcalm\b|\bgentle\b/.test(text)) next.spinSpeed = 0.22;
  else if (/\bstop\b|\bfreeze\b/.test(text)) next.spinSpeed = 0;

  if (/\bzoom in\b|\bclose\b|\bgiant\b/.test(text)) next.cameraZoom = 9.2;
  else if (/\bzoom out\b|\bfar\b|\bwide\b/.test(text)) next.cameraZoom = 16.5;

  if (/\bchaotic\b|\bstorm\b|\bwild\b/.test(text)) next.turbulence = 0.9;
  else if (/\bstable\b|\bcrisp\b|\bclean\b/.test(text)) next.turbulence = 0.12;

  next.summary = `Morphed scene to ${next.label} (${next.interactionMode} mode).`;
  return next;
}
