import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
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
  type HoloAnimationMode,
  type HoloSceneConfig,
  type HoloRenderMode,
  type HoloShapeType,
} from '../../shared/holoScene';
import { buildProceduralObject, type BuiltHoloModel } from '../lib/holoModels';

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

const SAVED_HOLO_KEY = 'sentinel_holo_creations_v2';

const QUICK_PROMPTS = [
  'Create a red sports car',
  'Wireframe mecha robot',
  'Hologram castle fortress',
  'Create a cyber motorcycle',
  'Glowing gold sword blade',
  'Create a cyber wolf',
  'Drop bounce building',
];

const RENDER_MODES: Array<{ id: HoloRenderMode; label: string }> = [
  { id: 'solid', label: 'Solid 3D' },
  { id: 'wireframe', label: 'Wireframe' },
  { id: 'hologram', label: 'Hologram' },
];

const ANIM_MODES: Array<{ id: HoloAnimationMode; label: string }> = [
  { id: 'idle', label: 'Still' },
  { id: 'spin', label: 'Spin' },
  { id: 'hover', label: 'Hover' },
  { id: 'drive', label: 'Drive' },
  { id: 'pulse', label: 'Pulse' },
];

function loadSavedCreations(): SavedHoloCreation[] {
  try {
    const raw = localStorage.getItem(SAVED_HOLO_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 24) : [];
  } catch {
    return [];
  }
}

