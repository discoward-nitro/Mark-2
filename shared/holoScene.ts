/**
 * SENTINEL Hologram 3D Engine — Structured 3D Scene Contract & Offline Parser.
 * Used by both server AI interpreter (/api/holo/interpret) and client Three.js engine.
 * Supports real multi-part procedural 3D geometry (Solid, Wireframe, Holographic)
 * plus optional subtle framing particle aura.
 */

export type HoloShapeType =
  | 'car'
  | 'motorcycle'
  | 'sword'
  | 'castle'
  | 'building'
  | 'robot'
  | 'animal'
  | 'dragon'
  | 'planet'
  | 'galaxy'
  | 'eye'
  | 'face'
  | 'dna'
  | 'torus'
  | 'vortex'
  | 'heart'
  | 'sphere';

export type HoloRenderMode = 'solid' | 'wireframe' | 'hologram';
export type HoloAnimationMode = 'idle' | 'spin' | 'hover' | 'pulse' | 'drive';
export type HoloInteractionMode = 'orbit' | 'follow' | 'attract' | 'repel';

export interface HoloSceneConfig {
  shape: HoloShapeType;
  label: string;
  renderMode: HoloRenderMode;
  showParticles: boolean;
  animation: HoloAnimationMode;
  physicsBounce: boolean;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  interactionMode: HoloInteractionMode;
  particleCount: number; // 1000..12000
  particleSize: number; // 1.0..5.0
  gravity: number; // -1.0..1.5
  spinSpeed: number; // 0..2.5
  turbulence: number; // 0..1.5
  cameraZoom: number; // 6..22
  morphSpeed: number; // 0.8..5.0
  summary?: string;
  unsupportedReason?: string;
}

export const HOLO_SHAPES: Array<{
  id: HoloShapeType;
  label: string;
  category: 'object' | 'abstract';
}> = [
  { id: 'car', label: 'Sports Car', category: 'object' },
  { id: 'motorcycle', label: 'Motorcycle', category: 'object' },
  { id: 'sword', label: 'Cyber Blade', category: 'object' },
  { id: 'castle', label: 'Castle', category: 'object' },
  { id: 'building', label: 'Skyscraper', category: 'object' },
  { id: 'robot', label: 'Mecha Robot', category: 'object' },
  { id: 'animal', label: 'Cyber Wolf', category: 'object' },
  { id: 'dragon', label: 'Dragon', category: 'object' },
  { id: 'planet', label: 'Planet', category: 'object' },
  { id: 'galaxy', label: 'Galaxy', category: 'abstract' },
  { id: 'eye', label: 'Holo Eye', category: 'abstract' },
  { id: 'face', label: 'Face Mask', category: 'abstract' },
  { id: 'dna', label: 'DNA Helix', category: 'abstract' },
  { id: 'torus', label: 'Energy Knot', category: 'abstract' },
  { id: 'vortex', label: 'Vortex', category: 'abstract' },
  { id: 'heart', label: 'Heart', category: 'abstract' },
  { id: 'sphere', label: 'Core Sphere', category: 'abstract' },
];

export const DEFAULT_HOLO_SCENE: HoloSceneConfig = {
  shape: 'car',
  label: 'Apex GT Concept Car',
  renderMode: 'solid',
  showParticles: true,
  animation: 'spin',
  physicsBounce: false,
  primaryColor: '#00D4FF',
  secondaryColor: '#1E88FF',
  accentColor: '#FFB300',
  interactionMode: 'orbit',
  particleCount: 2800,
  particleSize: 2.0,
  gravity: 0.25,
  spinSpeed: 0.38,
  turbulence: 0.18,
  cameraZoom: 11.2,
  morphSpeed: 2.4,
  summary: '3D studio scene ready — switch between Solid 3D, Wireframe, and Hologram.',
};

const COLOR_MAP: Record<string, string> = {
  blue: '#1E88FF',
  cyan: '#00E5FF',
  aqua: '#00F5D4',
  electric: '#00B8FF',
  amber: '#FFB300',
  gold: '#FFC107',
  yellow: '#FACC15',
  orange: '#FF8F00',
  crimson: '#FF1744',
  red: '#FF2A54',
  purple: '#A855F7',
  violet: '#8B5CF6',
  pink: '#F472B6',
  emerald: '#10B981',
  green: '#22C55E',
  silver: '#CBD5E1',
  chrome: '#E2E8F0',
  white: '#F1F5F9',
  black: '#334155',
};

