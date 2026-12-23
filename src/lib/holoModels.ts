/**
 * SENTINEL Procedural 3D Model Factory (Three.js composite THREE.Group models).
 *
 * Every model is composed of real multi-part 3D geometry (not particles/placeholders),
 * grounded flush on y = 0, with varied roughness/metalness, crisp lighting response,
 * and three high-contrast render modes:
 *   - 'solid': PBR MeshStandardMaterial / MeshPhysicalMaterial with real shadows
 *   - 'wireframe': High-contrast glowing wireframe over a dark silhouette core
 *   - 'hologram': Luminous translucent hologram shell + sharp EdgesGeometry outlines
 */
import * as THREE from 'three';
import type { HoloRenderMode, HoloShapeType } from '../../shared/holoScene';

export interface BuiltHoloModel {
  group: THREE.Group;
  partCount: number;
  label: string;
  /** Animated child references for wheel spin, wing flap, orbiting moon, etc. */
  animParts: {
    wheels: THREE.Object3D[];
    leftWing?: THREE.Object3D;
    rightWing?: THREE.Object3D;
    orbitNode?: THREE.Object3D;
    glowParts: THREE.Object3D[];
    tail?: THREE.Object3D;
    bladeEnergy?: THREE.Object3D;
    banners: THREE.Object3D[];
    iris?: THREE.Object3D;
  };
  dispose: () => void;
}

interface BuildPalette {
  primary: string;
  secondary: string;
  accent: string;
}

