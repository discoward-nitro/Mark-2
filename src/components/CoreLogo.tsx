import React, { useEffect, useRef } from 'react';
import type { AssistantMode } from '../../shared/persona';

export type CoreActivityState = 'idle' | 'thinking' | 'listening' | 'speaking';

interface CoreLogoProps {
  mode?: AssistantMode;
  state?: CoreActivityState;
  size?: number;
  className?: string;
  showBrackets?: boolean;
  stressCalm?: boolean;
  label?: string;
}

interface ShardParticle {
  /** Base polar angle */
  angle: number;
  /** Radial band 0.34 .. 0.98 */
  rNorm: number;
  /** Layer index 0..2 for multi-speed rotation */
  layer: number;
  /** Length of fragment */
  len: number;
  /** Kind: 0 = tangential arc shard, 1 = radial micro-spoke, 2 = bright spark dot */
  kind: 0 | 1 | 2;
  /** Base alpha */
  alpha: number;
  /** Color tier: 0 = primary, 1 = bright cyan/light, 2 = white-hot */
  tier: 0 | 1 | 2;
  /** Wobble phase */
  phase: number;
}

/** Deterministic fast PRNG so every Core render looks rich and balanced without flicker */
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

/**
 * SENTINEL Wave 0 High-Fidelity Neural Core Canvas Logo.
 * Inspired by the attached neural core reference, recolored strictly in sky-blue/cyan:
 * - Sky-blue/cyan (#4FC3F7, #81D4FA, #E1F5FE white-hot center) on near-black navy; crimson in ULTRON.
 * - ZERO yellow or orange anywhere.
 * - Additive glow ('lighter') with a dense rough sphere/halo of up to 1,400+ thin glowing
 *   line fragments, radial micro-spokes, circuit shards, and sparks.
 * - Several concentric rotating arc rings at different speeds & thicknesses.
 * - Bright swirling knot of overlapping plasma loops at the center.
 * - Thin broken HUD frame lines & top/side telemetry rails.
 * - Always moving: idle = slow drift, thinking = faster/brighter, listening = ripples, speaking = pulses.
 * - Capped strictly at 30fps, pauses when document.hidden, respects prefers-reduced-motion.
 */