const SHAPE_KEYWORDS: Array<[HoloShapeType, RegExp, string]> = [
  ['car', /\b(sports?\s*car|car|sedan|coupe|supercar|vehicle|auto|lamborghini|ferrari|porsche|gt)\b/, 'Apex GT Concept Car'],
  ['motorcycle', /\b(motorcycle|motorbike|bike|sportbike|chopper|cycle)\b/, 'Cyber Sportbike'],
  ['sword', /\b(sword|katana|blade|saber|sabre|dagger|claymore|lightsaber)\b/, 'Cyber Katana Blade'],
  ['castle', /\b(castle|citadel|fortress|fort|keep|palace|tower keep)\b/, 'Citadel Fortress'],
  ['building', /\b(building|skyscraper|tower|high[- ]?rise|city tower|office)\b/, 'Futuristic Skyscraper'],
  ['robot', /\b(robot|mech|mecha|android|cyborg|bot|gundam|humanoid)\b/, 'Articulated Mecha Robot'],
  ['animal', /\b(animal|wolf|dog|fox|cat|panther|tiger|lion|hound|beast|creature)\b/, 'Cyber Wolf'],
  ['dragon', /\b(dragon|wyrm|wyvern|drake|serpent)\b/, 'Winged 3D Dragon'],
  ['planet', /\b(planet|saturn|globe|world|earth|mars|ringed)\b/, 'Ringed Planet & Moon'],
  ['face', /\b(face|human face|head|portrait|mask|bust)\b/, 'Sculpted Face Mask'],
  ['eye', /\b(eye|iris|pupil|watcher|optic)\b/, 'Holographic Optic Eye'],
  ['galaxy', /\b(galaxy|spiral|nebula|milky way|cosmos)\b/, 'Spiral Galaxy'],
  ['dna', /\b(dna|helix|genome|strand)\b/, 'Bio-Digital DNA Helix'],
  ['torus', /\b(torus|knot|donut|portal|ring)\b/, 'Quantum Energy Knot'],
  ['vortex', /\b(vortex|black hole|whirlpool|tornado|singularity)\b/, 'Gravity Vortex'],
  ['heart', /\b(heart|love)\b/, 'Sculpted 3D Heart'],
  ['sphere', /\b(sphere|orb|ball|core)\b/, 'Core Energy Sphere'],
];

const SUPPORTED_SUMMARY =
  'car, motorcycle, sword, castle, building, robot, animal (wolf), dragon, planet, galaxy, eye, face, DNA, torus, vortex, heart, sphere';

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
  const validRenderModes = new Set<HoloRenderMode>(['solid', 'wireframe', 'hologram']);
  const validAnimations = new Set<HoloAnimationMode>(['idle', 'spin', 'hover', 'pulse', 'drive']);
  const validModes = new Set<HoloInteractionMode>(['orbit', 'follow', 'attract', 'repel']);
  const clamp = (n: unknown, min: number, max: number, fb: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;

  return {
    shape: raw?.shape && validShapes.has(raw.shape) ? raw.shape : base.shape,
    label:
      typeof raw?.label === 'string' && raw.label.trim()
        ? raw.label.trim().slice(0, 60)
        : base.label,
    renderMode:
      raw?.renderMode && validRenderModes.has(raw.renderMode)
        ? raw.renderMode
        : base.renderMode,
    showParticles:
      typeof raw?.showParticles === 'boolean' ? raw.showParticles : base.showParticles,
    animation:
      raw?.animation && validAnimations.has(raw.animation) ? raw.animation : base.animation,
    physicsBounce:
      typeof raw?.physicsBounce === 'boolean' ? raw.physicsBounce : base.physicsBounce,
    primaryColor: sanitizeHex(raw?.primaryColor, base.primaryColor),
    secondaryColor: sanitizeHex(raw?.secondaryColor, base.secondaryColor),
    accentColor: sanitizeHex(raw?.accentColor, base.accentColor),
    interactionMode:
      raw?.interactionMode && validModes.has(raw.interactionMode)
        ? raw.interactionMode
        : base.interactionMode,
    particleCount: Math.round(clamp(raw?.particleCount, 1000, 12000, base.particleCount)),
    particleSize: Number(clamp(raw?.particleSize, 1.0, 5.0, base.particleSize).toFixed(2)),
    gravity: Number(clamp(raw?.gravity, -1.0, 1.5, base.gravity).toFixed(2)),
    spinSpeed: Number(clamp(raw?.spinSpeed, 0, 2.5, base.spinSpeed).toFixed(2)),
    turbulence: Number(clamp(raw?.turbulence, 0, 1.5, base.turbulence).toFixed(2)),
    cameraZoom: Number(clamp(raw?.cameraZoom, 6, 22, base.cameraZoom).toFixed(1)),
    morphSpeed: Number(clamp(raw?.morphSpeed, 0.8, 5.0, base.morphSpeed).toFixed(2)),
    summary: typeof raw?.summary === 'string' ? raw.summary.slice(0, 220) : base.summary,
    unsupportedReason:
      typeof raw?.unsupportedReason === 'string' && raw.unsupportedReason.trim()
        ? raw.unsupportedReason.trim().slice(0, 260)
        : undefined,
  };
}

/**
 * Deterministic local parser for instant/offline Holo Playground commands.
 * Detects real 3D objects, render modes (solid/wireframe/hologram), animations,
 * colors, physics, and honestly reports unsupported requested objects.
 */
