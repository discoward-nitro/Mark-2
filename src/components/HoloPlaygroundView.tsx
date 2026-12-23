import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Mic,
  MicOff,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_HOLO_SCENE,
  HOLO_SHAPES,
  parseLocalHoloCommand,
  sanitizeHoloConfig,
  type HoloInteractionMode,
  type HoloSceneConfig,
  type HoloShapeType,
} from '../../shared/holoScene';
import { fillHoloShapePositions } from '../lib/holoGeometry';

interface HoloPlaygroundViewProps {
  sessionToken: string;
  isOnline: boolean;
}

interface SavedHoloCreation {
  id: string;
  name: string;
  config: HoloSceneConfig;
  savedAt: number;
}

const SAVED_HOLO_KEY = 'sentinel_holo_creations_v1';

const QUICK_PROMPTS = [
  'Create a blue particle dragon',
  'Generate a rotating planet',
  'Create a giant holographic eye',
  'Create a human face using particles',
  'Transform sphere into a galaxy',
  'Make particles follow my finger',
];

// Reusable math objects outside the animation loop (zero per-frame GC churn)
const _pointerNdc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _interactionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const _hitPoint = new THREE.Vector3();

function loadSavedCreations(): SavedHoloCreation[] {
  try {
    const raw = localStorage.getItem(SAVED_HOLO_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveCreations(items: SavedHoloCreation[]): void {
  try {
    localStorage.setItem(SAVED_HOLO_KEY, JSON.stringify(items.slice(0, 20)));
  } catch {
    // Ignore quota issues
  }
}

export const HoloPlaygroundView: React.FC<HoloPlaygroundViewProps> = ({
  sessionToken,
  isOnline,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [config, setConfig] = useState<HoloSceneConfig>(DEFAULT_HOLO_SCENE);
  const configRef = useRef<HoloSceneConfig>(DEFAULT_HOLO_SCENE);

  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [statusLine, setStatusLine] = useState('Holographic laboratory active. Drag to orbit, pinch/scroll to zoom.');
  const [dockOpen, setDockOpen] = useState(true);
  const [savedList, setSavedList] = useState<SavedHoloCreation[]>(() => loadSavedCreations());
  const [showSaved, setShowSaved] = useState(false);

  // Refs synced for the single Three.js mount loop
  const targetPositionsRef = useRef<Float32Array | null>(null);
  const targetMixRef = useRef<Float32Array | null>(null);
  const currentParticleCountRef = useRef<number>(DEFAULT_HOLO_SCENE.particleCount);
  const pointerWorldRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));
  const pointerActiveRef = useRef<boolean>(false);
  const zoomTargetRef = useRef<number>(DEFAULT_HOLO_SCENE.cameraZoom);
  const cameraLerpActiveRef = useRef<boolean>(false);
  const maxParticlesRef = useRef<number>(12000);

  const applyNewConfig = useCallback((nextRaw: HoloSceneConfig, sourceNote?: string) => {
    const clamped = sanitizeHoloConfig(nextRaw, configRef.current);
    const maxN = maxParticlesRef.current;
    clamped.particleCount = Math.min(maxN, clamped.particleCount);

    configRef.current = clamped;
    setConfig(clamped);

    if (targetPositionsRef.current && targetMixRef.current) {
      fillHoloShapePositions(
        clamped.shape,
        targetPositionsRef.current,
        targetMixRef.current,
        maxN
      );
    }
    zoomTargetRef.current = clamped.cameraZoom;
    cameraLerpActiveRef.current = true;
    setStatusLine(sourceNote || clamped.summary || `Morphed to ${clamped.label}.`);
  }, []);

  // Initialize Three.js WebGL scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL by renderer string (never user agent)
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    const isMobileViewport = window.innerWidth < 768;
    const maxParticles = isSoftwareGl ? 6000 : isMobileViewport ? 8500 : 12000;
    maxParticlesRef.current = maxParticles;
    currentParticleCountRef.current = Math.min(maxParticles, DEFAULT_HOLO_SCENE.particleCount);

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#040914');
    scene.fog = new THREE.FogExp2('#040914', 0.032);

    const camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 120);
    camera.position.set(0, 2.8, DEFAULT_HOLO_SCENE.cameraZoom);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    // Studio RoomEnvironment reflection map
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Warm/Cool Lab Lighting Rig
    const hemiLight = new THREE.HemisphereLight('#00d4ff', '#071326', 0.9);
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight('#bfe9ff', 1.4);
    keyLight.position.set(8, 12, 10);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#ffb300', 0.85);
    rimLight.position.set(-10, 4, -8);
    scene.add(rimLight);

    // Futuristic Laboratory Environment (3-part pedestal & holographic floor rings)
    const labGroup = new THREE.Group();
    const grid = new THREE.GridHelper(34, 34, 0x00e5ff, 0x0a2b44);
    grid.position.y = -4.6;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.28;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
    });
    labGroup.add(grid);

    const ringGeo1 = new THREE.TorusGeometry(5.6, 0.035, 12, 96);
    const ringMat1 = new THREE.MeshStandardMaterial({
      color: '#00e5ff',
      emissive: '#00b8ff',
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.85,
      transparent: true,
      opacity: 0.52,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI / 2;
    ring1.position.y = -4.55;
    labGroup.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(3.4, 0.025, 12, 72);
    const ringMat2 = new THREE.MeshStandardMaterial({
      color: '#ffb300',
      emissive: '#ff8f00',
      emissiveIntensity: 0.65,
      roughness: 0.55,
      metalness: 0.6,
      transparent: true,
      opacity: 0.48,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = -4.48;
    labGroup.add(ring2);
    scene.add(labGroup);

    // Floating background lab dust motes (amber/cyan)
    const dustCount = 260;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i += 1) {
      dustPos[i * 3] = (Math.random() - 0.5) * 32;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 16;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 32;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: '#00e5ff',
      size: 0.09,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    scene.add(dustPoints);

    // Primary GPU Particle System with custom GLSL ShaderMaterial
    const positions = new Float32Array(maxParticles * 3);
    const velocities = new Float32Array(maxParticles * 3);
    const targets = new Float32Array(maxParticles * 3);
    const mixWeights = new Float32Array(maxParticles);
    const targetMix = new Float32Array(maxParticles);
    const scales = new Float32Array(maxParticles);

    fillHoloShapePositions(DEFAULT_HOLO_SCENE.shape, targets, targetMix, maxParticles);
    for (let i = 0; i < maxParticles; i += 1) {
      const i3 = i * 3;
      positions[i3] = targets[i3] * 1.15;
      positions[i3 + 1] = targets[i3 + 1] * 1.15;
      positions[i3 + 2] = targets[i3 + 2] * 1.15;
      mixWeights[i] = targetMix[i];
      scales[i] = 0.6 + Math.random() * 0.9;
    }
    targetPositionsRef.current = targets;
    targetMixRef.current = targetMix;

    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    particleGeo.setAttribute('aMix', new THREE.BufferAttribute(mixWeights, 1));
    particleGeo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));

    const particleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: DEFAULT_HOLO_SCENE.particleSize * 12.0 },
        uColor1: { value: new THREE.Color(DEFAULT_HOLO_SCENE.primaryColor) },
        uColor2: { value: new THREE.Color(DEFAULT_HOLO_SCENE.secondaryColor) },
        uColor3: { value: new THREE.Color(DEFAULT_HOLO_SCENE.accentColor) },
        uPixelRatio: { value: isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2) },
      },
      vertexShader: `
        attribute float aMix;
        attribute float aScale;
        uniform float uTime;
        uniform float uSize;
        uniform float uPixelRatio;
        varying float vMix;
        varying float vAlpha;

        void main() {
          vMix = aMix;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float pulse = 0.9 + 0.14 * sin(uTime * 2.1 + aScale * 6.2831);
          gl_PointSize = max(1.5, (uSize * aScale * pulse * uPixelRatio) / max(-mvPosition.z, 1.0));
          vAlpha = clamp(1.25 - (-mvPosition.z / 38.0), 0.22, 0.98);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor1;
        uniform vec3 uColor2;
        uniform vec3 uColor3;
        varying float vMix;
        varying float vAlpha;

        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c);
          if (d > 0.5) discard;
          float glow = pow(max(0.0, 1.0 - d * 2.0), 2.1);
          vec3 col = vMix < 0.65
            ? mix(uColor1, uColor2, vMix / 0.65)
            : mix(uColor2, uColor3, (vMix - 0.65) / 0.35);
          // Brighten inner core of each holographic particle
          col = mix(col, vec3(1.0), smoothstep(0.32, 0.0, d) * 0.42);
          gl_FragColor = vec4(col, glow * vAlpha);
        }
      `,
    });

    const particleSystem = new THREE.Points(particleGeo, particleMat);
    scene.add(particleSystem);

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 4.5;
    controls.maxDistance = 28;
    controls.target.set(0, 0, 0);
    const onControlStart = () => {
      cameraLerpActiveRef.current = false;
    };
    controls.addEventListener('start', onControlStart);

    // Pointer / Touch tracking for Follow, Attract, and Repel modes
    const updatePointerWorld = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointerNdc, camera);
      _interactionPlane.normal.copy(camera.position).normalize();
      _raycaster.ray.intersectPlane(_interactionPlane, _hitPoint);
      pointerWorldRef.current.copy(_hitPoint);
      pointerActiveRef.current = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (configRef.current.interactionMode === 'orbit') return;
      updatePointerWorld(e.clientX, e.clientY);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (configRef.current.interactionMode === 'orbit') return;
      updatePointerWorld(e.clientX, e.clientY);
    };
    const onPointerLeave = () => {
      pointerActiveRef.current = false;
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerdown', onPointerDown, { passive: true });
    renderer.domElement.addEventListener('pointerleave', onPointerLeave, { passive: true });

    // Toggle OrbitControls rotation only when in 'orbit' mode so touch drag moves particles smoothly in follow/attract/repel
    const syncControlMode = () => {
      controls.enableRotate = configRef.current.interactionMode === 'orbit';
    };

    // Resize observer
    const onResize = () => {
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    const targetC1 = new THREE.Color();
    const targetC2 = new THREE.Color();
    const targetC3 = new THREE.Color();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (sync && st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      const cfg = configRef.current;

      syncControlMode();
      if (cameraLerpActiveRef.current) {
        const curDist = camera.position.length();
        const nextDist = THREE.MathUtils.damp(curDist, zoomTargetRef.current, 4.0, dt);
        if (curDist > 0.001) {
          camera.position.setLength(nextDist);
        }
        if (Math.abs(nextDist - zoomTargetRef.current) < 0.08) {
          cameraLerpActiveRef.current = false;
        }
      }
      controls.update();

      // Smoothly transition shader colors & size
      targetC1.set(cfg.primaryColor);
      targetC2.set(cfg.secondaryColor);
      targetC3.set(cfg.accentColor);
      particleMat.uniforms.uColor1.value.lerp(targetC1, Math.min(1, dt * 4));
      particleMat.uniforms.uColor2.value.lerp(targetC2, Math.min(1, dt * 4));
      particleMat.uniforms.uColor3.value.lerp(targetC3, Math.min(1, dt * 4));
      particleMat.uniforms.uTime.value = elapsed;
      particleMat.uniforms.uSize.value = THREE.MathUtils.damp(
        particleMat.uniforms.uSize.value,
        cfg.particleSize * 12.0,
        5,
        dt
      );

      // Rotate hologram group gently
      particleSystem.rotation.y += cfg.spinSpeed * dt;
      ring1.rotation.z = elapsed * 0.12;
      ring2.rotation.z = -elapsed * 0.18;
      dustPoints.rotation.y = elapsed * 0.02;

      // CPU particle morph + gravity + pointer forces
      const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
      const mixAttr = particleGeo.getAttribute('aMix') as THREE.BufferAttribute;
      const posArr = posAttr.array as Float32Array;
      const mixArr = mixAttr.array as Float32Array;
      const tgtArr = targetPositionsRef.current ?? targets;
      const tgtMixArr = targetMixRef.current ?? targetMix;
      const activeCount = Math.min(maxParticles, Math.max(1000, cfg.particleCount));
      particleGeo.setDrawRange(0, activeCount);

      const springK = cfg.morphSpeed * 2.4;
      const damping = Math.exp(-3.8 * dt);
      const mode = cfg.interactionMode;
      const pActive = pointerActiveRef.current && mode !== 'orbit';
      // Transform pointer back to local particleSystem space
      const cosR = Math.cos(-particleSystem.rotation.y);
      const sinR = Math.sin(-particleSystem.rotation.y);
      const px = pointerWorldRef.current.x * cosR + pointerWorldRef.current.z * sinR;
      const py = pointerWorldRef.current.y;
      const pz = -pointerWorldRef.current.x * sinR + pointerWorldRef.current.z * cosR;
      const turb = cfg.turbulence;
      const grav = cfg.gravity;

      for (let i = 0; i < activeCount; i += 1) {
        const i3 = i * 3;
        let x = posArr[i3];
        let y = posArr[i3 + 1];
        let z = posArr[i3 + 2];
        let vx = velocities[i3];
        let vy = velocities[i3 + 1];
        let vz = velocities[i3 + 2];

        // Spring pull toward target shape
        vx += (tgtArr[i3] - x) * springK * dt;
        vy += (tgtArr[i3 + 1] - y) * springK * dt;
        vz += (tgtArr[i3 + 2] - z) * springK * dt;

        // Subtle gravity offset
        if (grav !== 0) {
          vy -= grav * 0.45 * dt;
        }

        // Smooth harmonic turbulence
        if (turb > 0.01) {
          vx += Math.sin(elapsed * 1.4 + y * 0.9 + i * 0.01) * turb * 0.9 * dt;
          vy += Math.cos(elapsed * 1.2 + z * 0.9) * turb * 0.9 * dt;
          vz += Math.sin(elapsed * 1.1 + x * 0.9) * turb * 0.9 * dt;
        }

        // Finger / pointer interaction forces
        if (pActive) {
          const dx = px - x;
          const dy = py - y;
          const dz = pz - z;
          const distSq = dx * dx + dy * dy + dz * dz + 0.35;
          if (mode === 'follow') {
            vx += dx * 2.2 * dt;
            vy += dy * 2.2 * dt;
            vz += dz * 2.2 * dt;
          } else if (mode === 'attract' && distSq < 42) {
            const f = (12.0 / distSq) * dt;
            vx += dx * f;
            vy += dy * f;
            vz += dz * f;
          } else if (mode === 'repel' && distSq < 36) {
            const f = (14.0 / distSq) * dt;
            vx -= dx * f;
            vy -= dy * f;
            vz -= dz * f;
          }
        }

        vx *= damping;
        vy *= damping;
        vz *= damping;

        posArr[i3] = x + vx * dt;
        posArr[i3 + 1] = y + vy * dt;
        posArr[i3 + 2] = z + vz * dt;
        velocities[i3] = vx;
        velocities[i3 + 1] = vy;
        velocities[i3 + 2] = vz;

        mixArr[i] += (tgtMixArr[i] - mixArr[i]) * Math.min(1, dt * 4);
      }

      posAttr.needsUpdate = true;
      mixAttr.needsUpdate = true;

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      controls.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handleInterpretCommand = async (raw?: string) => {
    const text = (raw ?? command).trim();
    if (!text) return;
    setCommand(text);
    setBusy(true);

    // Apply instant local morph immediately for zero-latency responsiveness
    const instant = parseLocalHoloCommand(text, configRef.current);
    applyNewConfig(instant, `Morphing → ${instant.label}`);

    if (isOnline && sessionToken) {
      try {
        const res = await fetch('/api/holo/interpret', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({ command: text, currentConfig: configRef.current }),
        });
        if (res.ok) {
          const json = (await res.json()) as { config?: HoloSceneConfig; source?: string };
          if (json.config) {
            applyNewConfig(
              json.config,
              `${json.config.summary || json.config.label} (${json.source === 'ai' ? 'AI' : 'local'})`
            );
          }
        }
      } catch {
        // Already applied local instant morph
      }
    }
    setBusy(false);
    setCommand('');
  };

  const handleVoiceCommand = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setStatusLine('Voice recognition is unavailable in this browser.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript) void handleInterpretCommand(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleSaveCreation = () => {
    const nextItem: SavedHoloCreation = {
      id: `holo_${Date.now()}`,
      name: config.label,
      config: { ...config },
      savedAt: Date.now(),
    };
    const next = [nextItem, ...savedList].slice(0, 20);
    setSavedList(next);
    saveCreations(next);
    setStatusLine(`Saved "${config.label}" locally.`);
  };

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden bg-[#040914]">
      {/* Dedicated isolated WebGL canvas container (NO backdrop-filter over canvas) */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full touch-none" />

      {/* Minimal Top-Left Spec Badge (No pulsating dots, zero viewport clutter) */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 px-3 py-1.5 bg-[#061121]/85 border border-cyan-400/30 rounded-lg">
        <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-cyan-300">
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>{config.label}</span>
        </div>
        <div className="text-[10px] font-mono text-slate-300 mt-0.5 truncate max-w-[260px] sm:max-w-md">
          {statusLine}
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(94vw,860px)] transition-transform duration-300 ${
          dockOpen ? 'translate-y-0' : 'translate-y-[calc(100%-36px)]'
        }`}
      >
        <div className="flex justify-center mb-1.5">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="h-7 px-3.5 bg-[#071427]/95 border border-cyan-400/35 rounded-full text-[11px] font-mono uppercase tracking-wider text-cyan-200 flex items-center gap-1.5 hover:border-cyan-300"
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            {dockOpen ? 'Hide Controls' : 'Show Controls'}
          </button>
        </div>

        <div className="bg-[#061121]/92 border border-cyan-400/30 rounded-2xl p-3 space-y-2.5 shadow-2xl">
          {/* Natural Language Text + Voice Bar */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleInterpretCommand();
              }}
              placeholder='Command: "Create a blue particle dragon" or "Transform sphere into galaxy"'
              className="flex-1 min-h-[38px] px-3 bg-[#020812] border border-cyan-400/25 rounded-lg text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-cyan-300"
            />
            <button
              type="button"
              onClick={handleVoiceCommand}
              aria-label="Voice command"
              className={`min-h-[38px] min-w-[38px] rounded-lg border flex items-center justify-center ${
                listening
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-cyan-400/30 bg-[#0a1c33] text-cyan-200'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => void handleInterpretCommand()}
              disabled={busy}
              className="min-h-[38px] px-3 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-cyan-100 text-xs font-mono uppercase flex items-center gap-1 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              Run
            </button>
          </div>

          {/* Shape Chips & Quick Prompts */}
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {HOLO_SHAPES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() =>
                  applyNewConfig({
                    ...config,
                    shape: s.id as HoloShapeType,
                    label: s.label,
                    summary: `Morphed to ${s.label}.`,
                  })
                }
                className={`px-2.5 py-1 text-[11px] font-mono rounded-md border whitespace-nowrap ${
                  config.shape === s.id
                    ? 'bg-cyan-500/25 border-cyan-300 text-white'
                    : 'bg-[#040d1b] border-white/10 text-slate-300 hover:border-cyan-400/40'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Physics / Interaction / Actions Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1">
              {(['orbit', 'follow', 'attract', 'repel'] as HoloInteractionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() =>
                    applyNewConfig({
                      ...config,
                      interactionMode: m,
                      summary:
                        m === 'orbit'
                          ? 'Camera orbit active (drag to rotate).'
                          : `Touch interaction: ${m} particles.`,
                    })
                  }
                  className={`px-2 py-1 font-mono uppercase rounded border ${
                    config.interactionMode === m
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                      : 'border-white/10 text-slate-300'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 font-mono text-slate-300">
              <label className="flex items-center gap-1">
                <span>Grav</span>
                <input
                  type="range"
                  min={-0.8}
                  max={1.2}
                  step={0.05}
                  value={config.gravity}
                  onChange={(e) => applyNewConfig({ ...config, gravity: Number(e.target.value) })}
                  className="w-16 accent-cyan-400"
                />
              </label>
              <label className="flex items-center gap-1">
                <span>Spin</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={config.spinSpeed}
                  onChange={(e) => applyNewConfig({ ...config, spinSpeed: Number(e.target.value) })}
                  className="w-16 accent-amber-400"
                />
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSaveCreation}
                title="Save creation"
                className="p-1.5 rounded border border-cyan-400/30 bg-[#0a1c33] text-cyan-200 hover:border-cyan-300"
              >
                <Save className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowSaved((v) => !v)}
                title="Load saved creation"
                className="p-1.5 rounded border border-cyan-400/30 bg-[#0a1c33] text-cyan-200 hover:border-cyan-300"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyNewConfig(DEFAULT_HOLO_SCENE, 'Laboratory scene reset.')}
                title="Reset scene"
                className="p-1.5 rounded border border-white/15 bg-[#0a1c33] text-slate-200 hover:border-amber-300"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Preset Quick Prompts */}
          <div className="hidden sm:flex gap-1.5 overflow-x-auto">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void handleInterpretCommand(q)}
                className="px-2 py-0.5 text-[10px] font-mono text-cyan-200/85 bg-[#040d1b] border border-cyan-400/15 rounded hover:border-cyan-400/45 whitespace-nowrap"
              >
                “{q}”
              </button>
            ))}
          </div>

          {/* Saved Creations Drawer */}
          {showSaved && (
            <div className="pt-2 border-t border-white/10 max-h-36 overflow-y-auto space-y-1">
              {savedList.length === 0 ? (
                <div className="text-[11px] text-slate-400">No saved holographic creations yet.</div>
              ) : (
                savedList.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 bg-[#020812] border border-white/10 rounded text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        applyNewConfig(item.config, `Loaded "${item.name}".`);
                        setShowSaved(false);
                      }}
                      className="text-left text-cyan-200 hover:text-white truncate flex-1"
                    >
                      {item.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = savedList.filter((x) => x.id !== item.id);
                        setSavedList(next);
                        saveCreations(next);
                      }}
                      className="text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