export const CoreLogo: React.FC<CoreLogoProps> = ({
  mode = 'mix',
  state = 'idle',
  size = 48,
  className = '',
  showBrackets = true,
  stressCalm = false,
  label = 'SENTINEL Core',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ mode, state, stressCalm });
  stateRef.current = { mode, state, stressCalm };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Adaptive particle density: dense rough neural sphere on welcome hero (1200-1500 shards),
    // clean lightweight shard cloud on 44px header and 32px chat avatar.
    const shardCount =
      size >= 200 ? 1380 : size >= 110 ? 640 : size >= 44 ? 140 : 68;

    const rand = mulberry32(42071 + size);
    const shards: ShardParticle[] = [];

    for (let i = 0; i < shardCount; i += 1) {
      const bandRoll = rand();
      let rNorm: number;
      if (bandRoll < 0.56) {
        // Dense jagged outer rough sphere shell (like the reference image)
        const angleCluster = Math.sin(rand() * Math.PI * 6) * 0.04;
        rNorm = 0.72 + rand() * 0.24 + angleCluster;
      } else if (bandRoll < 0.84) {
        // Mid neural lattice & circuit arcs
        rNorm = 0.44 + rand() * 0.30;
      } else {
        // Inner swirling aura near the central knot
        rNorm = 0.20 + rand() * 0.26;
      }

      const kindRoll = rand();
      const kind: 0 | 1 | 2 = kindRoll < 0.52 ? 0 : kindRoll < 0.76 ? 1 : 2;
      const tierRoll = rand();
      const tier: 0 | 1 | 2 = tierRoll < 0.42 ? 0 : tierRoll < 0.82 ? 1 : 2;

      shards.push({
        angle: rand() * Math.PI * 2,
        rNorm: Math.max(0.18, Math.min(0.99, rNorm)),
        layer: i % 3,
        len: kind === 0 ? 0.03 + rand() * 0.11 : 0.015 + rand() * 0.055,
        kind,
        alpha: 0.16 + rand() * 0.62,
        tier,
        phase: rand() * Math.PI * 2,
      });
    }

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = reducedMotionQuery.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    reducedMotionQuery.addEventListener?.('change', handleMotionChange);

    let rafId = 0;
    let lastFrameMs = 0;
    let simTime = 0;
    const FRAME_INTERVAL = 1000 / 30; // Strict 30fps cap

    const getPalette = () => {
      const { mode: m, stressCalm: calm } = stateRef.current;
      if (calm) {
        return {
          deep: '#0EA5E9',
          primary: '#5EEAD4',
          secondary: '#99F6E4',
          hot: '#F0FDFA',
          glowRgba: 'rgba(94, 234, 212,',
          deepRgba: 'rgba(14, 165, 233,',
        };
      }
      if (m === 'ultron') {
        return {
          deep: '#B91C1C',
          primary: '#EF4444',
          secondary: '#F87171',
          hot: '#FEE2E2',
          glowRgba: 'rgba(239, 68, 68,',
          deepRgba: 'rgba(185, 28, 28,',
        };
      }
      return {
        deep: '#0284C7',
        primary: '#4FC3F7',
        secondary: '#81D4FA',
        hot: '#E1F5FE',
        glowRgba: 'rgba(79, 195, 247,',
        deepRgba: 'rgba(2, 132, 199,',
      };
    };

    const drawFrame = (t: number) => {
      const { state: activeState } = stateRef.current;
      const pal = getPalette();
      const cx = size / 2;
      const cy = size / 2;
      const maxR = size * (showBrackets && size >= 64 ? 0.43 : 0.47);

      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, size, size);

      const speedMult =
        activeState === 'thinking'
          ? 2.5
          : activeState === 'speaking'
            ? 1.65
            : activeState === 'listening'
              ? 1.35
              : 1.0;

      const voicePulse =
        activeState === 'speaking'
          ? 1 + 0.12 * Math.sin(t * 10.5) + 0.07 * Math.sin(t * 18.4)
          : activeState === 'thinking'
            ? 1.06 + 0.06 * Math.sin(t * 5.8)
            : 1 + 0.028 * Math.sin(t * 1.9);

      const brightness =
        activeState === 'thinking' ? 1.24 : activeState === 'speaking' ? 1.16 : 1.0;

      // 1. Subtle deep outer radial aura
      const bgGlow = ctx.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR * 1.12);
      bgGlow.addColorStop(0, `${pal.glowRgba} ${Math.min(0.42 * brightness, 0.65)})`);
      bgGlow.addColorStop(0.45, `${pal.deepRgba} ${Math.min(0.18 * brightness, 0.34)})`);
      bgGlow.addColorStop(0.82, `${pal.deepRgba} 0.06)`);
      bgGlow.addColorStop(1, `${pal.deepRgba} 0)`);
      ctx.fillStyle = bgGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * 1.12, 0, Math.PI * 2);
      ctx.fill();

      // Switch to ADDITIVE GLOW for the neural core, rings, shards & plasma knot
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // 2. Faint outer sweeping arc shadow/glow bands (matching top-left & bottom-right sweeps in ref)
      if (size >= 72) {
        ctx.save();
        ctx.lineWidth = Math.max(2, size * 0.032);
        ctx.strokeStyle = `${pal.deepRgba} 0.14)`;
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * 1.02, -Math.PI * 0.92 + t * 0.05, -Math.PI * 0.36 + t * 0.05);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * 1.02, Math.PI * 0.08 - t * 0.04, Math.PI * 0.56 - t * 0.04);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Listening / Speaking expanding sonic ripples
      if (activeState === 'listening' || activeState === 'speaking') {
        const rippleCount = activeState === 'listening' ? 3 : 2;
        for (let i = 0; i < rippleCount; i += 1) {
          const phase = ((t * (activeState === 'listening' ? 0.72 : 1.1)) + i / rippleCount) % 1;
          const rr = maxR * (0.26 + phase * 0.76);
          const alpha = (1 - phase) * (activeState === 'listening' ? 0.55 : 0.42);
          ctx.strokeStyle = `${pal.glowRgba} ${alpha.toFixed(3)})`;
          ctx.lineWidth = Math.max(1, size * 0.009);
          ctx.beginPath();
          ctx.arc(cx, cy, rr, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 4. Dense Rough Neural Sphere / Halo of Thin Glowing Line Fragments, Spokes & Sparks
      const layerRotations = [
        t * 0.11 * speedMult,
        -t * 0.17 * speedMult,
        t * 0.25 * speedMult,
      ];
      const tierColors = [pal.primary, pal.secondary, pal.hot];
      const strokeBaseW = Math.max(0.55, size * 0.0038);

      for (let i = 0; i < shards.length; i += 1) {
        const p = shards[i];
        const a = p.angle + layerRotations[p.layer];
        const shimmer = 0.78 + 0.22 * Math.sin(t * 2.4 + p.phase);
        const radius =
          maxR *
          p.rNorm *
          (p.rNorm < 0.45 ? voicePulse : 0.98 + 0.02 * voicePulse) *
          (1 + 0.015 * Math.sin(t * 1.3 + p.phase));

        const alpha = Math.min(0.95, p.alpha * shimmer * brightness);
        ctx.globalAlpha = alpha;

        if (p.kind === 0) {
          // Thin glowing tangential arc fragment
          ctx.strokeStyle = tierColors[p.tier];
          ctx.lineWidth = strokeBaseW * (p.tier === 2 ? 1.35 : 0.95);
          ctx.beginPath();
          ctx.arc(cx, cy, radius, a, a + p.len);
          ctx.stroke();
        } else if (p.kind === 1) {
          // Radial micro-spoke fragment
          const r2 = radius + maxR * p.len;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          ctx.strokeStyle = tierColors[p.tier];
          ctx.lineWidth = strokeBaseW * 0.9;
          ctx.beginPath();
          ctx.moveTo(cx + cos * radius, cy + sin * radius);
          ctx.lineTo(cx + cos * r2, cy + sin * r2);
          ctx.stroke();
        } else {
          // Bright spark dot
          const x = cx + Math.cos(a) * radius;
          const y = cy + Math.sin(a) * radius;
          const dotR = Math.max(0.65, size * (p.tier === 2 ? 0.0062 : 0.0042));
          ctx.fillStyle = tierColors[p.tier];
          ctx.beginPath();
          ctx.arc(x, y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 5. Concentric Rotating Arc Rings at Different Speeds (sweeping ribbons + technical segments)
      const rings = [
        { rad: maxR * 0.94, rot: t * 0.14 * speedMult, segs: 3, span: 0.46, w: 0.008, color: pal.primary, alpha: 0.55 },
        { rad: maxR * 0.78, rot: -t * 0.24 * speedMult, segs: 4, span: 0.38, w: 0.012, color: pal.secondary, alpha: 0.62 },
        { rad: maxR * 0.60, rot: t * 0.36 * speedMult, segs: 2, span: 0.54, w: 0.022, color: pal.primary, alpha: 0.48 },
        { rad: maxR * 0.46, rot: -t * 0.52 * speedMult, segs: 3, span: 0.48, w: 0.014, color: pal.hot, alpha: 0.72 },
        { rad: maxR * 0.34, rot: t * 0.78 * speedMult, segs: 2, span: 0.62, w: 0.011, color: pal.hot, alpha: 0.85 },
      ];

      ctx.lineCap = 'round';
      for (const ring of rings) {
        ctx.strokeStyle = ring.color;
        ctx.globalAlpha = Math.min(1, ring.alpha * brightness);
        ctx.lineWidth = Math.max(0.9, size * ring.w);
        const step = (Math.PI * 2) / ring.segs;
        for (let s = 0; s < ring.segs; s += 1) {
          const start = ring.rot + s * step;
          ctx.beginPath();
          ctx.arc(cx, cy, ring.rad, start, start + step * ring.span);
          ctx.stroke();
        }
      }

      // 6. Bright Swirling Knot of Light at the Center (dense tangled plasma orbits + white-hot core)
      ctx.save();
      ctx.translate(cx, cy);
      const knotR = maxR * 0.25 * voicePulse;
      const loopCount = size >= 96 ? 7 : 4;

      for (let k = 0; k < loopCount; k += 1) {
        ctx.save();
        const dir = k % 2 === 0 ? 1 : -1;
        const rot = (k * Math.PI) / loopCount + t * (0.48 + k * 0.13) * speedMult * dir;
        ctx.rotate(rot);
        ctx.strokeStyle = k < 3 ? pal.hot : pal.secondary;
        ctx.globalAlpha = k < 3 ? 0.85 : 0.55;
        ctx.lineWidth = Math.max(0.9, size * (k < 2 ? 0.014 : 0.008));
        ctx.beginPath();
        ctx.ellipse(
          Math.sin(t * 1.7 + k) * knotR * 0.14,
          Math.cos(t * 1.4 + k) * knotR * 0.1,
          knotR * (0.78 + (k % 3) * 0.18),
          knotR * (0.34 + (k % 2) * 0.18),
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
        ctx.restore();
      }

      // Swirling plasma flare arc shooting off-center like the reference knot
      ctx.save();
      ctx.rotate(t * 0.35 * speedMult);
      ctx.strokeStyle = pal.hot;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = Math.max(1, size * 0.012);
      ctx.beginPath();
      ctx.arc(-knotR * 0.25, knotR * 0.1, knotR * 1.18, -Math.PI * 0.78, -Math.PI * 0.08);
      ctx.stroke();
      ctx.restore();

      // White-hot blooming nucleus
      const coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, knotR * 1.05);
      coreGrad.addColorStop(0, '#FFFFFF');
      coreGrad.addColorStop(0.28, pal.hot);
      coreGrad.addColorStop(0.58, pal.secondary);
      coreGrad.addColorStop(0.85, `${pal.glowRgba} 0.32)`);
      coreGrad.addColorStop(1, `${pal.glowRgba} 0)`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, 0, knotR * 1.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore(); // End additive glow

      // 7. Thin Broken HUD Frame Lines (matching the attached image's top rail & thin broken edges)
      if (showBrackets && size >= 40) {
        const pad = Math.max(2, size * 0.032);
        const arm = Math.max(6, size * 0.13);
        ctx.save();
        ctx.strokeStyle = pal.primary;
        ctx.fillStyle = pal.secondary;
        ctx.lineWidth = Math.max(1, size * 0.0065);
        ctx.globalAlpha = activeState === 'thinking' ? 0.85 : 0.56;

        // Top broken HUD header bar (on medium/large canvases)
        if (size >= 96) {
          const barW = size * 0.64;
          const barH = Math.max(3, size * 0.022);
          ctx.strokeRect(pad, pad, barW, barH);
          ctx.globalAlpha = 0.26;
          ctx.fillRect(pad + 1, pad + 1, barW * 0.82, barH - 2);
          ctx.globalAlpha = 0.75;
          ctx.fillRect(pad, pad + barH + 2, barW * 0.24, Math.max(1.5, size * 0.008));
          // Left broken thin telemetry line
          ctx.globalAlpha = 0.42;
          ctx.beginPath();
          ctx.moveTo(pad * 1.5, size * 0.18);
          ctx.lineTo(pad * 1.5, size * 0.62);
          ctx.moveTo(pad, size * 0.28);
          ctx.lineTo(size * 0.24, size * 0.28);
          // Right broken thin frame line
          ctx.moveTo(size - pad * 1.5, size * 0.16);
          ctx.lineTo(size - pad * 1.5, size * 0.52);
          ctx.stroke();
        }

        // Crisp corner frame brackets
        ctx.globalAlpha = activeState === 'thinking' ? 0.88 : 0.62;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(pad, pad + arm);
        ctx.lineTo(pad, pad);
        ctx.lineTo(pad + arm, pad);
        // Top-right
        ctx.moveTo(size - pad - arm, pad);
        ctx.lineTo(size - pad, pad);
        ctx.lineTo(size - pad, pad + arm);
        // Bottom-left
        ctx.moveTo(pad, size - pad - arm);
        ctx.lineTo(pad, size - pad);
        ctx.lineTo(pad + arm, size - pad);
        // Bottom-right
        ctx.moveTo(size - pad - arm, size - pad);
        ctx.lineTo(size - pad, size - pad);
        ctx.lineTo(size - pad, size - pad - arm);
        ctx.stroke();
        ctx.restore();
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
    };
  }, [size, showBrackets]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      role="img"
      aria-label={label}
      style={{ width: size, height: size }}
      className={`shrink-0 block ${className}`}
    />
  );
};