export function parseLocalHoloCommand(command: string, current: HoloSceneConfig): HoloSceneConfig {
  const text = command.toLowerCase().trim();
  const next: HoloSceneConfig = { ...current, unsupportedReason: undefined };

  // If "transform X into Y", prioritize target shape mentioned AFTER "into"/"to"
  const transformMatch = text.match(/(?:transform|morph|turn|convert|switch)\s+.+?\s+(?:into|to)\s+(.+)$/);
  const searchTarget = transformMatch ? transformMatch[1] : text;

  let matchedShape = false;
  for (const [id, regex, label] of SHAPE_KEYWORDS) {
    if (regex.test(searchTarget)) {
      next.shape = id;
      next.label = label;
      matchedShape = true;
      if (id === 'car' || id === 'motorcycle') {
        next.animation = 'drive';
      } else if (id === 'sword' || id === 'robot' || id === 'dragon') {
        next.animation = 'hover';
      } else if (id === 'castle' || id === 'building') {
        next.animation = 'idle';
      } else {
        next.animation = 'spin';
      }
      break;
    }
  }

  // Render mode detection
  let matchedRenderMode = false;
  if (/\b(wireframe|wire|mesh|blueprint|grid lines|skeleton)\b/.test(text)) {
    next.renderMode = 'wireframe';
    matchedRenderMode = true;
  } else if (/\b(hologram|holographic|holo|glowing|translucent|ghost)\b/.test(text)) {
    next.renderMode = 'hologram';
    matchedRenderMode = true;
  } else if (/\b(solid|realistic|pbr|metallic|metal|material|opaque|studio)\b/.test(text)) {
    next.renderMode = 'solid';
    matchedRenderMode = true;
  }

  // Particle aura toggle
  if (/\b(no particles|hide particles|particles off|clear aura|no dust)\b/.test(text)) {
    next.showParticles = false;
  } else if (/\b(show particles|particles on|with particles|add aura|particle aura)\b/.test(text)) {
    next.showParticles = true;
  }

  // Animation & physics
  if (/\b(drop|bounce|physics drop|fall down)\b/.test(text)) {
    next.physicsBounce = true;
  } else if (/\b(hover|float|levitate)\b/.test(text)) {
    next.animation = 'hover';
    next.physicsBounce = false;
  } else if (/\b(drive|roll|wheels)\b/.test(text)) {
    next.animation = 'drive';
  } else if (/\b(pulse|breathe)\b/.test(text)) {
    next.animation = 'pulse';
  } else if (/\b(stop|freeze|pause|still)\b/.test(text)) {
    next.animation = 'idle';
    next.spinSpeed = 0;
  } else if (/\b(spin|rotate)\b/.test(text)) {
    next.animation = 'spin';
    if (next.spinSpeed < 0.2) next.spinSpeed = 0.55;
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
  let matchedInteraction = false;
  if (/\b(follow|finger|cursor|hand|touch|mouse)\b/.test(text)) {
    next.interactionMode = 'follow';
    matchedInteraction = true;
  } else if (/\b(repel|push|scatter|explode)\b/.test(text)) {
    next.interactionMode = 'repel';
    matchedInteraction = true;
  } else if (/\b(attract|pull|magnet)\b/.test(text)) {
    next.interactionMode = 'attract';
    matchedInteraction = true;
  } else if (/\b(orbit|free camera|rotate around)\b/.test(text)) {
    next.interactionMode = 'orbit';
    matchedInteraction = true;
  }

  // Speed & Zoom
  if (/\b(fast|faster|hyper|speed up)\b/.test(text)) next.spinSpeed = 1.25;
  else if (/\b(slow|slower|calm|gentle)\b/.test(text)) next.spinSpeed = 0.22;

  if (/\b(zoom in|close|closer|giant|bigger)\b/.test(text)) next.cameraZoom = 8.4;
  else if (/\b(zoom out|far|farther|wide|smaller)\b/.test(text)) next.cameraZoom = 15.8;

  if (/\b(zero gravity|no gravity)\b/.test(text)) next.gravity = 0;
  else if (/\b(heavy gravity|high gravity)\b/.test(text)) next.gravity = 1.0;

  // Honest unsupported-object detection when user explicitly asks to create/build/show something unrecognized
  const createMatch = text.match(/^(?:create|build|generate|make|render|spawn|show|draw)\s+(?:a|an|the|some)?\s*(.+)$/);
  if (
    createMatch &&
    !matchedShape &&
    !matchedRenderMode &&
    !matchedInteraction &&
    matchedColors.length === 0
  ) {
    const requested = createMatch[1].slice(0, 48).trim();
    const isModifierOnly = /\b(particles|glow|faster|slower|bigger|smaller|gravity|bounce|drop|spin|stop|zoom)\b/.test(
      requested
    );
    if (requested && !isModifierOnly) {
      next.unsupportedReason = `Cannot procedurally generate "${requested}" yet (no multi-part mesh template). Keeping ${current.label}. Available 3D models: ${SUPPORTED_SUMMARY}.`;
      next.summary = next.unsupportedReason;
      return next;
    }
  }

  next.summary = `Built ${next.label} (${next.renderMode.toUpperCase()} · ${next.animation}).`;
  return next;
}
