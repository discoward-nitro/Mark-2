import React, { useEffect, useRef } from 'react';
import type { AssistantMode } from '../../shared/persona';

interface HoloBackgroundProps {
  mode: AssistantMode;
  stressCalm?: boolean;
}

interface StarParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
}

const MODE_RGB: Record<AssistantMode, [number, number, number]> = {
  jarvis: [0, 184, 255],
  mix: [255, 179, 0],
  ultron: [255, 23, 68],
};

const CALM_RGB: [number, number, number] = [45, 212, 191];

/**
 * Full-Screen Living Particle & Nebula Parallax Background.
 * Smoothly morphs color across JARVIS (blue), MIX (amber/gold), and ULTRON (crimson),
 * responds with gentle pointer parallax, caps strictly at 30fps, and pauses when hidden.
 */
export const HoloBackground: React.FC<HoloBackgroundProps> = ({ mode, stressCalm = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetRgbRef = useRef<[number, number, number]>(MODE_RGB[mode]);
  targetRgbRef.current = stressCalm ? CALM_RGB : MODE_RGB[mode];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const currentRgb: [number, number, number] = [...targetRgbRef.current];
    const pointer = { tx: 0, ty: 0, cx: 0, cy: 0 };

    let w = window.innerWidth;
    let h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const hwCores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const count = hwCores <= 4 ? 46 : 78;
    const stars: StarParticle[] = Array.from({ length: count }, (_, i) => ({
      x: ((i * 137.5) % 100) / 100,
      y: ((i * 73.1 + 19) % 100) / 100,
      z: 0.25 + ((i * 31) % 75) / 100,
      vx: (((i % 7) - 3) * 0.00018),
      vy: (-0.00014 - (i % 5) * 0.00005),
      r: 0.7 + (i % 4) * 0.45,
      phase: i * 0.9,
    }));

    const onPointerMove = (e: PointerEvent) => {
      pointer.tx = (e.clientX / Math.max(1, w) - 0.5) * 26;
      pointer.ty = (e.clientY / Math.max(1, h) - 0.5) * 20;
    };

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let lastFrameMs = 0;
    let simTime = 0;
    const FRAME_INTERVAL = 1000 / 30;

    const draw = (t: number) => {
      // Smooth animated color morph toward active mode RGB
      const target = targetRgbRef.current;
      currentRgb[0] += (target[0] - currentRgb[0]) * 0.08;
      currentRgb[1] += (target[1] - currentRgb[1]) * 0.08;
      currentRgb[2] += (target[2] - currentRgb[2]) * 0.08;

      pointer.cx += (pointer.tx - pointer.cx) * 0.06;
      pointer.cy += (pointer.ty - pointer.cy) * 0.06;

      const r = Math.round(currentRgb[0]);
      const g = Math.round(currentRgb[1]);
      const b = Math.round(currentRgb[2]);

      ctx.clearRect(0, 0, w, h);

      // Two drifting cosmic nebula blooms with parallax
      const n1x = w * 0.5 + Math.sin(t * 0.14) * w * 0.14 - pointer.cx * 0.7;
      const n1y = h * 0.34 + Math.cos(t * 0.11) * h * 0.08 - pointer.cy * 0.7;
      const g1 = ctx.createRadialGradient(n1x, n1y, 0, n1x, n1y, Math.max(w, h) * 0.56);
      g1.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.13)`);
      g1.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, 0.04)`);
      g1.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, w, h);

      const n2x = w * 0.22 + Math.cos(t * 0.09) * w * 0.12 + pointer.cx * 0.4;
      const n2y = h * 0.78 + Math.sin(t * 0.12) * h * 0.08 + pointer.cy * 0.4;
      const g2 = ctx.createRadialGradient(n2x, n2y, 0, n2x, n2y, Math.max(w, h) * 0.45);
      g2.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.08)`);
      g2.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);

      // Floating parallax stardust particles
      for (let i = 0; i < stars.length; i += 1) {
        const s = stars[i];
        if (!reducedMotion) {
          s.x = (s.x + s.vx + 1) % 1;
          s.y = (s.y + s.vy + 1) % 1;
        }
        const px = s.x * w + pointer.cx * s.z;
        const py = s.y * h + pointer.cy * s.z;
        const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.4 + s.phase));
        ctx.fillStyle = `rgba(${Math.min(255, r + 90)}, ${Math.min(255, g + 90)}, ${Math.min(255, b + 90)}, ${(0.16 + 0.36 * s.z) * twinkle})`;
        ctx.beginPath();
        ctx.arc(px, py, s.r * (0.65 + s.z * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      if (now - lastFrameMs >= FRAME_INTERVAL) {
        const dt = lastFrameMs === 0 ? 0.033 : Math.min((now - lastFrameMs) / 1000, 0.1);
        lastFrameMs = now;
        simTime += dt;
        draw(simTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId && !reducedMotion) {
        lastFrameMs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    draw(0);
    if (!reducedMotion && !document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    }

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-0"
    />
  );
};
