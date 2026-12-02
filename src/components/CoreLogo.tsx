import React, { useEffect, useRef, useState } from 'react';
import type { AssistantMode } from '../../shared/persona';

export type CoreActivityState = 'idle' | 'thinking' | 'listening' | 'speaking';

interface CoreLogoProps {
  mode?: AssistantMode;
  state?: CoreActivityState;
  size?: number;
  className?: string;
  /** Kept for backward prop compatibility; frameless orb never draws boxes or corner brackets */
  showBrackets?: boolean;
  stressCalm?: boolean;
  label?: string;
  onLongPress?: () => void;
  onClick?: () => void;
}

interface SphereParticle3D {
  /** Spherical latitude / longitude */
  theta: number;
  phi: number;
  /** Base radial shell 0.22..1.06 */
  rNorm: number;
  /** Drift / orbit speed */
  speed: number;
  /** Smooth noise phase seeds */
  n1: number;
  n2: number;
  /** Fragment length / particle size */
  len: number;
  /** 0 = tangential arc/line fragment, 1 = radial micro-shard, 2 = glowing spark particle */
  kind: 0 | 1 | 2;
  /** Color tier: 0 = deep/primary, 1 = secondary, 2 = white-hot */
  tier: 0 | 1 | 2;
  alpha: number;
  layer: number;
}

interface CrystalFacet3D {
  theta: number;
  phi: number;
  rNorm: number;
  polyRadius: number;
  sides: number;
  spin: number;
  phase: number;
  alpha: number;
}

interface LightningFilament {
  theta: number;
  phi: number;
  reach: number;
  phase: number;
  branches: number;
}

interface UltronGyroOrbit {
  radius: number;
  tiltX: number;
  tiltY: number;
  tiltZ: number;
  precessX: number;
  precessY: number;
  spin: number;
  dashed: boolean;
  segments: number;
  nodeCount: number;
  weight: number;
}

/** Deterministic PRNG for stable organic distribution across renders */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth continuous trigonometric noise in [-1, 1] */
function smoothNoise(a: number, b: number, t: number): number {
  return (
    Math.sin(a * 1.7 + t * 0.9) * 0.52 +
    Math.cos(b * 2.3 - t * 0.72) * 0.32 +
    Math.sin((a + b) * 1.1 + t * 1.35) * 0.16
  );
}

/** Rotate 3D vector around X then Y axes for smooth 3D sphere tilt + depth parallax */
function project3D(
  x: number,
  y: number,
  z: number,
  rotX: number,
  rotY: number,
  fov = 3.2
): { px: number; py: number; depth: number; scale: number } {
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const x1 = x * cosY - z * sinY;
  const z1 = x * sinY + z * cosY;

  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);
  const y2 = y * cosX - z1 * sinX;
  const z2 = y * sinX + z1 * cosX;

  const scale = fov / (fov - z2);
  const depth = (z2 + 1.2) / 2.4; // ~0 (back) .. ~1 (front)
  return { px: x1 * scale, py: y2 * scale, depth: Math.max(0.08, Math.min(1, depth)), scale };
}

/**
 * SENTINEL Frameless 3D Particle Sphere Orb.
 * - Strictly TRANSPARENT canvas: ZERO square/rectangular background, ZERO frame, ZERO corner brackets.
 * - Soft radial breathing room (sphere radius ~36% of canvas size) so glow & particles fade smoothly
 *   to 0 alpha well inside the canvas edges with zero hard clipping.
 * - Continuous 3D particle motion (drifting, orbiting, smooth noise sway, 3D breathing & tilt parallax).
 * - Auto-reduces particle density smoothly on slower phones if draw times exceed budget.
 * - Strict 30fps cap, pauses when tab is hidden, respects prefers-reduced-motion.
 * - Three signature designs:
 *   1. JARVIS (#00B8FF / #7DF9FF): translucent crystalline plasma sphere with 3D faceted glassy shards,
 *      glowing edges, internal crackling lightning filaments, and soft blue haze.
 *   2. MIX (#FFB300 / #FF8F00): dense 3D sphere of thousands of glowing line fragments, circuit shards,
 *      and drifting sparks around a bright swirling knot of light in the center.
 *   3. ULTRON (#FF1744 / #B71C1C): many thin tilted 3D elliptical orbit rings, dashed arcs, radial
 *      spike lines, and small orbital ring nodes slowly precessing.
 */