function saveCreations(items: SavedHoloCreation[]): void {
  try {
    localStorage.setItem(SAVED_HOLO_KEY, JSON.stringify(items.slice(0, 24)));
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

  const [partCount, setPartCount] = useState<number>(0);
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [statusLine, setStatusLine] = useState(DEFAULT_HOLO_SCENE.summary || '3D engine ready.');
  const [warningLine, setWarningLine] = useState<string | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [savedList, setSavedList] = useState<SavedHoloCreation[]>(() => loadSavedCreations());
  const [showSaved, setShowSaved] = useState(false);

  // Refs synced to the single Three.js scene loop
  const modelHolderRef = useRef<THREE.Group | null>(null);
  const activeModelRef = useRef<BuiltHoloModel | null>(null);
  const auraPointsRef = useRef<THREE.Points | null>(null);
  const bounceStateRef = useRef<{ y: number; vy: number; triggered: boolean }>({
    y: 0,
    vy: 0,
    triggered: false,
  });
  const zoomTargetRef = useRef<number>(DEFAULT_HOLO_SCENE.cameraZoom);
  const cameraLerpActiveRef = useRef<boolean>(false);

  const rebuildActiveMesh = useCallback((cfg: HoloSceneConfig) => {
    const holder = modelHolderRef.current;
    if (!holder) return;

    if (activeModelRef.current) {
      holder.remove(activeModelRef.current.group);
      activeModelRef.current.dispose();
      activeModelRef.current = null;
    }

    const built = buildProceduralObject(cfg.shape, cfg.renderMode, {
      primary: cfg.primaryColor,
      secondary: cfg.secondaryColor,
      accent: cfg.accentColor,
    });
    holder.add(built.group);
    activeModelRef.current = built;
    setPartCount(built.partCount);

    // Trigger drop physics smoothly when physicsBounce enabled
    if (cfg.physicsBounce) {
      bounceStateRef.current = { y: 4.5, vy: 0, triggered: true };
    } else {
      bounceStateRef.current = { y: 0, vy: 0, triggered: false };
      holder.position.y = 0;
    }
  }, []);

  const applyNewConfig = useCallback(
    (nextRaw: HoloSceneConfig, sourceNote?: string, forceRebuild = false) => {
      const prev = configRef.current;
      const clamped = sanitizeHoloConfig(nextRaw, prev);

      configRef.current = clamped;
      setConfig(clamped);

      const geometryChanged =
        forceRebuild ||
        prev.shape !== clamped.shape ||
        prev.renderMode !== clamped.renderMode ||
        prev.primaryColor !== clamped.primaryColor ||
        prev.secondaryColor !== clamped.secondaryColor ||
        prev.accentColor !== clamped.accentColor;

      if (geometryChanged) {
        rebuildActiveMesh(clamped);
      } else if (clamped.physicsBounce && !prev.physicsBounce) {
        bounceStateRef.current = { y: 4.5, vy: 0, triggered: true };
      }

      if (auraPointsRef.current) {
        auraPointsRef.current.visible = clamped.showParticles;
        const mat = auraPointsRef.current.material as THREE.PointsMaterial;
        mat.color.set(clamped.primaryColor);
      }

      if (prev.cameraZoom !== clamped.cameraZoom) {
        zoomTargetRef.current = clamped.cameraZoom;
        cameraLerpActiveRef.current = true;
      }

      if (clamped.unsupportedReason) {
        setWarningLine(clamped.unsupportedReason);
        setStatusLine(clamped.unsupportedReason);
      } else {
        setWarningLine(null);
        setStatusLine(sourceNote || clamped.summary || `${clamped.label} (${clamped.renderMode})`);
      }
    },
    [rebuildActiveMesh]
  );

  // Initialize single high-contrast Three.js WebGL laboratory stage
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL by renderer string only (never user agent)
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

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    // Rich dark-navy studio backdrop (bright enough to separate silhouettes cleanly)
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1528');
    scene.fog = new THREE.Fog('#0c1528', 24, 56);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 120);
    camera.position.set(7.2, 5.2, 8.8);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    if (!isSoftwareGl) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
    }
    container.appendChild(renderer.domElement);

    // Studio RoomEnvironment for crisp metallic reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // High-contrast 3-point studio lighting + hemisphere bounce
    const hemiLight = new THREE.HemisphereLight('#c8e6ff', '#1e293b', 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff5e4', 2.4);
    keyLight.position.set(9, 14, 10);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 36;
      keyLight.shadow.camera.left = -9;
      keyLight.shadow.camera.right = 9;
      keyLight.shadow.camera.top = 11;
      keyLight.shadow.camera.bottom = -6;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#7dd3fc', 1.05);
    fillLight.position.set(-10, 6, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#ffb300', 1.25);
    rimLight.position.set(-5, 8, -11);
    scene.add(rimLight);

    // Studio Floor Disc (matte graphite stage with soft illuminated grid & ring)
    const floorGeo = new THREE.CircleGeometry(14, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#13203a',
      roughness: 0.78,
      metalness: 0.18,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = !isSoftwareGl;
    scene.add(floor);

    const grid = new THREE.GridHelper(22, 22, 0x38bdf8, 0x1e3a5f);
    grid.position.y = 0.015;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.42;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
    });
    scene.add(grid);

    const stageRingGeo = new THREE.TorusGeometry(4.6, 0.04, 12, 96);
    const stageRingMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.9,
      roughness: 0.28,
      metalness: 0.8,
    });
    const stageRing = new THREE.Mesh(stageRingGeo, stageRingMat);
    stageRing.rotation.x = Math.PI / 2;
    stageRing.position.y = 0.025;
    scene.add(stageRing);

    const innerRingGeo = new THREE.TorusGeometry(3.2, 0.025, 10, 80);
    const innerRingMat = new THREE.MeshStandardMaterial({
      color: '#ffb300',
      emissive: '#d97706',
      emissiveIntensity: 0.75,
      roughness: 0.35,
      metalness: 0.75,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = 0.03;
    scene.add(innerRing);

    // Subtle framing ambient particle aura (outer halo so object is NEVER hidden!)
    const auraCount = isSoftwareGl ? 320 : 620;
    const auraPos = new Float32Array(auraCount * 3);
    for (let i = 0; i < auraCount; i += 1) {
      const r = 4.6 + Math.random() * 6.4;
      const theta = Math.random() * Math.PI * 2;
      auraPos[i * 3] = Math.cos(theta) * r;
      auraPos[i * 3 + 1] = 0.4 + Math.random() * 8.2;
      auraPos[i * 3 + 2] = Math.sin(theta) * r;
    }
    const auraGeo = new THREE.BufferGeometry();
    auraGeo.setAttribute('position', new THREE.BufferAttribute(auraPos, 3));
    const auraMat = new THREE.PointsMaterial({
      color: DEFAULT_HOLO_SCENE.primaryColor,
      size: 0.095,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const auraPoints = new THREE.Points(auraGeo, auraMat);
    auraPoints.visible = DEFAULT_HOLO_SCENE.showParticles;
    scene.add(auraPoints);
    auraPointsRef.current = auraPoints;

    // Primary Composite 3D Model Holder
    const modelHolder = new THREE.Group();
    scene.add(modelHolder);
    modelHolderRef.current = modelHolder;
    rebuildActiveMesh(DEFAULT_HOLO_SCENE);

    // OrbitControls tuned for smooth mobile touch & desktop inspection
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 4.2;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 1.9, 0);
    controls.update();

    const onControlStart = () => {
      cameraLerpActiveRef.current = false;
    };
    controls.addEventListener('start', onControlStart);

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
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 70);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      const cfg = configRef.current;

      if (cameraLerpActiveRef.current) {
        const curDist = camera.position.distanceTo(controls.target);
        const nextDist = THREE.MathUtils.damp(curDist, zoomTargetRef.current, 4.0, dt);
        const dir = camera.position.clone().sub(controls.target).normalize();
        camera.position.copy(controls.target).addScaledVector(dir, nextDist);
        if (Math.abs(nextDist - zoomTargetRef.current) < 0.08) {
          cameraLerpActiveRef.current = false;
        }
      }
      controls.update();

      const holder = modelHolderRef.current;
      const active = activeModelRef.current;
      if (holder && active) {
        // Gentle spin / rotation speed
        if (cfg.animation === 'spin' || cfg.animation === 'drive' || cfg.animation === 'hover') {
          holder.rotation.y += cfg.spinSpeed * dt;
        }

        // Interactive gravity drop / bounce physics
        if (bounceStateRef.current.triggered) {
          const gravityAcc = Math.max(4, (cfg.gravity + 0.6) * 18);
          bounceStateRef.current.vy -= gravityAcc * dt;
          bounceStateRef.current.y += bounceStateRef.current.vy * dt;
          if (bounceStateRef.current.y <= 0) {
            bounceStateRef.current.y = 0;
            if (Math.abs(bounceStateRef.current.vy) > 0.7) {
              bounceStateRef.current.vy = -bounceStateRef.current.vy * 0.56;
            } else {
              bounceStateRef.current.vy = 0;
              bounceStateRef.current.triggered = false;
            }
          }
          holder.position.y = bounceStateRef.current.y;
        } else if (cfg.animation === 'hover') {
          holder.position.y = 0.45 + Math.sin(elapsed * 2.1) * 0.24;
        } else {
          holder.position.y = THREE.MathUtils.damp(holder.position.y, 0, 6, dt);
        }

        // Pulse scale breathing
        if (cfg.animation === 'pulse') {
          const s = 1.0 + Math.sin(elapsed * 2.6) * 0.06;
          holder.scale.set(s, s, s);
        } else {
          holder.scale.set(1, 1, 1);
        }

        // Part-specific animations
        const wheelSpeed = cfg.animation === 'drive' ? 6.5 : cfg.spinSpeed > 0.05 ? 1.4 : 0;
        for (const w of active.animParts.wheels) {
          w.rotation.x += wheelSpeed * dt;
        }
        if (active.animParts.leftWing && active.animParts.rightWing) {
          const flap = Math.sin(elapsed * 2.8) * 0.24;
          active.animParts.leftWing.rotation.z = flap;
          active.animParts.rightWing.rotation.z = -flap;
        }
        if (active.animParts.orbitNode) {
          active.animParts.orbitNode.rotation.y += (0.55 + cfg.spinSpeed * 0.6) * dt;
        }
        if (active.animParts.tail) {
          active.animParts.tail.rotation.y = Math.sin(elapsed * 2.4) * 0.22;
        }
        if (active.animParts.iris) {
          active.animParts.iris.position.x = Math.sin(elapsed * 1.1) * 0.22;
          active.animParts.iris.position.y = 2.65 + Math.cos(elapsed * 0.85) * 0.14;
        }
        for (let i = 0; i < active.animParts.banners.length; i += 1) {
          active.animParts.banners[i].rotation.y = Math.sin(elapsed * 3.4 + i) * 0.28;
        }
      }

      // Subtle floor ring & outer particle halo drift
      stageRing.rotation.z = elapsed * 0.12;
      innerRing.rotation.z = -elapsed * 0.2;
      auraPoints.rotation.y = elapsed * 0.05;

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
      controls.dispose();
      activeModelRef.current?.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      stageRingGeo.dispose();
      stageRingMat.dispose();
      innerRingGeo.dispose();
      innerRingMat.dispose();
      auraGeo.dispose();
      auraMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [rebuildActiveMesh]);

  const handleInterpretCommand = async (raw?: string) => {
    const text = (raw ?? command).trim();
    if (!text) return;
    setCommand(text);
    setBusy(true);

    // Zero-latency local parser first
    const instant = parseLocalHoloCommand(text, configRef.current);
    applyNewConfig(instant, instant.summary);

    // Enhance with AI interpreter if online & not already flagged clearly unsupported
    if (isOnline && sessionToken && !instant.unsupportedReason) {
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
              json.config.unsupportedReason ||
                `${json.config.summary || json.config.label} (${json.source === 'ai' ? 'AI' : 'local'})`
            );
          }
        }
      } catch {
        // Keep instant local result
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
      setWarningLine('Voice recognition is unavailable in this browser.');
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
      name: `${config.label} (${config.renderMode})`,
      config: { ...config, unsupportedReason: undefined },
      savedAt: Date.now(),
    };
    const next = [nextItem, ...savedList].slice(0, 24);
    setSavedList(next);
    saveCreations(next);
    setStatusLine(`Saved "${nextItem.name}" locally.`);
  };

  const triggerDropBounce = () => {
    bounceStateRef.current = { y: 4.6, vy: 0, triggered: true };
    setStatusLine(`Physics drop triggered on ${config.label}.`);
  };

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden bg-[#0c1528]">
      {/* Isolated WebGL viewport (zero backdrop-filter over canvas) */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full touch-none" />

      {/* Crisp minimal top-left model readout */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 px-3 py-2 bg-[#071122]/88 border border-sky-400/35 rounded-xl max-w-[85vw] sm:max-w-md">
        <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-sky-200">
          <Box className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="truncate">{config.label}</span>
          <span className="text-slate-400">·</span>
          <span className="text-amber-300">{config.renderMode}</span>
          {partCount > 0 && (
            <>
              <span className="text-slate-400">·</span>
              <span className="text-slate-300">{partCount} parts</span>
            </>
          )}
        </div>
        <div
          className={`text-[10px] font-mono mt-0.5 leading-snug ${
            warningLine ? 'text-amber-300' : 'text-slate-300'
          }`}
        >
          {statusLine}
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(95vw,900px)] transition-transform duration-300 ${
          dockOpen ? 'translate-y-0' : 'translate-y-[calc(100%-36px)]'
        }`}
      >
        <div className="flex justify-center mb-1.5">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="h-7 px-3.5 bg-[#071427]/95 border border-sky-400/40 rounded-full text-[11px] font-mono uppercase tracking-wider text-sky-100 flex items-center gap-1.5 hover:border-sky-300"
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            {dockOpen ? 'Hide Controls' : 'Show Controls'}
          </button>
        </div>

        <div className="bg-[#071122]/94 border border-sky-400/35 rounded-2xl p-3 space-y-2.5 shadow-2xl">
          {/* Natural Language Text + Voice Bar */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleInterpretCommand();
              }}
              placeholder='Try: "Create a red sports car", "Wireframe mecha robot", or "Hologram castle"'
              className="flex-1 min-h-[38px] px-3 bg-[#020812] border border-sky-400/30 rounded-lg text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-300"
            />
            <button
              type="button"
              onClick={handleVoiceCommand}
              aria-label="Voice command"
              className={`min-h-[38px] min-w-[38px] rounded-lg border flex items-center justify-center ${
                listening
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-sky-400/30 bg-[#0a1c33] text-sky-200'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => void handleInterpretCommand()}
              disabled={busy}
              className="min-h-[38px] px-3 rounded-lg bg-sky-500/25 border border-sky-400/50 text-sky-100 text-xs font-mono uppercase flex items-center gap-1 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              Run
            </button>
          </div>

          {/* 3D Object Catalog Chips */}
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
                    animation:
                      s.id === 'car' || s.id === 'motorcycle'
                        ? 'drive'
                        : s.id === 'castle' || s.id === 'building'
                          ? 'idle'
                          : s.id === 'sword' || s.id === 'robot' || s.id === 'dragon'
                            ? 'hover'
                            : 'spin',
                    unsupportedReason: undefined,
                    summary: `Loaded ${s.label} (${config.renderMode}).`,
                  })
                }
                className={`px-2.5 py-1 text-[11px] font-mono rounded-md border whitespace-nowrap ${
                  config.shape === s.id
                    ? 'bg-sky-500/30 border-sky-300 text-white'
                    : s.category === 'object'
                      ? 'bg-[#0b1b33] border-sky-400/25 text-sky-100 hover:border-sky-300/60'
                      : 'bg-[#050e1d] border-white/10 text-slate-300 hover:border-sky-400/40'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Render Mode + Animation + Physics + Save/Reset Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            {/* Solid / Wireframe / Hologram */}
            <div className="flex items-center gap-1">
              {RENDER_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    applyNewConfig({
                      ...config,
                      renderMode: m.id,
                      summary: `Switched display to ${m.label}.`,
                    })
                  }
                  className={`px-2.5 py-1 font-mono uppercase rounded border ${
                    config.renderMode === m.id
                      ? 'bg-amber-500/25 border-amber-400/70 text-amber-100'
                      : 'border-white/15 bg-[#040d1b] text-slate-300 hover:border-amber-300/40'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Animations + Aura + Drop */}
            <div className="flex flex-wrap items-center gap-1 font-mono">
              {ANIM_MODES.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() =>
                    applyNewConfig({
                      ...config,
                      animation: a.id,
                      spinSpeed: a.id === 'idle' ? 0 : Math.max(0.35, config.spinSpeed),
                      summary: `Animation: ${a.label}.`,
                    })
                  }
                  className={`px-2 py-1 rounded border text-[10px] uppercase ${
                    config.animation === a.id
                      ? 'bg-sky-500/25 border-sky-300/70 text-sky-100'
                      : 'border-white/10 text-slate-300'
                  }`}
                >
                  {a.label}
                </button>
              ))}
              <button
                type="button"
                onClick={triggerDropBounce}
                className="px-2 py-1 rounded border border-emerald-400/40 bg-emerald-500/15 text-emerald-200 text-[10px] uppercase hover:bg-emerald-500/25"
              >
                Drop
              </button>
              <button
                type="button"
                onClick={() =>
                  applyNewConfig({
                    ...config,
                    showParticles: !config.showParticles,
                    summary: !config.showParticles ? 'Particle aura enabled.' : 'Particle aura hidden.',
                  })
                }
                className={`px-2 py-1 rounded border text-[10px] uppercase inline-flex items-center gap-1 ${
                  config.showParticles
                    ? 'border-sky-400/45 bg-sky-500/15 text-sky-200'
                    : 'border-white/15 text-slate-400'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Aura
              </button>
            </div>

            {/* Save / Load / Reset */}
            <div className="flex items-center gap-1.5">
              <label className="hidden sm:flex items-center gap-1 text-[10px] font-mono text-slate-300 mr-1">
                <span>Spin</span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={config.spinSpeed}
                  onChange={(e) => applyNewConfig({ ...config, spinSpeed: Number(e.target.value) })}
                  className="w-14 accent-sky-400"
                />
              </label>
              <button
                type="button"
                onClick={handleSaveCreation}
                title="Save creation"
                className="p-1.5 rounded border border-sky-400/35 bg-[#0a1c33] text-sky-200 hover:border-sky-300"
              >
                <Save className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowSaved((v) => !v)}
                title="Load saved creation"
                className="p-1.5 rounded border border-sky-400/35 bg-[#0a1c33] text-sky-200 hover:border-sky-300"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyNewConfig(DEFAULT_HOLO_SCENE, 'Scene reset to default Sports Car.', true)}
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
                className="px-2 py-0.5 text-[10px] font-mono text-sky-200/90 bg-[#040d1b] border border-sky-400/20 rounded hover:border-sky-300/50 whitespace-nowrap"
              >
                “{q}”
              </button>
            ))}
          </div>

          {/* Saved Creations Drawer */}
          {showSaved && (
            <div className="pt-2 border-t border-white/10 max-h-36 overflow-y-auto space-y-1">
              {savedList.length === 0 ? (
                <div className="text-[11px] text-slate-400">No saved 3D creations yet.</div>
              ) : (
                savedList.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 bg-[#020812] border border-white/10 rounded text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        applyNewConfig(item.config, `Loaded "${item.name}".`, true);
                        setShowSaved(false);
                      }}
                      className="text-left text-sky-200 hover:text-white truncate flex-1"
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