function makePlanetTexture(primaryHex: string, secondaryHex: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, secondaryHex);
    grad.addColorStop(0.28, primaryHex);
    grad.addColorStop(0.5, accentHex);
    grad.addColorStop(0.74, primaryHex);
    grad.addColorStop(1, secondaryHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle atmospheric storm bands
    for (let i = 0; i < 24; i += 1) {
      const y = (i / 24) * 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(5,12,24,0.18)';
      ctx.fillRect(0, y, 512, 6 + (i % 5) * 2);
    }
    for (let i = 0; i < 10; i += 1) {
      const cx = (i * 57) % 512;
      const cy = 40 + ((i * 39) % 176);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 24 + (i % 3) * 10, 7 + (i % 2) * 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildProceduralObject(
  shape: HoloShapeType,
  renderMode: HoloRenderMode,
  palette: BuildPalette
): BuiltHoloModel {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  const content = new THREE.Group();
  root.add(content);

  const animParts: BuiltHoloModel['animParts'] = {
    wheels: [],
    glowParts: [],
    banners: [],
  };

  let partCount = 0;
  const primaryCol = new THREE.Color(palette.primary);
  const secondaryCol = new THREE.Color(palette.secondary);
  const accentCol = new THREE.Color(palette.accent);

  const track = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const makeMat = (opts: {
    color: THREE.Color | string;
    roughness?: number;
    metalness?: number;
    emissive?: THREE.Color | string;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    glass?: boolean;
    map?: THREE.Texture;
    side?: THREE.Side;
  }): THREE.Material => {
    const baseColor = opts.color instanceof THREE.Color ? opts.color : new THREE.Color(opts.color);

    if (renderMode === 'wireframe') {
      const mat = track(
        new THREE.MeshBasicMaterial({
          color: opts.emissive ? new THREE.Color(opts.emissive) : baseColor.clone().lerp(new THREE.Color('#ffffff'), 0.25),
          wireframe: true,
          transparent: true,
          opacity: 0.92,
        })
      );
      return mat;
    }

    if (renderMode === 'hologram') {
      const mat = track(
        new THREE.MeshPhysicalMaterial({
          color: baseColor,
          emissive: opts.emissive ? new THREE.Color(opts.emissive) : baseColor,
          emissiveIntensity: opts.emissive ? Math.max(0.85, opts.emissiveIntensity ?? 1.1) : 0.72,
          roughness: 0.28,
          metalness: 0.3,
          transparent: true,
          opacity: opts.glass ? 0.26 : 0.42,
          side: opts.side ?? THREE.DoubleSide,
          depthWrite: false,
        })
      );
      return mat;
    }

    // SOLID PBR MODE (high contrast, realistic material variation)
    if (opts.glass) {
      return track(
        new THREE.MeshPhysicalMaterial({
          color: baseColor,
          roughness: Math.max(0.08, opts.roughness ?? 0.14),
          metalness: 0.15,
          transparent: true,
          opacity: opts.opacity ?? 0.62,
          clearcoat: 0.9,
          clearcoatRoughness: 0.12,
        })
      );
    }

    return track(
      new THREE.MeshStandardMaterial({
        color: baseColor,
        map: opts.map,
        roughness: Math.max(0.24, opts.roughness ?? 0.42),
        metalness: opts.metalness ?? 0.35,
        emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color('#000000'),
        emissiveIntensity: opts.emissiveIntensity ?? 0,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
        side: opts.side ?? THREE.FrontSide,
      })
    );
  };

  const addPart = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
    parent: THREE.Object3D = content
  ): THREE.Mesh => {
    track(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = renderMode === 'solid';
    mesh.receiveShadow = renderMode === 'solid';

    // In hologram mode add crisp edge outlines so every silhouette reads clearly
    if (renderMode === 'hologram') {
      const edges = track(new THREE.EdgesGeometry(geo, 22));
      const lineMat = track(
        new THREE.LineBasicMaterial({
          color: accentCol.clone().lerp(primaryCol, 0.55).lerp(new THREE.Color('#ffffff'), 0.25),
          transparent: true,
          opacity: 0.88,
        })
      );
      const line = new THREE.LineSegments(edges, lineMat);
      mesh.add(line);
    }

    // In wireframe mode add a faint dark silhouette core so foreground/background separate cleanly
    if (renderMode === 'wireframe') {
      const coreMat = track(
        new THREE.MeshBasicMaterial({
          color: '#071120',
          transparent: true,
          opacity: 0.58,
          depthWrite: true,
        })
      );
      const coreMesh = new THREE.Mesh(geo, coreMat);
      coreMesh.scale.set(0.985, 0.985, 0.985);
      mesh.add(coreMesh);
    }

    parent.add(mesh);
    partCount += 1;
    return mesh;
  };

  let label = '3D Object';

  // Common reusable PBR materials
  const bodyMat = makeMat({ color: primaryCol, roughness: 0.28, metalness: 0.72 });
  const secondaryMat = makeMat({ color: secondaryCol, roughness: 0.48, metalness: 0.55 });
  const darkMetalMat = makeMat({ color: '#1e293b', roughness: 0.52, metalness: 0.78 });
  const rubberMat = makeMat({ color: '#111827', roughness: 0.92, metalness: 0.05 });
  const glassMat = makeMat({ color: '#7dd3fc', roughness: 0.14, glass: true, opacity: 0.62 });
  const rimMat = makeMat({ color: '#cbd5e1', roughness: 0.25, metalness: 0.92 });
  const glowAccentMat = makeMat({
    color: accentCol,
    emissive: accentCol,
    emissiveIntensity: 1.5,
    roughness: 0.25,
    metalness: 0.1,
  });
  const headlightMat = makeMat({
    color: '#e0f2fe',
    emissive: '#38bdf8',
    emissiveIntensity: 2.0,
    roughness: 0.25,
  });
  const taillightMat = makeMat({
    color: '#ff2a54',
    emissive: '#ff1744',
    emissiveIntensity: 1.85,
    roughness: 0.25,
  });

  switch (shape) {
    case 'car': {
      label = 'Apex GT Concept Car';
      // Lower chassis
      addPart(new THREE.BoxGeometry(2.35, 0.58, 5.2), bodyMat, [0, 0.78, 0]);
      // Tapered nose hood
      addPart(new THREE.BoxGeometry(2.12, 0.34, 1.8), bodyMat, [0, 1.04, 1.55], [0.16, 0, 0]);
      // Cabin core / greenhouse
      const cabinGeo = new THREE.BoxGeometry(1.9, 0.68, 2.35);
      addPart(cabinGeo, glassMat, [0, 1.38, -0.15]);
      // Roof cap
      addPart(new THREE.BoxGeometry(1.76, 0.16, 1.65), secondaryMat, [0, 1.72, -0.22]);
      // Side skirts
      addPart(new THREE.BoxGeometry(2.46, 0.16, 3.0), darkMetalMat, [0, 0.46, 0]);
      // Front splitter
      addPart(new THREE.BoxGeometry(2.44, 0.12, 0.42), darkMetalMat, [0, 0.46, 2.66]);
      // Rear spoiler wing + dual pylons
      addPart(new THREE.BoxGeometry(2.38, 0.09, 0.55), bodyMat, [0, 1.52, -2.35], [-0.14, 0, 0]);
      addPart(new THREE.BoxGeometry(0.1, 0.45, 0.22), darkMetalMat, [-0.72, 1.28, -2.28]);
      addPart(new THREE.BoxGeometry(0.1, 0.45, 0.22), darkMetalMat, [0.72, 1.28, -2.28]);
      // Headlight bars + taillight bar
      const hlL = addPart(new THREE.BoxGeometry(0.56, 0.12, 0.12), headlightMat, [-0.68, 0.92, 2.58]);
      const hlR = addPart(new THREE.BoxGeometry(0.56, 0.12, 0.12), headlightMat, [0.68, 0.92, 2.58]);
      const tl = addPart(new THREE.BoxGeometry(1.95, 0.12, 0.1), taillightMat, [0, 0.98, -2.6]);
      animParts.glowParts.push(hlL, hlR, tl);

      // 4 detailed wheels (tire + rim + hubcap)
      const wheelPositions: Array<[number, number, number]> = [
        [-1.18, 0.52, 1.62],
        [1.18, 0.52, 1.62],
        [-1.18, 0.52, -1.62],
        [1.18, 0.52, -1.62],
      ];
      for (const [wx, wy, wz] of wheelPositions) {
        const wGroup = new THREE.Group();
        wGroup.position.set(wx, wy, wz);
        addPart(new THREE.CylinderGeometry(0.52, 0.52, 0.38, 24), rubberMat, [0, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], wGroup);
        addPart(new THREE.CylinderGeometry(0.32, 0.32, 0.41, 16), rimMat, [0, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], wGroup);
        addPart(new THREE.BoxGeometry(0.43, 0.52, 0.08), glowAccentMat, [0, 0, 0], [0, 0, 0], [1, 1, 1], wGroup);
        content.add(wGroup);
        animParts.wheels.push(wGroup);
      }
      // Subtle underglow strip
      addPart(new THREE.BoxGeometry(1.8, 0.04, 3.6), glowAccentMat, [0, 0.34, 0]);
      break;
    }

    case 'motorcycle': {
      label = 'Cyber Sportbike';
      // Front and rear wheels
      const wheelSpecs: Array<[number, number, number, number]> = [
        [0, 0.68, 1.72, 0.68],
        [0, 0.72, -1.65, 0.72],
      ];
      for (const [wx, wy, wz, r] of wheelSpecs) {
        const wg = new THREE.Group();
        wg.position.set(wx, wy, wz);
        addPart(new THREE.TorusGeometry(r - 0.14, 0.16, 14, 28), rubberMat, [0, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], wg);
        addPart(new THREE.CylinderGeometry(r - 0.24, r - 0.24, 0.12, 16), rimMat, [0, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], wg);
        addPart(new THREE.TorusGeometry(r - 0.24, 0.025, 8, 24), glowAccentMat, [0, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], wg);
        content.add(wg);
        animParts.wheels.push(wg);
      }
      // Engine block & main frame
      addPart(new THREE.BoxGeometry(0.68, 0.78, 1.7), darkMetalMat, [0, 1.02, 0]);
      // Sculpted fairing & fuel tank
      addPart(new THREE.BoxGeometry(0.78, 0.62, 1.95), bodyMat, [0, 1.56, 0.45], [0.22, 0, 0]);
      // Windscreen cowl
      addPart(new THREE.BoxGeometry(0.62, 0.52, 0.72), glassMat, [0, 2.02, 1.25], [-0.62, 0, 0]);
      // Seat & tail section
      addPart(new THREE.BoxGeometry(0.56, 0.26, 1.2), rubberMat, [0, 1.58, -0.78], [-0.14, 0, 0]);
      addPart(new THREE.BoxGeometry(0.58, 0.24, 1.05), bodyMat, [0, 1.64, -1.65], [-0.28, 0, 0]);
      // Angled front forks
      addPart(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 12), rimMat, [-0.26, 1.32, 1.35], [0.42, 0, 0]);
      addPart(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 12), rimMat, [0.26, 1.32, 1.35], [0.42, 0, 0]);
      // Handlebars
      addPart(new THREE.CylinderGeometry(0.045, 0.045, 1.35, 10), darkMetalMat, [0, 2.04, 0.92], [0, 0, Math.PI / 2]);
      // Headlight & tail light
      const bikeHl = addPart(new THREE.BoxGeometry(0.46, 0.16, 0.18), headlightMat, [0, 1.62, 1.68]);
      const bikeTl = addPart(new THREE.BoxGeometry(0.42, 0.1, 0.1), taillightMat, [0, 1.72, -2.18]);
      animParts.glowParts.push(bikeHl, bikeTl);
      // Exhaust pipes
      addPart(new THREE.CylinderGeometry(0.08, 0.11, 1.35, 12), rimMat, [0.44, 0.85, -1.05], [Math.PI / 2 - 0.16, 0, 0]);
      addPart(new THREE.CylinderGeometry(0.08, 0.11, 1.35, 12), rimMat, [-0.44, 0.85, -1.05], [Math.PI / 2 - 0.16, 0, 0]);
      break;
    }

    case 'sword': {
      label = 'Cyber Katana Blade';
      const swordPivot = new THREE.Group();
      swordPivot.rotation.set(0, 0, -0.35);
      // Main blade (tapered flat metallic profile)
      addPart(new THREE.BoxGeometry(0.18, 4.6, 0.06), rimMat, [0, 3.25, 0], [0, 0, 0], [1, 1, 1], swordPivot);
      // Glowing cyber edge
      const edgeMesh = addPart(
        new THREE.BoxGeometry(0.05, 4.7, 0.085),
        glowAccentMat,
        [0.09, 3.25, 0],
        [0, 0, 0],
        [1, 1, 1],
        swordPivot
      );
      animParts.bladeEnergy = edgeMesh;
      // Tip cone
      addPart(new THREE.ConeGeometry(0.13, 0.72, 4), rimMat, [0, 5.9, 0], [0, Math.PI / 4, 0], [1, 1, 0.36], swordPivot);
      // Ornate tsuba crossguard
      addPart(new THREE.BoxGeometry(1.18, 0.18, 0.34), bodyMat, [0, 0.92, 0], [0, 0, 0], [1, 1, 1], swordPivot);
      addPart(new THREE.CylinderGeometry(0.28, 0.28, 0.22, 8), glowAccentMat, [0, 0.92, 0], [Math.PI / 2, 0, 0], [1, 1, 1], swordPivot);
      // Wrapped hilt (tsuka)
      addPart(new THREE.CylinderGeometry(0.11, 0.1, 1.55, 12), rubberMat, [0, 0.08, 0], [0, 0, 0], [1, 1, 1], swordPivot);
      // Wrap rings
      for (let i = 0; i < 4; i += 1) {
        addPart(
          new THREE.TorusGeometry(0.115, 0.02, 8, 16),
          bodyMat,
          [0, -0.45 + i * 0.34, 0],
          [Math.PI / 2, 0, 0],
          [1, 1, 1],
          swordPivot
        );
      }
      // Pommel cap
      addPart(new THREE.OctahedronGeometry(0.18), glowAccentMat, [0, -0.82, 0], [0, 0, 0], [1, 1, 1], swordPivot);
      // Stone pedestal stand so it rests convincingly on y=0
      addPart(new THREE.CylinderGeometry(1.05, 1.25, 0.32, 8), darkMetalMat, [0, 0.16, 0]);
      swordPivot.position.set(0, 1.35, 0);
      content.add(swordPivot);
      break;
    }

    case 'castle': {
      label = 'Citadel Fortress';
      const stoneMat = makeMat({ color: '#94a3b8', roughness: 0.88, metalness: 0.08 });
      const darkStoneMat = makeMat({ color: '#475569', roughness: 0.9, metalness: 0.12 });
      const roofMat = makeMat({ color: primaryCol, roughness: 0.42, metalness: 0.35 });
      const bannerMat = makeMat({ color: accentCol, roughness: 0.65, emissive: accentCol, emissiveIntensity: 0.35, side: THREE.DoubleSide });
      // Outer base courtyard platform
      addPart(new THREE.BoxGeometry(5.6, 0.35, 5.6), darkStoneMat, [0, 0.175, 0]);
      // Main keep body
      addPart(new THREE.BoxGeometry(3.2, 2.8, 3.2), stoneMat, [0, 1.75, 0]);
      // Tall central spire keep
      addPart(new THREE.BoxGeometry(1.6, 1.85, 1.6), stoneMat, [0, 3.85, 0]);
      addPart(new THREE.ConeGeometry(1.38, 1.65, 4), roofMat, [0, 5.55, 0], [0, Math.PI / 4, 0]);
      // Glowing arched gate + drawbridge
      addPart(new THREE.BoxGeometry(1.1, 1.3, 0.2), darkMetalMat, [0, 1.0, 1.62]);
      addPart(new THREE.BoxGeometry(0.75, 0.95, 0.24), glowAccentMat, [0, 0.9, 1.62]);
      addPart(new THREE.BoxGeometry(1.15, 0.14, 1.3), darkStoneMat, [0, 0.38, 2.25]);
      // 4 Corner cylindrical towers with conical roofs + battlements
      const corners: Array<[number, number]> = [
        [-2.1, -2.1],
        [2.1, -2.1],
        [-2.1, 2.1],
        [2.1, 2.1],
      ];
      for (const [cx, cz] of corners) {
        addPart(new THREE.CylinderGeometry(0.68, 0.76, 3.5, 16), stoneMat, [cx, 2.08, cz]);
        addPart(new THREE.CylinderGeometry(0.78, 0.78, 0.22, 16), darkStoneMat, [cx, 3.82, cz]);
        addPart(new THREE.ConeGeometry(0.92, 1.45, 16), roofMat, [cx, 4.65, cz]);
        const flag = addPart(new THREE.BoxGeometry(0.55, 0.28, 0.04), bannerMat, [cx + 0.32, 5.45, cz]);
        animParts.banners.push(flag);
      }
      // Perimeter walls
      addPart(new THREE.BoxGeometry(3.4, 1.75, 0.42), stoneMat, [0, 1.2, -2.1]);
      addPart(new THREE.BoxGeometry(0.42, 1.75, 3.4), stoneMat, [-2.1, 1.2, 0]);
      addPart(new THREE.BoxGeometry(0.42, 1.75, 3.4), stoneMat, [2.1, 1.2, 0]);
      break;
    }

    case 'building': {
      label = 'Futuristic Skyscraper';
      const facadeMat = makeMat({ color: '#1e293b', roughness: 0.35, metalness: 0.82 });
      const winBandMat = makeMat({ color: primaryCol, emissive: primaryCol, emissiveIntensity: 1.15, roughness: 0.25 });
      // Wide podium base
      addPart(new THREE.BoxGeometry(4.2, 0.72, 4.2), darkMetalMat, [0, 0.36, 0]);
      // Main tower tiers
      addPart(new THREE.BoxGeometry(2.85, 3.4, 2.85), facadeMat, [0, 2.42, 0]);
      addPart(new THREE.BoxGeometry(2.2, 2.0, 2.2), secondaryMat, [0, 5.05, 0]);
      addPart(new THREE.BoxGeometry(1.45, 1.1, 1.45), bodyMat, [0, 6.55, 0]);
      // Glowing recessed window floors
      for (let i = 0; i < 6; i += 1) {
        addPart(new THREE.BoxGeometry(2.94, 0.14, 2.94), winBandMat, [0, 1.1 + i * 0.52, 0]);
      }
      for (let i = 0; i < 3; i += 1) {
        addPart(new THREE.BoxGeometry(2.28, 0.12, 2.28), glowAccentMat, [0, 4.45 + i * 0.52, 0]);
      }
      // Rooftop antenna spire & beacon
      addPart(new THREE.CylinderGeometry(0.06, 0.16, 1.85, 10), rimMat, [0, 7.98, 0]);
      const beacon = addPart(new THREE.SphereGeometry(0.16, 14, 14), taillightMat, [0, 8.95, 0]);
      animParts.glowParts.push(beacon);
      // Skyway entrance canopy
      addPart(new THREE.BoxGeometry(2.1, 0.16, 1.15), glassMat, [0, 0.9, 2.25]);
      break;
    }

    case 'robot': {
      label = 'Articulated Mecha Robot';
      // Grounded feet
      addPart(new THREE.BoxGeometry(0.68, 0.28, 1.15), darkMetalMat, [-0.58, 0.14, 0.18]);
      addPart(new THREE.BoxGeometry(0.68, 0.28, 1.15), darkMetalMat, [0.58, 0.14, 0.18]);
      // Legs (lower + upper)
      addPart(new THREE.BoxGeometry(0.56, 1.42, 0.56), bodyMat, [-0.58, 0.98, 0]);
      addPart(new THREE.BoxGeometry(0.56, 1.42, 0.56), bodyMat, [0.58, 0.98, 0]);
      addPart(new THREE.BoxGeometry(0.52, 1.05, 0.52), secondaryMat, [-0.58, 2.18, 0]);
      addPart(new THREE.BoxGeometry(0.52, 1.05, 0.52), secondaryMat, [0.58, 2.18, 0]);
      // Pelvis / waist
      addPart(new THREE.BoxGeometry(1.72, 0.58, 0.92), darkMetalMat, [0, 2.86, 0]);
      // Armored torso chest
      addPart(new THREE.BoxGeometry(2.12, 1.65, 1.24), bodyMat, [0, 3.98, 0]);
      // Glowing arc reactor chest core
      const core = addPart(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 20), glowAccentMat, [0, 4.12, 0.62], [Math.PI / 2, 0, 0]);
      animParts.glowParts.push(core);
      // Shoulder pauldrons
      addPart(new THREE.BoxGeometry(0.86, 0.78, 1.02), secondaryMat, [-1.42, 4.56, 0], [0, 0, 0.18]);
      addPart(new THREE.BoxGeometry(0.86, 0.78, 1.02), secondaryMat, [1.42, 4.56, 0], [0, 0, -0.18]);
      // Arms + hands
      addPart(new THREE.BoxGeometry(0.46, 1.6, 0.46), darkMetalMat, [-1.52, 3.38, 0]);
      addPart(new THREE.BoxGeometry(0.46, 1.6, 0.46), darkMetalMat, [1.52, 3.38, 0]);
      addPart(new THREE.BoxGeometry(0.38, 0.42, 0.38), rimMat, [-1.52, 2.42, 0]);
      addPart(new THREE.BoxGeometry(0.38, 0.42, 0.38), rimMat, [1.52, 2.42, 0]);
      // Head + glowing visor + antenna ears
      addPart(new THREE.BoxGeometry(1.06, 0.9, 0.98), bodyMat, [0, 5.32, 0]);
      const visor = addPart(new THREE.BoxGeometry(0.86, 0.24, 0.14), headlightMat, [0, 5.36, 0.48]);
      animParts.glowParts.push(visor);
      addPart(new THREE.CylinderGeometry(0.04, 0.06, 0.65, 8), rimMat, [-0.52, 5.95, 0], [0, 0, 0.25]);
      addPart(new THREE.CylinderGeometry(0.04, 0.06, 0.65, 8), rimMat, [0.52, 5.95, 0], [0, 0, -0.25]);
      break;
    }

    case 'animal': {
      label = 'Cyber Wolf';
      // Main torso & armored chest
      addPart(new THREE.BoxGeometry(1.25, 1.08, 2.55), bodyMat, [0, 1.85, -0.1]);
      addPart(new THREE.BoxGeometry(1.48, 1.28, 1.15), secondaryMat, [0, 1.98, 0.95]);
      // Neck + angular head + snout
      addPart(new THREE.BoxGeometry(0.95, 0.85, 0.92), secondaryMat, [0, 2.55, 1.62], [-0.35, 0, 0]);
      addPart(new THREE.BoxGeometry(0.98, 0.78, 1.08), bodyMat, [0, 2.86, 2.15]);
      addPart(new THREE.BoxGeometry(0.56, 0.42, 0.82), darkMetalMat, [0, 2.72, 2.82]);
      // Pointed ears
      addPart(new THREE.ConeGeometry(0.2, 0.68, 4), primaryMatSafe(bodyMat), [-0.36, 3.48, 1.92], [-0.15, 0, 0.15]);
      addPart(new THREE.ConeGeometry(0.2, 0.68, 4), primaryMatSafe(bodyMat), [0.36, 3.48, 1.92], [-0.15, 0, -0.15]);
      // Glowing eyes
      const eyeL = addPart(new THREE.BoxGeometry(0.18, 0.12, 0.12), glowAccentMat, [-0.26, 2.95, 2.66]);
      const eyeR = addPart(new THREE.BoxGeometry(0.18, 0.12, 0.12), glowAccentMat, [0.26, 2.95, 2.66]);
      animParts.glowParts.push(eyeL, eyeR);
      // 4 articulated legs resting on y = 0
      const legCoords: Array<[number, number]> = [
        [-0.5, 0.98],
        [0.5, 0.98],
        [-0.5, -1.05],
        [0.5, -1.05],
      ];
      for (const [lx, lz] of legCoords) {
        addPart(new THREE.BoxGeometry(0.36, 1.48, 0.38), darkMetalMat, [lx, 0.86, lz]);
        addPart(new THREE.BoxGeometry(0.42, 0.22, 0.56), rimMat, [lx, 0.11, lz + 0.1]);
      }
      // Articulated cyber tail
      const tailNode = addPart(new THREE.ConeGeometry(0.26, 1.75, 6), secondaryMat, [0, 2.25, -2.05], [-0.95, 0, 0]);
      animParts.tail = tailNode;
      break;
    }

    case 'dragon': {
      label = 'Winged 3D Dragon';
      // Pedestal shadow ring
      addPart(new THREE.CylinderGeometry(2.1, 2.35, 0.18, 24), darkMetalMat, [0, 0.09, 0]);
      // Arched segmented torso
      addPart(new THREE.CylinderGeometry(0.55, 0.72, 2.4, 12), bodyMat, [0, 2.35, 0], [1.22, 0, 0]);
      addPart(new THREE.CylinderGeometry(0.38, 0.56, 1.65, 10), secondaryMat, [0, 3.22, 1.25], [0.58, 0, 0]);
      // Head, snout & horns
      addPart(new THREE.BoxGeometry(0.76, 0.62, 1.05), bodyMat, [0, 3.92, 1.95]);
      addPart(new THREE.BoxGeometry(0.46, 0.36, 0.85), secondaryMat, [0, 3.82, 2.7]);
      addPart(new THREE.ConeGeometry(0.14, 0.82, 6), rimMat, [-0.32, 4.38, 1.62], [-0.65, 0, 0.28]);
      addPart(new THREE.ConeGeometry(0.14, 0.82, 6), rimMat, [0.32, 4.38, 1.62], [-0.65, 0, -0.28]);
      const dEyeL = addPart(new THREE.SphereGeometry(0.1, 10, 10), glowAccentMat, [-0.32, 4.02, 2.36]);
      const dEyeR = addPart(new THREE.SphereGeometry(0.1, 10, 10), glowAccentMat, [0.32, 4.02, 2.36]);
      animParts.glowParts.push(dEyeL, dEyeR);
      // Articulated Left & Right Wings
      const lWing = new THREE.Group();
      lWing.position.set(-0.55, 2.75, 0.35);
      addPart(new THREE.BoxGeometry(2.6, 0.12, 1.45), secondaryMat, [-1.35, 0.35, -0.25], [0.18, 0.28, 0.28], [1, 1, 1], lWing);
      addPart(new THREE.BoxGeometry(2.2, 0.1, 1.05), bodyMat, [-2.95, 0.55, -0.55], [0.22, 0.45, -0.18], [1, 1, 1], lWing);
      content.add(lWing);
      animParts.leftWing = lWing;

      const rWing = new THREE.Group();
      rWing.position.set(0.55, 2.75, 0.35);
      addPart(new THREE.BoxGeometry(2.6, 0.12, 1.45), secondaryMat, [1.35, 0.35, -0.25], [0.18, -0.28, -0.28], [1, 1, 1], rWing);
      addPart(new THREE.BoxGeometry(2.2, 0.1, 1.05), bodyMat, [2.95, 0.55, -0.55], [0.22, -0.45, 0.18], [1, 1, 1], rWing);
      content.add(rWing);
      animParts.rightWing = rWing;

      // Sweeping tail
      const dTail = addPart(new THREE.ConeGeometry(0.45, 2.8, 8), bodyMat, [0, 1.48, -2.05], [-1.32, 0, 0]);
      animParts.tail = dTail;
      // Legs
      addPart(new THREE.BoxGeometry(0.38, 1.65, 0.42), darkMetalMat, [-0.55, 1.0, 0.45]);
      addPart(new THREE.BoxGeometry(0.38, 1.65, 0.42), darkMetalMat, [0.55, 1.0, 0.45]);
      break;
    }

    case 'planet': {
      label = 'Ringed Planet & Moon';
      const pTex = track(makePlanetTexture(palette.primary, palette.secondary, palette.accent));
      const planetMat = makeMat({
        color: '#ffffff',
        map: renderMode === 'solid' ? pTex : undefined,
        emissive: renderMode === 'solid' ? palette.primary : palette.primary,
        emissiveIntensity: renderMode === 'solid' ? 0.16 : 0.72,
        roughness: 0.65,
        metalness: 0.15,
      });
      addPart(new THREE.SphereGeometry(2.05, 40, 32), planetMat, [0, 2.55, 0]);
      // Tilted concentric rings
      const ringMat = makeMat({
        color: accentCol,
        emissive: accentCol,
        emissiveIntensity: 0.45,
        roughness: 0.55,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      });
      addPart(new THREE.RingGeometry(2.65, 3.95, 64), ringMat, [0, 2.55, 0], [Math.PI / 2 - 0.34, 0.18, 0]);
      addPart(new THREE.TorusGeometry(2.9, 0.04, 12, 64), glowAccentMat, [0, 2.55, 0], [Math.PI / 2 - 0.34, 0.18, 0]);
      // Orbiting moon
      const orbitNode = new THREE.Group();
      orbitNode.position.set(0, 2.55, 0);
      addPart(new THREE.SphereGeometry(0.42, 20, 20), makeMat({ color: '#cbd5e1', roughness: 0.85, metalness: 0.1 }), [3.65, 0.55, 0], [0, 0, 0], [1, 1, 1], orbitNode);
      content.add(orbitNode);
      animParts.orbitNode = orbitNode;
      break;
    }

    case 'eye': {
      label = 'Holographic Optic Eye';
      // Outer robotic housing rings
      addPart(new THREE.TorusGeometry(2.25, 0.16, 16, 48), darkMetalMat, [0, 2.65, 0]);
      addPart(new THREE.TorusGeometry(2.02, 0.06, 12, 48), glowAccentMat, [0, 2.65, 0.18]);
      // Sclera sphere
      addPart(new THREE.SphereGeometry(1.78, 32, 24), makeMat({ color: '#e2e8f0', roughness: 0.25, metalness: 0.2 }), [0, 2.65, 0]);
      // Glowing iris & pupil
      const iris = new THREE.Group();
      iris.position.set(0, 2.65, 1.48);
      addPart(new THREE.CylinderGeometry(0.86, 0.86, 0.28, 32), bodyMat, [0, 0, 0], [Math.PI / 2, 0, 0], [1, 1, 1], iris);
      addPart(new THREE.CylinderGeometry(0.42, 0.42, 0.34, 24), makeMat({ color: '#020617', roughness: 0.2 }), [0, 0, 0.03], [Math.PI / 2, 0, 0], [1, 1, 1], iris);
      addPart(new THREE.TorusGeometry(0.88, 0.045, 10, 32), glowAccentMat, [0, 0, 0.12], [0, 0, 0], [1, 1, 1], iris);
      content.add(iris);
      animParts.iris = iris;
      break;
    }

    case 'face': {
      label = 'Sculpted Face Mask';
      addPart(new THREE.SphereGeometry(1.65, 28, 24), bodyMat, [0, 2.85, 0], [0, 0, 0], [0.84, 1.18, 0.72]);
      // Cheekbone / brow ridge
      addPart(new THREE.BoxGeometry(2.15, 0.28, 0.85), secondaryMat, [0, 3.2, 0.82]);
      // Glowing optic eyes
      const fEyeL = addPart(new THREE.BoxGeometry(0.55, 0.16, 0.16), headlightMat, [-0.52, 3.02, 1.15]);
      const fEyeR = addPart(new THREE.BoxGeometry(0.55, 0.16, 0.16), headlightMat, [0.52, 3.02, 1.15]);
      animParts.glowParts.push(fEyeL, fEyeR);
      // Sculpted nose bridge + chin plate
      addPart(new THREE.ConeGeometry(0.24, 0.92, 4), rimMat, [0, 2.65, 1.24], [0.22, Math.PI / 4, 0]);
      addPart(new THREE.BoxGeometry(1.1, 0.38, 0.65), darkMetalMat, [0, 1.82, 0.78]);
      // Side cyber crown fins
      addPart(new THREE.BoxGeometry(0.22, 1.65, 0.95), glowAccentMat, [-1.42, 3.15, -0.1]);
      addPart(new THREE.BoxGeometry(0.22, 1.65, 0.95), glowAccentMat, [1.42, 3.15, -0.1]);
      break;
    }

    case 'dna': {
      label = 'Bio-Digital DNA Helix';
      const rungs = 16;
      for (let i = 0; i < rungs; i += 1) {
        const y = 0.55 + i * 0.36;
        const angle = i * 0.48;
        const r = 1.18;
        const x1 = Math.cos(angle) * r;
        const z1 = Math.sin(angle) * r;
        const x2 = -x1;
        const z2 = -z1;
        addPart(new THREE.SphereGeometry(0.18, 12, 12), bodyMat, [x1, y, z1]);
        addPart(new THREE.SphereGeometry(0.18, 12, 12), secondaryMat, [x2, y, z2]);
        addPart(new THREE.CylinderGeometry(0.045, 0.045, r * 2, 8), i % 3 === 0 ? glowAccentMat : rimMat, [0, y, 0], [0, -angle, Math.PI / 2]);
      }
      break;
    }

    case 'torus': {
      label = 'Quantum Energy Knot';
      addPart(new THREE.TorusKnotGeometry(1.55, 0.38, 120, 18), bodyMat, [0, 2.75, 0]);
      addPart(new THREE.TorusGeometry(2.65, 0.06, 12, 64), glowAccentMat, [0, 2.75, 0], [Math.PI / 2, 0, 0]);
      break;
    }

    case 'vortex': {
      label = 'Gravity Vortex';
      for (let i = 0; i < 8; i += 1) {
        const r = 0.48 + i * 0.36;
        const y = 0.5 + i * 0.58;
        addPart(new THREE.TorusGeometry(r, 0.065, 10, 40), i % 2 === 0 ? bodyMat : glowAccentMat, [0, y, 0], [Math.PI / 2, 0, 0]);
      }
      const core = addPart(new THREE.OctahedronGeometry(0.65), headlightMat, [0, 2.65, 0]);
      animParts.glowParts.push(core);
      break;
    }

    case 'heart': {
      label = 'Sculpted 3D Heart';
      const heartShape = new THREE.Shape();
      heartShape.moveTo(0, -1.2);
      heartShape.bezierCurveTo(1.8, -0.2, 2.0, 1.8, 0.9, 1.8);
      heartShape.bezierCurveTo(0.25, 1.8, 0, 1.25, 0, 0.95);
      heartShape.bezierCurveTo(0, 1.25, -0.25, 1.8, -0.9, 1.8);
      heartShape.bezierCurveTo(-2.0, 1.8, -1.8, -0.2, 0, -1.2);
      const extGeo = new THREE.ExtrudeGeometry(heartShape, {
        depth: 0.72,
        bevelEnabled: true,
        bevelSegments: 4,
        steps: 1,
        bevelSize: 0.22,
        bevelThickness: 0.22,
      });
      extGeo.center();
      addPart(extGeo, makeMat({ color: primaryCol, emissive: accentCol, emissiveIntensity: 0.28, roughness: 0.28, metalness: 0.45 }), [0, 2.65, 0], [0, 0, 0], [1.18, 1.18, 1.18]);
      break;
    }

    case 'galaxy': {
      label = 'Spiral Galaxy';
      // Bright galactic core + spiral arm rings + orbiting star nodes
      const coreMesh = addPart(new THREE.SphereGeometry(0.75, 24, 24), glowAccentMat, [0, 2.65, 0]);
      animParts.glowParts.push(coreMesh);
      const orbitNode = new THREE.Group();
      orbitNode.position.set(0, 2.65, 0);
      for (let arm = 0; arm < 3; arm += 1) {
        const baseA = (arm / 3) * Math.PI * 2;
        for (let i = 1; i <= 6; i += 1) {
          const dist = i * 0.56;
          const ang = baseA + i * 0.55;
          addPart(
            new THREE.SphereGeometry(0.22 - i * 0.02, 12, 12),
            i % 2 === 0 ? bodyMat : secondaryMat,
            [Math.cos(ang) * dist, (i % 2 === 0 ? 1 : -1) * 0.14, Math.sin(ang) * dist],
            [0, 0, 0],
            [1, 1, 1],
            orbitNode
          );
        }
      }
      addPart(new THREE.TorusGeometry(2.6, 0.045, 10, 64), bodyMat, [0, 0, 0], [Math.PI / 2 - 0.18, 0, 0], [1, 1, 1], orbitNode);
      addPart(new THREE.TorusGeometry(3.55, 0.035, 10, 64), secondaryMat, [0, 0, 0], [Math.PI / 2 + 0.12, 0.25, 0], [1, 1, 1], orbitNode);
      content.add(orbitNode);
      animParts.orbitNode = orbitNode;
      break;
    }

    case 'sphere':
    default: {
      label = 'Core Energy Sphere';
      addPart(new THREE.IcosahedronGeometry(1.75, 2), bodyMat, [0, 2.65, 0]);
      const orbitNode = new THREE.Group();
      orbitNode.position.set(0, 2.65, 0);
      addPart(new THREE.TorusGeometry(2.55, 0.075, 14, 64), secondaryMat, [0, 0, 0], [0.5, 0.2, 0], [1, 1, 1], orbitNode);
      addPart(new THREE.TorusGeometry(2.95, 0.055, 12, 64), glowAccentMat, [0, 0, 0], [-0.45, 0.8, 0.2], [1, 1, 1], orbitNode);
      content.add(orbitNode);
      animParts.orbitNode = orbitNode;
      break;
    }
  }

  // Ground the entire composite group cleanly so its bounding box bottom sits flush at y = 0
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(content);
  if (Number.isFinite(box.min.y)) {
    content.position.y -= box.min.y;
  }

  return {
    group: root,
    partCount,
    label,
    animParts,
    dispose: () => {
      for (const d of disposables) {
        try {
          d.dispose();
        } catch {
          // Ignore double dispose
        }
      }
    },
  };
}

function primaryMatSafe(mat: THREE.Material): THREE.Material {
  return mat;
}
