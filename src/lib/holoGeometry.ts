/**
 * Procedural 3D Particle Shape Generators for SENTINEL Holo Playground.
 * Zero external assets / 404s — pure parametric geometry writing directly into Float32Arrays.
 */
import type { HoloShapeType } from '../../shared/holoScene';

export function fillHoloShapePositions(
  shape: HoloShapeType,
  positions: Float32Array,
  mixWeights: Float32Array, // 0..1 gradient selector (primary -> secondary -> accent)
  count: number
): void {
  const twoPi = Math.PI * 2;
  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const u = (i + 0.5) / count;
    // Deterministic pseudo-random per particle for stable morphs
    const r1 = fract(Math.sin(i * 12.9898 + 78.233) * 43758.5453);
    const r2 = fract(Math.sin(i * 93.9898 + 67.345) * 24634.6345);
    const r3 = fract(Math.sin(i * 45.164 + 19.731) * 61231.1234);

    let x = 0;
    let y = 0;
    let z = 0;
    let mix = r1;

    switch (shape) {
      case 'galaxy': {
        if (u < 0.18) {
          // Bright core bulge
          const rad = Math.pow(r1, 1.8) * 1.35;
          const theta = r2 * twoPi;
          const phi = Math.acos(2 * r3 - 1);
          x = rad * Math.sin(phi) * Math.cos(theta);
          y = rad * Math.cos(phi) * 0.48;
          z = rad * Math.sin(phi) * Math.sin(theta);
          mix = 0.85 + r1 * 0.15; // amber/accent core
        } else {
          // 4-arm logarithmic spiral
          const arm = i % 4;
          const rad = 0.8 + Math.pow(r1, 0.78) * 5.6;
          const spin = rad * 1.15;
          const branch = (arm / 4) * twoPi;
          const spread = (r2 - 0.5) * (0.28 + rad * 0.08);
          const angle = branch + spin + spread;
          x = Math.cos(angle) * rad;
          z = Math.sin(angle) * rad;
          y = (r3 - 0.5) * (0.65 * Math.exp(-rad * 0.25) + 0.12);
          mix = Math.min(0.82, rad / 6.2);
        }
        break;
      }

      case 'planet': {
        if (u < 0.62) {
          // Sphere planet body with subtle latitude band modulation
          const phi = Math.acos(1 - 2 * ((i + 0.5) / (count * 0.62)));
          const theta = Math.sqrt(count * 0.62 * Math.PI) * phi;
          const rad = 2.45 + (r1 - 0.5) * 0.06;
          x = rad * Math.sin(phi) * Math.cos(theta);
          y = rad * Math.cos(phi);
          z = rad * Math.sin(phi) * Math.sin(theta);
          mix = Math.abs(Math.sin(y * 1.4)) * 0.65;
        } else if (u < 0.94) {
          // Tilted concentric Saturn rings
          const ringR = 3.25 + r1 * 2.55;
          const ang = r2 * twoPi;
          const rx = Math.cos(ang) * ringR;
          const rz = Math.sin(ang) * ringR;
          const ry = (r3 - 0.5) * 0.09;
          const tilt = 0.44;
          x = rx;
          y = ry * Math.cos(tilt) - rz * Math.sin(tilt);
          z = ry * Math.sin(tilt) + rz * Math.cos(tilt);
          mix = 0.72 + Math.abs(Math.sin(ringR * 4)) * 0.28;
        } else {
          // Orbiting moon cluster
          const ang = r1 * twoPi;
          const mRad = 0.45 * Math.cbrt(r2);
          const phi = Math.acos(2 * r3 - 1);
          x = 5.4 + mRad * Math.sin(phi) * Math.cos(ang);
          y = 1.8 + mRad * Math.cos(phi);
          z = -1.6 + mRad * Math.sin(phi) * Math.sin(ang);
          mix = 0.95;
        }
        break;
      }

      case 'dragon': {
        if (u < 0.66) {
          // Coiled serpentine body with glowing spine taper
          const t = u / 0.66;
          const angle = t * Math.PI * 4.4;
          const coilR = 1.8 + Math.sin(t * Math.PI) * 2.1;
          const cx = Math.cos(angle) * coilR;
          const cy = (t - 0.5) * 5.2 + Math.sin(angle * 2) * 0.55;
          const cz = Math.sin(angle) * coilR * 0.75;
          const bodyThickness = (1 - t * 0.58) * (t < 0.1 ? 0.55 + t * 5 : 0.62);
          const tubeAng = r1 * twoPi;
          const tubeRad = Math.sqrt(r2) * bodyThickness;
          x = cx + Math.cos(tubeAng) * tubeRad;
          y = cy + Math.sin(tubeAng) * tubeRad;
          z = cz + (r3 - 0.5) * bodyThickness * 1.1;
          // Dorsal ridge accent along top of dragon
          if (Math.sin(tubeAng) > 0.75) {
            y += 0.32 * (1 - t * 0.4);
            mix = 0.92;
          } else {
            mix = t * 0.75;
          }
        } else if (u < 0.88) {
          // Swept holographic wings attached to upper torso
          const side = r1 > 0.5 ? 1 : -1;
          const span = r2;
          const chord = r3;
          const wingX = side * (0.9 + span * 4.4);
          const wingY = 1.1 + Math.sin(span * Math.PI * 0.85) * 2.1 - chord * (1.2 + span * 0.8);
          const wingZ = -0.8 + Math.cos(span * 1.7) * 0.8 - span * 0.55;
          x = wingX;
          y = wingY;
          z = wingZ;
          mix = span > 0.75 ? 0.9 : 0.35 + span * 0.4;
        } else {
          // Horned head crest & whiskers near top coil
          const hT = (u - 0.88) / 0.12;
          if (hT < 0.45) {
            // Snout / skull
            const s = hT / 0.45;
            x = (r1 - 0.5) * 0.9 * (1 - s * 0.35) + 1.1;
            y = 2.6 + (r2 - 0.5) * 0.7;
            z = 1.4 + s * 1.7 + (r3 - 0.5) * 0.4;
            mix = 0.88;
          } else if (hT < 0.75) {
            // Twin swept horns
            const side = r1 > 0.5 ? 1 : -1;
            const len = r2 * 1.9;
            x = 1.1 + side * (0.35 + len * 0.45);
            y = 2.95 + len * 0.85;
            z = 1.2 - len * 0.55;
            mix = 1.0;
          } else {
            // Glowing whiskers / fire breath spark trail
            const side = r1 > 0.5 ? 1 : -1;
            const len = r2 * 2.2;
            x = 1.1 + side * (0.25 + len * 0.7);
            y = 2.45 - Math.sin(len * 2) * 0.45;
            z = 2.8 + len * 0.4;
            mix = 0.96;
          }
        }
        break;
      }

      case 'face': {
        // Sculptural human face contour (facing +Z)
        const s = (r1 - 0.5) * 2; // -1..1 horizontal
        const t = (r2 - 0.5) * 2; // -1..1 vertical
        const rx = s * Math.sqrt(Math.max(0.05, 1 - t * t * 0.65)) * 2.35;
        const ry = t * 3.15;
        // Base oval skull depth
        let rz = Math.sqrt(Math.max(0, 1 - (rx * rx) / 7.2 - (ry * ry) / 13.0)) * 2.35;
        // Brow ridge
        rz += Math.exp(-Math.pow((ry - 0.85) * 2.2, 2)) * Math.exp(-Math.pow(rx * 0.6, 2)) * 0.25;
        // Eye sockets recess
        const leftEye = Math.exp(-Math.pow((rx + 0.85) * 2.4, 2) - Math.pow((ry - 0.35) * 3.1, 2));
        const rightEye = Math.exp(-Math.pow((rx - 0.85) * 2.4, 2) - Math.pow((ry - 0.35) * 3.1, 2));
        rz -= (leftEye + rightEye) * 0.55;
        // Nose bridge & tip
        const nose = Math.exp(-Math.pow(rx * 3.8, 2)) * Math.exp(-Math.pow((ry + 0.15) * 1.4, 2));
        rz += nose * 0.82;
        // Cheekbones
        const leftCheek = Math.exp(-Math.pow((rx + 1.25) * 1.9, 2) - Math.pow((ry + 0.55) * 2.2, 2));
        const rightCheek = Math.exp(-Math.pow((rx - 1.25) * 1.9, 2) - Math.pow((ry + 0.55) * 2.2, 2));
        rz += (leftCheek + rightCheek) * 0.3;
        // Lips
        const lips = Math.exp(-Math.pow(rx * 1.6, 2) - Math.pow((ry + 1.35) * 4.2, 2));
        rz += lips * 0.38;
        // Chin taper
        const chin = Math.exp(-Math.pow(rx * 1.5, 2) - Math.pow((ry + 2.45) * 2.4, 2));
        rz += chin * 0.28;

        x = rx;
        y = ry;
        z = rz - 0.4 + (r3 - 0.5) * 0.08;
        mix = leftEye + rightEye > 0.35 ? 0.96 : lips > 0.35 ? 0.82 : Math.min(0.75, Math.abs(rx) / 2.6);
        break;
      }

      case 'eye': {
        if (u < 0.22) {
          // Glowing central pupil void rim
          const ang = r1 * twoPi;
          const rad = 0.72 + r2 * 0.28;
          x = Math.cos(ang) * rad;
          y = Math.sin(ang) * rad;
          z = 0.55 + (r3 - 0.5) * 0.16;
          mix = 0.98;
        } else if (u < 0.62) {
          // Radial holographic iris filaments
          const ang = r1 * twoPi;
          const rad = 0.95 + Math.pow(r2, 0.7) * 1.45;
          x = Math.cos(ang) * rad;
          y = Math.sin(ang) * rad;
          z = 0.25 + Math.sin(ang * 24) * 0.12 + (r3 - 0.5) * 0.14;
          mix = 0.15 + (rad - 0.95) * 0.52;
        } else if (u < 0.86) {
          // Almond eyelid outer frame (top & bottom curves)
          const side = r1 > 0.5 ? 1 : -1;
          const t = (r2 - 0.5) * 2; // -1..1
          x = t * 4.55;
          y = side * Math.pow(Math.max(0, 1 - t * t), 0.75) * 2.15 + (r3 - 0.5) * 0.18;
          z = Math.cos(t * 1.2) * 0.35;
          mix = 0.05 + Math.abs(t) * 0.3;
        } else {
          // Floating cyber calibration HUD rings around eye
          const ring = i % 2 === 0 ? 3.25 : 4.9;
          const ang = r1 * twoPi;
          x = Math.cos(ang) * ring;
          y = Math.sin(ang) * ring * 0.78;
          z = (i % 2 === 0 ? -0.9 : 0.95) + (r3 - 0.5) * 0.08;
          mix = 0.88;
        }
        break;
      }

      case 'dna': {
        const t = u * 2 - 1;
        const height = t * 4.6;
        const twist = t * Math.PI * 3.8;
        const radius = 1.65;
        if (i % 5 === 0) {
          // Connecting base-pair rung
          const lerp = r1 * 2 - 1;
          x = Math.cos(twist) * radius * lerp;
          z = Math.sin(twist) * radius * lerp;
          y = height + (r2 - 0.5) * 0.08;
          mix = 0.88;
        } else {
          const strand = i % 2 === 0 ? 0 : Math.PI;
          x = Math.cos(twist + strand) * radius + (r1 - 0.5) * 0.18;
          z = Math.sin(twist + strand) * radius + (r2 - 0.5) * 0.18;
          y = height + (r3 - 0.5) * 0.18;
          mix = strand === 0 ? 0.1 : 0.55;
        }
        break;
      }

      case 'torus': {
        // Trefoil energy knot
        const t = u * twoPi;
        const p = 2;
        const q = 3;
        const r = Math.cos(q * t) + 2.25;
        const cx = r * Math.cos(p * t) * 1.1;
        const cy = r * Math.sin(p * t) * 1.1;
        const cz = -Math.sin(q * t) * 1.6;
        const rad = 0.42 * Math.sqrt(r1);
        const ang = r2 * twoPi;
        x = cx + Math.cos(ang) * rad;
        y = cy + Math.sin(ang) * rad;
        z = cz + (r3 - 0.5) * 0.42;
        mix = (Math.sin(t * 3) * 0.5 + 0.5) * 0.9;
        break;
      }

      case 'vortex': {
        const rad = 0.45 + Math.pow(r1, 1.3) * 5.2;
        const ang = r2 * twoPi + (6.0 / (rad + 0.45)) * 1.4;
        x = Math.cos(ang) * rad;
        z = Math.sin(ang) * rad;
        y = -2.8 + Math.log(rad + 0.55) * 2.15 + (r3 - 0.5) * 0.28;
        mix = rad < 1.5 ? 0.96 : Math.min(0.75, rad / 5.5);
        break;
      }

      case 'heart': {
        const t = r1 * twoPi;
        const scale = Math.cbrt(r2) * 0.22;
        const hx = 16 * Math.pow(Math.sin(t), 3);
        const hy =
          13 * Math.cos(t) -
          5 * Math.cos(2 * t) -
          2 * Math.cos(3 * t) -
          Math.cos(4 * t);
        x = hx * scale;
        y = (hy + 2) * scale;
        z = (r3 - 0.5) * (2.6 * scale * 5.0 * Math.abs(Math.sin(t * 0.5)));
        mix = 0.2 + r2 * 0.78;
        break;
      }

      case 'sphere':
      default: {
        // Fibonacci neural sphere with harmonic shells
        const phi = Math.acos(1 - 2 * u);
        const theta = Math.sqrt(count * Math.PI) * phi;
        const shell = i % 7 === 0 ? 1.85 : 3.25 + Math.sin(phi * 6) * 0.14;
        x = shell * Math.sin(phi) * Math.cos(theta);
        y = shell * Math.cos(phi);
        z = shell * Math.sin(phi) * Math.sin(theta);
        mix = i % 7 === 0 ? 0.92 : (Math.sin(phi * 4 + theta * 0.02) * 0.5 + 0.5) * 0.65;
        break;
      }
    }

    positions[i3] = x;
    positions[i3 + 1] = y;
    positions[i3 + 2] = z;
    mixWeights[i] = mix;
  }
}

function fract(x: number): number {
  return x - Math.floor(x);
}