export const CoreLogo: React.FC<CoreLogoProps> = ({
  mode = 'mix',
  state = 'idle',
  size = 48,
  className = '',
  stressCalm = false,
  label = 'SENTINEL Core',
  onLongPress,
  onClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ mode, state, stressCalm });
  stateRef.current = { mode, state, stressCalm };

  const [pressing, setPressing] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const tiltTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const tiltCurrentRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setPressing(false);
  };

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Detect low-core phones for initial quality scale, plus live adaptive throttle below
    const hwCores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const initialScale = hwCores <= 4 ? 0.68 : 1.0;

    // Hero canvas renders up to 2,200 moving 3D particles/fragments; compact header/avatar scales cleanly
    const maxParticles =
      size >= 220 ? 2200 : size >= 130 ? 980 : size >= 44 ? 220 : 110;
    const rand = mulberry32(83917 + size);

    const particles: SphereParticle3D[] = [];
    for (let i = 0; i < maxParticles; i += 1) {
      const band = rand();
      let rNorm: number;
      if (band < 0.56) {
        // Dense shimmering outer 3D shell
        rNorm = 0.78 + rand() * 0.24;
      } else if (band < 0.84) {
        // Mid 3D circuit/plasma lattice
        rNorm = 0.44 + rand() * 0.34;
      } else {
        // Inner nebula + outer drifting stardust halo (fades softly to transparent)
        rNorm = rand() < 0.62 ? 0.16 + rand() * 0.28 : 1.02 + rand() * 0.22;
      }

      // Uniform spherical surface distribution via arccos
      const u = rand() * 2 - 1;
      const phi = Math.acos(Math.max(-1, Math.min(1, u)));
      const theta = rand() * Math.PI * 2;

      const kindRoll = rand();
      const kind: 0 | 1 | 2 = kindRoll < 0.44 ? 0 : kindRoll < 0.66 ? 1 : 2;
      const tierRoll = rand();
      const tier: 0 | 1 | 2 = tierRoll < 0.38 ? 0 : tierRoll < 0.82 ? 1 : 2;

      particles.push({
        theta,
        phi,
        rNorm,
        speed: (rand() < 0.5 ? 1 : -1) * (0.09 + rand() * 0.26),
        n1: rand() * Math.PI * 2,
        n2: rand() * Math.PI * 2,
        len: kind === 0 ? 0.045 + rand() * 0.12 : 0.025 + rand() * 0.065,
        kind,
        tier,
        alpha: 0.22 + rand() * 0.68,
        layer: i % 3,
      });
    }

    // JARVIS 3D crystalline glassy facets & lightning filaments
    const facetCount = size >= 180 ? 34 : size >= 90 ? 18 : 10;
    const facets: CrystalFacet3D[] = [];
    for (let i = 0; i < facetCount; i += 1) {
      const u = rand() * 2 - 1;
      facets.push({
        theta: rand() * Math.PI * 2,
        phi: Math.acos(Math.max(-1, Math.min(1, u))),
        rNorm: 0.42 + rand() * 0.52,
        polyRadius: 0.14 + rand() * 0.2,
        sides: rand() < 0.5 ? 5 : 6,
        spin: (rand() < 0.5 ? 1 : -1) * (0.16 + rand() * 0.32),
        phase: rand() * Math.PI * 2,
        alpha: 0.15 + rand() * 0.34,
      });
    }

    const filamentCount = size >= 180 ? 14 : size >= 90 ? 9 : 5;
    const filaments: LightningFilament[] = [];
    for (let i = 0; i < filamentCount; i += 1) {
      filaments.push({
        theta: (i / filamentCount) * Math.PI * 2 + rand() * 0.3,
        phi: Math.PI * (0.25 + rand() * 0.5),
        reach: 0.64 + rand() * 0.34,
        phase: rand() * Math.PI * 2,
        branches: size >= 120 ? 2 : 1,
      });
    }

    // ULTRON 3D precessing gyroscope orbits
    const gyroOrbits: UltronGyroOrbit[] = [
      { radius: 1.0, tiltX: 0.52, tiltY: 0.24, tiltZ: 0.38, precessX: 0.14, precessY: 0.22, spin: 0.48, dashed: true, segments: 18, nodeCount: 3, weight: 0.011 },
      { radius: 0.96, tiltX: -0.78, tiltY: 0.44, tiltZ: -0.62, precessX: -0.18, precessY: 0.15, spin: -0.58, dashed: false, segments: 4, nodeCount: 2, weight: 0.013 },
      { radius: 0.89, tiltX: 1.12, tiltY: -0.35, tiltZ: 1.18, precessX: 0.22, precessY: -0.19, spin: 0.72, dashed: true, segments: 24, nodeCount: 4, weight: 0.0095 },
      { radius: 0.80, tiltX: -1.18, tiltY: -0.64, tiltZ: -1.28, precessX: -0.16, precessY: -0.24, spin: 0.52, dashed: true, segments: 14, nodeCount: 2, weight: 0.011 },
      { radius: 0.68, tiltX: 0.84, tiltY: 0.95, tiltZ: 0.76, precessX: 0.26, precessY: 0.18, spin: -0.84, dashed: false, segments: 3, nodeCount: 2, weight: 0.010 },
      { radius: 0.54, tiltX: -0.34, tiltY: -1.12, tiltZ: -0.45, precessX: -0.28, precessY: 0.22, spin: 0.96, dashed: true, segments: 12, nodeCount: 1, weight: 0.0085 },
      { radius: 0.40, tiltX: 1.38, tiltY: 0.28, tiltZ: 0.22, precessX: 0.31, precessY: -0.26, spin: -1.12, dashed: true, segments: 8, nodeCount: 0, weight: 0.008 },
    ];

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = reducedMotionQuery.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    reducedMotionQuery.addEventListener?.('change', handleMotionChange);

    // Subtle global pointer parallax for the big hero orb
    const handleGlobalMove = (e: PointerEvent) => {
      if (size < 160) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 0.42;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 0.42;
      tiltTargetRef.current = { x: ny, y: nx };
    };
    if (size >= 160) {
      window.addEventListener('pointermove', handleGlobalMove, { passive: true });
    }

    let rafId = 0;
    let lastFrameMs = 0;
    let simTime = 0;
    let qualityScale = initialScale;
    let slowFrameStreak = 0;
    const FRAME_INTERVAL = 1000 / 30; // Strict 30fps cap

    const drawRipples = (
      cx: number,
      cy: number,
      maxR: number,
      t: number,
      activeState: CoreActivityState,
      glowRgba: string
    ) => {
      if (activeState !== 'listening' && activeState !== 'speaking') return;
      const count = activeState === 'listening' ? 3 : 2;
      for (let i = 0; i < count; i += 1) {
        const phase = ((t * (activeState === 'listening' ? 0.72 : 1.08)) + i / count) % 1;
        const rr = maxR * (0.28 + phase * 0.96);
        const edgeFade = Math.max(0, 1 - phase);
        const alpha = edgeFade * (activeState === 'listening' ? 0.52 : 0.36);
        ctx.strokeStyle = `${glowRgba} ${alpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.9, size * 0.007);
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    const drawJarvis = (
      t: number,
      cx: number,
      cy: number,
      maxR: number,
      activeState: CoreActivityState,
      speedMult: number,
      breathe: number,
      brightness: number,
      rotX: number,
      rotY: number,
      calm: boolean,
      activeCount: number
    ) => {
      const deep = calm ? '#0D9488' : '#0066CC';
      const primary = calm ? '#2DD4BF' : '#00B8FF';
      const secondary = calm ? '#99F6E4' : '#7DF9FF';
      const hot = '#ECFEFF';
      const glowRgba = calm ? 'rgba(45, 212, 191,' : 'rgba(0, 184, 255,';
      const deepRgba = calm ? 'rgba(13, 148, 136,' : 'rgba(0, 102, 204,';

      // Soft blue volumetric plasma haze fading cleanly to transparent well before canvas edge
      const haze = ctx.createRadialGradient(cx, cy, maxR * 0.05, cx, cy, maxR * 1.28);
      haze.addColorStop(0, `${glowRgba} ${Math.min(0.46 * brightness, 0.72)})`);
      haze.addColorStop(0.38, `${deepRgba} ${Math.min(0.24 * brightness, 0.42)})`);
      haze.addColorStop(0.74, `${deepRgba} 0.07)`);
      haze.addColorStop(1, `${deepRgba} 0)`);
      ctx.fillStyle = haze;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 1.28, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawRipples(cx, cy, maxR, t, activeState, glowRgba);

      // Layered translucent crystalline organic membranes
      const membraneCount = size >= 110 ? 3 : 2;
      for (let m = 0; m < membraneCount; m += 1) {
        const baseR = maxR * (0.94 - m * 0.16) * breathe;
        const steps = size >= 130 ? 40 : 22;
        ctx.beginPath();
        for (let i = 0; i <= steps; i += 1) {
          const a = (i / steps) * Math.PI * 2;
          const wave =
            1 +
            0.06 * Math.sin(a * 5 + t * (0.52 + m * 0.16) * speedMult + rotY) +
            0.04 * Math.cos(a * 8 - t * (0.74 + m * 0.12) * speedMult + rotX);
          const x = cx + Math.cos(a) * baseR * wave;
          const y = cy + Math.sin(a) * baseR * wave;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = `${glowRgba} ${(0.05 + m * 0.03).toFixed(3)})`;
        ctx.fill();
        ctx.strokeStyle = m === 0 ? secondary : primary;
        ctx.globalAlpha = Math.min(0.92, (0.5 + m * 0.15) * brightness);
        ctx.lineWidth = Math.max(0.85, size * (m === 0 ? 0.0085 : 0.0055));
        ctx.stroke();
      }

      // 3D faceted glassy crystalline shards orbiting inside the plasma sphere
      for (let i = 0; i < facets.length; i += 1) {
        const f = facets[i];
        const th = f.theta + t * f.spin * 0.55 * speedMult;
        const ph = f.phi + smoothNoise(f.theta, f.phase, t * 0.6) * 0.16;
        const r = f.rNorm * breathe;
        const x3 = Math.sin(ph) * Math.cos(th) * r;
        const y3 = Math.cos(ph) * r;
        const z3 = Math.sin(ph) * Math.sin(th) * r;
        const p = project3D(x3, y3, z3, rotX, rotY);

        const fx = cx + p.px * maxR * 0.82;
        const fy = cy + p.py * maxR * 0.82;
        const polyR = maxR * f.polyRadius * p.scale * 0.72;
        const localRot = f.phase + t * f.spin * speedMult;

        ctx.beginPath();
        for (let s = 0; s < f.sides; s += 1) {
          const a = localRot + (s / f.sides) * Math.PI * 2;
          const px = fx + Math.cos(a) * polyR;
          const py = fy + Math.sin(a) * polyR * 0.72;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.globalAlpha = Math.min(0.9, f.alpha * p.depth * brightness);
        ctx.fillStyle = `${glowRgba} 0.11)`;
        ctx.fill();
        ctx.strokeStyle = i % 3 === 0 ? hot : secondary;
        ctx.lineWidth = Math.max(0.55, size * 0.0038 * p.scale);
        ctx.stroke();
      }

      // Internal branching lightning-like filaments crackling from the core
      const segs = size >= 140 ? 8 : 5;
      for (let i = 0; i < filaments.length; i += 1) {
        const fl = filaments[i];
        const flicker = 0.5 + 0.5 * Math.sin(t * 7.8 * speedMult + fl.phase * 3.1);
        if (flicker < 0.2 && activeState === 'idle') continue;

        const th = fl.theta + t * 0.14 * speedMult * (i % 2 === 0 ? 1 : -1);
        const ph = fl.phi + Math.sin(t * 0.7 + fl.phase) * 0.15;
        const end3 = project3D(
          Math.sin(ph) * Math.cos(th) * fl.reach * breathe,
          Math.cos(ph) * fl.reach * breathe,
          Math.sin(ph) * Math.sin(th) * fl.reach * breathe,
          rotX,
          rotY
        );
        const ex = cx + end3.px * maxR;
        const ey = cy + end3.py * maxR;
        const dx = ex - cx;
        const dy = ey - cy;
        const angle = Math.atan2(dy, dx);
        const perp = angle + Math.PI / 2;

        ctx.strokeStyle = i % 2 === 0 ? hot : secondary;
        ctx.globalAlpha = Math.min(1, (0.38 + 0.54 * flicker) * end3.depth * brightness);
        ctx.lineWidth = Math.max(0.7, size * 0.0046);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        for (let s = 1; s <= segs; s += 1) {
          const frac = s / segs;
          const jag = Math.sin(t * 15 + i * 2.9 + s * 2.4) * maxR * 0.075 * frac;
          const bx = cx + dx * frac + Math.cos(perp) * jag;
          const by = cy + dy * frac + Math.sin(perp) * jag;
          ctx.lineTo(bx, by);
          if (s === Math.floor(segs * 0.52) && fl.branches > 0) {
            const bAngle = angle + (i % 2 === 0 ? 0.55 : -0.55);
            const bLen = Math.hypot(dx, dy) * 0.34;
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(bAngle) * bLen, by + Math.sin(bAngle) * bLen);
            ctx.moveTo(bx, by);
          }
        }
        ctx.stroke();
      }

      // Free-floating 3D glowing crystalline particles & shimmering dust
      const jarvisCount = Math.floor(activeCount * 0.75);
      const tierColors = [primary, secondary, hot];
      for (let i = 0; i < jarvisCount; i += 1) {
        const pt = particles[i];
        const sway = smoothNoise(pt.n1, pt.n2, t * 0.85 * speedMult);
        const th = pt.theta + t * pt.speed * speedMult + sway * 0.14;
        const ph = pt.phi + sway * 0.09;
        const r = pt.rNorm * breathe * (1 + 0.04 * sway);

        const x3 = Math.sin(ph) * Math.cos(th) * r;
        const y3 = Math.cos(ph) * r;
        const z3 = Math.sin(ph) * Math.sin(th) * r;
        const proj = project3D(x3, y3, z3, rotX, rotY);

        const px = cx + proj.px * maxR;
        const py = cy + proj.py * maxR;
        const distFromCenter = Math.hypot(px - cx, py - cy);
        const edgeFade = Math.max(0, 1 - Math.max(0, distFromCenter - maxR * 0.92) / (maxR * 0.42));
        const alpha = Math.min(0.95, pt.alpha * proj.depth * edgeFade * brightness);
        if (alpha < 0.03) continue;

        ctx.globalAlpha = alpha;
        if (pt.kind === 0 && size >= 60) {
          ctx.strokeStyle = tierColors[pt.tier];
          ctx.lineWidth = Math.max(0.5, size * 0.0026 * proj.scale);
          const a = Math.atan2(py - cy, px - cx) + Math.PI / 2;
          const segLen = maxR * pt.len * 0.48 * proj.scale;
          ctx.beginPath();
          ctx.moveTo(px - Math.cos(a) * segLen, py - Math.sin(a) * segLen);
          ctx.lineTo(px + Math.cos(a) * segLen, py + Math.sin(a) * segLen);
          ctx.stroke();
        } else {
          ctx.fillStyle = tierColors[pt.tier];
          const dotR = Math.max(0.55, size * (pt.tier === 2 ? 0.0048 : 0.0032) * proj.scale);
          ctx.beginPath();
          ctx.arc(px, py, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Luminous white-cyan core heart
      const coreR = maxR * 0.34 * breathe;
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
      coreGrad.addColorStop(0, '#FFFFFF');
      coreGrad.addColorStop(0.26, hot);
      coreGrad.addColorStop(0.56, secondary);
      coreGrad.addColorStop(0.84, `${glowRgba} 0.34)`);
      coreGrad.addColorStop(1, `${glowRgba} 0)`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Subtle deep-cyan outer energy shimmer
      ctx.strokeStyle = deep;
      ctx.globalAlpha = 0.14 * brightness;
      ctx.lineWidth = Math.max(1, size * 0.006);
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 1.02 * breathe, t * 0.2, t * 0.2 + Math.PI * 0.65);
      ctx.stroke();

      ctx.restore();
    };

    const drawMix = (
      t: number,
      cx: number,
      cy: number,
      maxR: number,
      activeState: CoreActivityState,
      speedMult: number,
      breathe: number,
      brightness: number,
      rotX: number,
      rotY: number,
      calm: boolean,
      activeCount: number
    ) => {
      const deep = calm ? '#0EA5E9' : '#CC6600';
      const primary = calm ? '#5EEAD4' : '#FF8F00';
      const secondary = calm ? '#99F6E4' : '#FFB300';
      const hot = calm ? '#F0FDFA' : '#FFF8E1';
      const glowRgba = calm ? 'rgba(94, 234, 212,' : 'rgba(255, 179, 0,';
      const deepRgba = calm ? 'rgba(14, 165, 233,' : 'rgba(204, 102, 0,';

      // Soft warm amber volumetric glow fading completely to transparent before canvas border
      const haze = ctx.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR * 1.28);
      haze.addColorStop(0, `${glowRgba} ${Math.min(0.46 * brightness, 0.72)})`);
      haze.addColorStop(0.42, `${deepRgba} ${Math.min(0.22 * brightness, 0.38)})`);
      haze.addColorStop(0.76, `${deepRgba} 0.06)`);
      haze.addColorStop(1, `${deepRgba} 0)`);
      ctx.fillStyle = haze;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 1.28, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawRipples(cx, cy, maxR, t, activeState, glowRgba);

      // Thousands of moving 3D amber/gold line fragments, circuit shards & sparks
      const tierColors = [primary, secondary, hot];
      const baseStroke = Math.max(0.55, size * 0.0031);

      for (let i = 0; i < activeCount; i += 1) {
        const pt = particles[i];
        const sway = smoothNoise(pt.n1, pt.n2, t * 0.9 * speedMult);
        const layerSpeed = pt.layer === 0 ? 0.85 : pt.layer === 1 ? -1.1 : 1.35;
        const th = pt.theta + t * pt.speed * layerSpeed * speedMult + sway * 0.1;
        const ph = pt.phi + sway * 0.08;
        const r = pt.rNorm * breathe * (1 + 0.03 * sway);

        const x3 = Math.sin(ph) * Math.cos(th) * r;
        const y3 = Math.cos(ph) * r;
        const z3 = Math.sin(ph) * Math.sin(th) * r;
        const proj = project3D(x3, y3, z3, rotX, rotY);

        const px = cx + proj.px * maxR;
        const py = cy + proj.py * maxR;
        const dist = Math.hypot(px - cx, py - cy);
        const edgeFade = Math.max(0, 1 - Math.max(0, dist - maxR * 0.95) / (maxR * 0.38));
        const shimmer = 0.78 + 0.22 * Math.sin(t * 2.6 + pt.n1);
        const alpha = Math.min(0.96, pt.alpha * proj.depth * edgeFade * shimmer * brightness);
        if (alpha < 0.03) continue;

        ctx.globalAlpha = alpha;
        const color = tierColors[pt.tier];

        if (pt.kind === 0) {
          // Tangential circuit-like shard fragment
          const tanAngle = Math.atan2(py - cy, px - cx) + Math.PI / 2;
          const halfLen = maxR * pt.len * 0.56 * proj.scale;
          ctx.strokeStyle = color;
          ctx.lineWidth = baseStroke * (pt.tier === 2 ? 1.3 : 0.95) * proj.scale;
          ctx.beginPath();
          ctx.moveTo(px - Math.cos(tanAngle) * halfLen, py - Math.sin(tanAngle) * halfLen);
          ctx.lineTo(px + Math.cos(tanAngle) * halfLen, py + Math.sin(tanAngle) * halfLen);
          ctx.stroke();
        } else if (pt.kind === 1) {
          // Radial circuit micro-spoke
          const radAngle = Math.atan2(py - cy, px - cx);
          const spokeLen = maxR * pt.len * 0.65 * proj.scale;
          ctx.strokeStyle = color;
          ctx.lineWidth = baseStroke * 0.85 * proj.scale;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px + Math.cos(radAngle) * spokeLen, py + Math.sin(radAngle) * spokeLen);
          ctx.stroke();
        } else {
          // Glowing floating spark
          const dotR = Math.max(0.55, size * (pt.tier === 2 ? 0.0048 : 0.0031) * proj.scale);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(px, py, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Rotating inner golden circuit ribbons
      const ribbons = [
        { rad: maxR * 0.92, rot: t * 0.16 * speedMult, segs: 3, span: 0.42, w: 0.0065, color: primary, alpha: 0.52 },
        { rad: maxR * 0.74, rot: -t * 0.28 * speedMult, segs: 4, span: 0.36, w: 0.0095, color: secondary, alpha: 0.58 },
        { rad: maxR * 0.54, rot: t * 0.42 * speedMult, segs: 2, span: 0.52, w: 0.015, color: deep, alpha: 0.45 },
        { rad: maxR * 0.40, rot: -t * 0.58 * speedMult, segs: 3, span: 0.48, w: 0.010, color: hot, alpha: 0.76 },
      ];
      ctx.lineCap = 'round';
      for (const rb of ribbons) {
        ctx.strokeStyle = rb.color;
        ctx.globalAlpha = Math.min(1, rb.alpha * brightness);
        ctx.lineWidth = Math.max(0.8, size * rb.w);
        const step = (Math.PI * 2) / rb.segs;
        for (let s = 0; s < rb.segs; s += 1) {
          const a0 = rb.rot + s * step;
          ctx.beginPath();
          ctx.arc(cx, cy, rb.rad * breathe, a0, a0 + step * rb.span);
          ctx.stroke();
        }
      }

      // Bright swirling knot of light in the center
      ctx.save();
      ctx.translate(cx, cy);
      const knotR = maxR * 0.27 * breathe;
      const loops = size >= 96 ? 8 : 5;
      for (let k = 0; k < loops; k += 1) {
        ctx.save();
        const dir = k % 2 === 0 ? 1 : -1;
        ctx.rotate((k * Math.PI) / loops + t * (0.52 + k * 0.12) * speedMult * dir);
        ctx.strokeStyle = k < 3 ? hot : secondary;
        ctx.globalAlpha = k < 3 ? 0.9 : 0.6;
        ctx.lineWidth = Math.max(0.85, size * (k < 2 ? 0.011 : 0.0065));
        ctx.beginPath();
        ctx.ellipse(
          Math.sin(t * 1.8 + k) * knotR * 0.14,
          Math.cos(t * 1.5 + k) * knotR * 0.11,
          knotR * (0.82 + (k % 3) * 0.18),
          knotR * (0.34 + (k % 2) * 0.18),
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
        ctx.restore();
      }

      // Sweeping incandescent flare arc off the knot
      ctx.save();
      ctx.rotate(t * 0.38 * speedMult);
      ctx.strokeStyle = hot;
      ctx.globalAlpha = 0.78;
      ctx.lineWidth = Math.max(0.95, size * 0.0095);
      ctx.beginPath();
      ctx.arc(-knotR * 0.24, knotR * 0.12, knotR * 1.24, -Math.PI * 0.82, -Math.PI * 0.08);
      ctx.stroke();
      ctx.restore();

      const coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, knotR * 1.15);
      coreGrad.addColorStop(0, '#FFFFFF');
      coreGrad.addColorStop(0.28, hot);
      coreGrad.addColorStop(0.56, secondary);
      coreGrad.addColorStop(0.84, `${glowRgba} 0.36)`);
      coreGrad.addColorStop(1, `${glowRgba} 0)`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, 0, knotR * 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    };

    const drawUltron = (
      t: number,
      cx: number,
      cy: number,
      maxR: number,
      activeState: CoreActivityState,
      speedMult: number,
      breathe: number,
      brightness: number,
      rotX: number,
      rotY: number,
      calm: boolean,
      activeCount: number
    ) => {
      const deep = calm ? '#0EA5E9' : '#B71C1C';
      const primary = calm ? '#5EEAD4' : '#FF1744';
      const secondary = calm ? '#99F6E4' : '#FF5252';
      const hot = calm ? '#F0FDFA' : '#FFE5EA';
      const glowRgba = calm ? 'rgba(94, 234, 212,' : 'rgba(255, 23, 68,';
      const deepRgba = calm ? 'rgba(14, 165, 233,' : 'rgba(183, 28, 28,';

      // Soft crimson aura fading smoothly to transparent
      const haze = ctx.createRadialGradient(cx, cy, maxR * 0.05, cx, cy, maxR * 1.26);
      haze.addColorStop(0, `${glowRgba} ${Math.min(0.44 * brightness, 0.7)})`);
      haze.addColorStop(0.42, `${deepRgba} ${Math.min(0.22 * brightness, 0.36)})`);
      haze.addColorStop(0.78, `${deepRgba} 0.05)`);
      haze.addColorStop(1, `${deepRgba} 0)`);
      ctx.fillStyle = haze;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 1.26, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawRipples(cx, cy, maxR, t, activeState, glowRgba);

      // Drifting crimson 3D dust particles around the gyroscope
      const dustCount = Math.floor(activeCount * 0.42);
      for (let i = 0; i < dustCount; i += 1) {
        const pt = particles[i];
        const sway = smoothNoise(pt.n1, pt.n2, t * 0.75 * speedMult);
        const th = pt.theta + t * pt.speed * 0.8 * speedMult;
        const ph = pt.phi + sway * 0.08;
        const r = pt.rNorm * breathe;
        const proj = project3D(
          Math.sin(ph) * Math.cos(th) * r,
          Math.cos(ph) * r,
          Math.sin(ph) * Math.sin(th) * r,
          rotX,
          rotY
        );
        const px = cx + proj.px * maxR;
        const py = cy + proj.py * maxR;
        const dist = Math.hypot(px - cx, py - cy);
        const edgeFade = Math.max(0, 1 - Math.max(0, dist - maxR * 0.94) / (maxR * 0.36));
        ctx.globalAlpha = Math.min(0.85, pt.alpha * 0.6 * proj.depth * edgeFade * brightness);
        ctx.fillStyle = pt.tier === 2 ? hot : primary;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.5, size * 0.0029 * proj.scale), 0, Math.PI * 2);
        ctx.fill();
      }

      // Outward radial spike lines with tiny terminal ring nodes
      const spikeCount = size >= 140 ? 28 : 14;
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(0.6, size * 0.0032);
      for (let s = 0; s < spikeCount; s += 1) {
        const a = (s / spikeCount) * Math.PI * 2 + t * 0.07 * speedMult;
        const r0 = maxR * (0.28 + (s % 3) * 0.14) * breathe;
        const r1 = maxR * (0.95 + (s % 2) * 0.12) * breathe;
        ctx.globalAlpha = (s % 3 === 0 ? 0.48 : 0.18) * brightness;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();

        if (s % 4 === 0 && size >= 90) {
          const nx = cx + Math.cos(a) * (r1 + size * 0.012);
          const ny = cy + Math.sin(a) * (r1 + size * 0.012);
          ctx.globalAlpha = 0.62 * brightness;
          ctx.beginPath();
          ctx.arc(nx, ny, Math.max(1.4, size * 0.01), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Many thin tilted 3D precessing elliptical orbit rings + dashed arcs + ring nodes
      const orbitList = size >= 70 ? gyroOrbits : gyroOrbits.slice(0, 4);
      const samples = size >= 140 ? 64 : 36;
      for (let oi = 0; oi < orbitList.length; oi += 1) {
        const o = orbitList[oi];
        const oRotX = rotX + o.tiltX + t * o.precessX * speedMult;
        const oRotY = rotY + o.tiltY + t * o.precessY * speedMult;
        const spin = t * o.spin * speedMult;
        const rad = o.radius * breathe;

        // Draw segmented dashed 3D ring arcs
        const segStep = (Math.PI * 2) / o.segments;
        const arcSpan = o.dashed ? segStep * 0.56 : segStep * 0.72;
        ctx.lineCap = 'round';

        for (let seg = 0; seg < o.segments; seg += 1) {
          const aStart = spin + seg * segStep;
          const aEnd = aStart + arcSpan;
          const segSteps = Math.max(4, Math.ceil((arcSpan / (Math.PI * 2)) * samples));
          ctx.beginPath();
          let avgDepth = 0;
          for (let k = 0; k <= segSteps; k += 1) {
            const a = aStart + (k / segSteps) * (aEnd - aStart);
            const lx = Math.cos(a) * rad;
            const ly = Math.sin(a) * rad;
            const lz = 0;
            const p = project3D(lx, ly, lz, oRotX, oRotY);
            avgDepth += p.depth;
            const px = cx + p.px * maxR;
            const py = cy + p.py * maxR;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          avgDepth /= segSteps + 1;
          ctx.strokeStyle = oi % 2 === 0 ? primary : secondary;
          ctx.globalAlpha = Math.min(0.95, (seg % 2 === 0 ? 0.85 : 0.36) * avgDepth * brightness);
          ctx.lineWidth = Math.max(0.75, size * o.weight * (0.65 + avgDepth * 0.55));
          ctx.stroke();
        }

        // Small circular orbital ring nodes riding along the 3D tilted ellipse
        if (o.nodeCount > 0 && size >= 54) {
          for (let n = 0; n < o.nodeCount; n += 1) {
            const na = spin * 1.15 + (n / o.nodeCount) * Math.PI * 2;
            const np = project3D(Math.cos(na) * rad, Math.sin(na) * rad, 0, oRotX, oRotY);
            const nx = cx + np.px * maxR;
            const ny = cy + np.py * maxR;
            const nodeR = Math.max(1.5, size * 0.0115 * np.scale);
            ctx.globalAlpha = Math.min(1, 0.92 * np.depth * brightness);
            ctx.strokeStyle = hot;
            ctx.lineWidth = Math.max(0.8, size * 0.0044);
            ctx.beginPath();
            ctx.arc(nx, ny, nodeR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = primary;
            ctx.beginPath();
            ctx.arc(nx, ny, nodeR * 0.42, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Inner spinning crimson core heart
      const coreR = maxR * 0.25 * breathe;
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 1.18);
      coreGrad.addColorStop(0, '#FFFFFF');
      coreGrad.addColorStop(0.24, hot);
      coreGrad.addColorStop(0.52, primary);
      coreGrad.addColorStop(0.82, `${glowRgba} 0.34)`);
      coreGrad.addColorStop(1, `${glowRgba} 0)`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 1.18, 0, Math.PI * 2);
      ctx.fill();

      // Subtle deep crimson inner ring
      ctx.strokeStyle = deep;
      ctx.globalAlpha = 0.55 * brightness;
      ctx.lineWidth = Math.max(0.8, size * 0.006);
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 0.92, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    };

    const drawFrame = (t: number) => {
      const drawStart = performance.now();
      const { mode: activeMode, state: activeState, stressCalm: calm } = stateRef.current;
      const cx = size / 2;
      const cy = size / 2;
      // Generous transparent margin (~36% radius) prevents ANY hard clipping at canvas edge
      const maxR = size * 0.36;

      // Smoothly ease 3D parallax tilt
      tiltCurrentRef.current.x += (tiltTargetRef.current.x - tiltCurrentRef.current.x) * 0.08;
      tiltCurrentRef.current.y += (tiltTargetRef.current.y - tiltCurrentRef.current.y) * 0.08;

      const rotX = Math.sin(t * 0.28) * 0.28 + tiltCurrentRef.current.x;
      const rotY = t * 0.18 + Math.cos(t * 0.21) * 0.22 + tiltCurrentRef.current.y;

      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, size, size);

      const speedMult =
        activeState === 'thinking'
          ? 2.45
          : activeState === 'speaking'
            ? 1.68
            : activeState === 'listening'
              ? 1.38
              : 1.0;

      const breathe =
        activeState === 'speaking'
          ? 1 + 0.11 * Math.sin(t * 10.5) + 0.06 * Math.sin(t * 17.8)
          : activeState === 'thinking'
            ? 1.05 + 0.055 * Math.sin(t * 5.6)
            : 1 + 0.032 * Math.sin(t * 1.65);

      const brightness =
        activeState === 'thinking' ? 1.28 : activeState === 'speaking' ? 1.16 : 1.0;

      const activeCount = Math.max(48, Math.floor(particles.length * qualityScale));

      if (activeMode === 'jarvis') {
        drawJarvis(t, cx, cy, maxR, activeState, speedMult, breathe, brightness, rotX, rotY, calm, activeCount);
      } else if (activeMode === 'ultron') {
        drawUltron(t, cx, cy, maxR, activeState, speedMult, breathe, brightness, rotX, rotY, calm, activeCount);
      } else {
        drawMix(t, cx, cy, maxR, activeState, speedMult, breathe, brightness, rotX, rotY, calm, activeCount);
      }

      // Auto-reduce particle count on slow phones if frame time consistently exceeds 22ms
      const elapsed = performance.now() - drawStart;
      if (elapsed > 22 && qualityScale > 0.35) {
        slowFrameStreak += 1;
        if (slowFrameStreak >= 4) {
          qualityScale = Math.max(0.35, qualityScale - 0.15);
          slowFrameStreak = 0;
        }
      } else {
        slowFrameStreak = Math.max(0, slowFrameStreak - 1);
      }
    };

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      if (reducedMotion) {
        drawFrame(0.8);
        rafId = 0;
        return;
      }
      if (now - lastFrameMs >= FRAME_INTERVAL) {
        const dt = lastFrameMs === 0 ? 0.033 : Math.min((now - lastFrameMs) / 1000, 0.1);
        lastFrameMs = now;
        simTime += dt;
        drawFrame(simTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastFrameMs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    drawFrame(0.8);
    if (!reducedMotion && !document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    }

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibility);
      reducedMotionQuery.removeEventListener?.('change', handleMotionChange);
      if (size >= 160) {
        window.removeEventListener('pointermove', handleGlobalMove);
      }
    };
  }, [size]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onLongPress) return;
    longPressFiredRef.current = false;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    setPressing(true);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      setPressing(false);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.(16);
      }
      onLongPress();
    }, 460);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerStartRef.current || longPressTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    if (dx > 12 || dy > 12) {
      clearLongPress();
    }
  };

  const handlePointerUpOrCancel = () => {
    clearLongPress();
    pointerStartRef.current = null;
  };

  const handleClick = () => {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    onClick?.();
  };

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      role="img"
      aria-label={label}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onPointerLeave={handlePointerUpOrCancel}
      onContextMenu={(e) => {
        if (onLongPress) {
          e.preventDefault();
          onLongPress();
        }
      }}
      onClick={handleClick}
      style={{ width: size, height: size, background: 'transparent' }}
      className={`shrink-0 block select-none transition-transform duration-200 ease-out ${
        pressing ? 'scale-[0.95]' : ''
      } ${onLongPress || onClick ? 'cursor-pointer touch-manipulation' : ''} ${className}`}
    />
  );
};
