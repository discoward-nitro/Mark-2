import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Music,
  Play,
  Plus,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
  Youtube,
} from 'lucide-react';
import type { ActivityKind, ActivityStatus } from '../../shared/activityLog';
import type { AssistantMode } from '../../shared/persona';
import type { VideoProviderStatus } from '../../shared/phases';
import { executeApprovedPhoneAction, isAndroidNativeBridgeAvailable } from '../lib/phoneBridge';
import { makeSafeId } from '../lib/storage';

type StudioSubTab = 'script' | 'video' | 'publish';
type AspectRatio = '9:16' | '16:9';
type TransitionType = 'fade' | 'slide' | 'zoom' | 'cut';
type PublishPlatform = 'youtube' | 'instagram' | 'tiktok' | 'x';

interface ScriptPackage {
  hookOptions: string[];
  scriptSections: Array<{ timing: string; spoken: string; visualCue: string }>;
  shotList: Array<{ scene: number; shot: string; durationSec: number; caption: string }>;
  title: string;
  description: string;
  tags: string[];
  hashtags: string[];
  thumbnailText: string[];
}

interface VideoScene {
  id: string;
  caption: string;
  subtitle: string;
  durationSec: number;
  transition: TransitionType;
  imageUrl?: string;
}

interface YouTubeStatus {
  oauthConfigured: boolean;
  connected: boolean;
  channelTitle: string | null;
  expiresAt: number | null;
}

interface StudioViewProps {
  mode: AssistantMode;
  sessionToken: string;
  isOnline: boolean;
  videoProvider: VideoProviderStatus;
  onLogActivity: (entry: {
    kind: ActivityKind;
    title: string;
    details: string;
    status: ActivityStatus;
  }) => void;
  onOpenVideoSettings: () => void;
}

const DEFAULT_SCENES: VideoScene[] = [
  {
    id: 'scene_1',
    caption: 'STOP SCROLLING',
    subtitle: 'Hook your viewers in the first 3 seconds.',
    durationSec: 3,
    transition: 'zoom',
  },
  {
    id: 'scene_2',
    caption: 'THE CORE IDEA',
    subtitle: 'Deliver one clear insight with crisp pacing.',
    durationSec: 4,
    transition: 'slide',
  },
  {
    id: 'scene_3',
    caption: 'TRY IT TODAY',
    subtitle: 'End with one simple call to action.',
    durationSec: 3,
    transition: 'fade',
  },
];

const PLATFORM_ANDROID_PKG: Record<PublishPlatform, { label: string; pkg: string }> = {
  youtube: { label: 'YouTube', pkg: 'com.google.android.youtube' },
  instagram: { label: 'Instagram', pkg: 'com.instagram.android' },
  tiktok: { label: 'TikTok', pkg: 'com.zhiliaoapp.musically' },
  x: { label: 'X', pkg: 'com.twitter.android' },
};

function pickBestVideoMimeType(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', ext: 'webm' };
  }
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const cand of candidates) {
    if (MediaRecorder.isTypeSupported(cand.mimeType)) {
      return cand;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines.slice(0, 4);
}

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read rendered video file.'));
    reader.readAsDataURL(blob);
  });
}

export const StudioView: React.FC<StudioViewProps> = ({
  mode,
  sessionToken,
  isOnline,
  videoProvider,
  onLogActivity,
  onOpenVideoSettings,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('script');

  // --- (a) Script Lab State ---
  const [topic, setTopic] = useState('');
  const [scriptPlatform, setScriptPlatform] = useState('YouTube Shorts');
  const [durationSec, setDurationSec] = useState(45);
  const [tone, setTone] = useState('Sharp, energetic, clear');
  const [generatingScript, setGeneratingScript] = useState(false);
  const [scriptResult, setScriptResult] = useState<ScriptPackage | null>(null);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // --- (b) Free In-Browser Video Maker State ---
  const [scenes, setScenes] = useState<VideoScene[]>(DEFAULT_SCENES);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderedVideo, setRenderedVideo] = useState<{
    blob: Blob;
    url: string;
    mimeType: string;
    fileName: string;
  } | null>(null);
  const [videoNotice, setVideoNotice] = useState<string | null>(null);

  // --- (c) External Video Provider Prompt State ---
  const [extPrompt, setExtPrompt] = useState('');
  const [extLoading, setExtLoading] = useState(false);
  const [extResult, setExtResult] = useState<{ ok: boolean; message: string; videoUrl?: string } | null>(null);

  // --- Step 6: Publish Assistant State ---
  const [pubPlatform, setPubPlatform] = useState<PublishPlatform>('youtube');
  const [pubTitle, setPubTitle] = useState('');
  const [pubCaption, setPubCaption] = useState('');
  const [pubTags, setPubTags] = useState('');
  const [pubHashtags, setPubHashtags] = useState('');
  const [pubPrivacy, setPubPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [aiDisclosed, setAiDisclosed] = useState(true);
  const [pendingPublishApproval, setPendingPublishApproval] = useState<'share' | 'youtube_upload' | null>(null);
  const [publishStatus, setPublishStatus] = useState<string | null>(null);
  const [uploadingYouTube, setUploadingYouTube] = useState(false);
  const [ytStatus, setYtStatus] = useState<YouTubeStatus>({
    oauthConfigured: false,
    connected: false,
    channelTitle: null,
    expiresAt: null,
  });
  const [ytAuthUrl, setYtAuthUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewRafRef = useRef<number | null>(null);
  const cancelRenderRef = useRef(false);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  const isUltron = mode === 'ultron';
  const totalDurationSec = scenes.reduce((acc, s) => acc + Math.max(1, s.durationSec), 0);

  // Load YouTube OAuth status when entering Publish tab
  const refreshYouTubeStatus = async () => {
    try {
      const res = await fetch('/api/youtube/status', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as YouTubeStatus;
        setYtStatus(data);
      }
    } catch {
      // Offline
    }
  };

  useEffect(() => {
    if (subTab === 'publish') {
      void refreshYouTubeStatus();
    }
  }, [subTab]);

  // Refresh YouTube status if user completes OAuth in another tab and returns
  useEffect(() => {
    const onFocus = () => {
      if (subTab === 'publish' && ytAuthUrl) {
        void refreshYouTubeStatus();
        setYtAuthUrl(null);
      }
    };
    const onMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'YOUTUBE_OAUTH_RESULT') {
        void refreshYouTubeStatus();
        setYtAuthUrl(null);
        setPublishStatus(
          ev.data.ok ? 'YouTube account connected via official OAuth.' : 'YouTube OAuth did not complete.'
        );
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('message', onMessage);
    };
  }, [subTab, ytAuthUrl]);

  // Cleanup preview loop & object URLs
  useEffect(() => {
    return () => {
      if (previewRafRef.current) cancelAnimationFrame(previewRafRef.current);
      if (renderedVideo?.url) URL.revokeObjectURL(renderedVideo.url);
    };
  }, [renderedVideo?.url]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  // --- (a) Generate Script ---
  const handleGenerateScript = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || generatingScript) return;
    if (!isOnline) {
      setScriptError('Generating an AI script requires an internet connection. You can still build videos offline in Video Maker.');
      return;
    }
    setGeneratingScript(true);
    setScriptError(null);
    try {
      const res = await fetch('/api/studio/script', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          topic: topic.trim(),
          platform: scriptPlatform,
          durationSec,
          tone: tone.trim() || 'Clear and engaging',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        script?: ScriptPackage;
        error?: string;
      };
      if (!res.ok || !data.script) {
        throw new Error(data.error || 'Could not generate script package.');
      }
      setScriptResult(data.script);
    } catch (err) {
      setScriptError(err instanceof Error ? err.message : 'Script generation failed.');
    } finally {
      setGeneratingScript(false);
    }
  };

  const sendScriptToVideoMaker = () => {
    if (!scriptResult) return;
    const transitions: TransitionType[] = ['zoom', 'slide', 'fade', 'zoom', 'slide'];
    const mapped: VideoScene[] = scriptResult.shotList.slice(0, 12).map((shot, idx) => ({
      id: makeSafeId('scene'),
      caption: (shot.caption || `Scene ${shot.scene}`).slice(0, 90),
      subtitle: shot.shot.slice(0, 140),
      durationSec: Math.min(Math.max(shot.durationSec || 3, 1), 15),
      transition: transitions[idx % transitions.length],
    }));
    if (mapped.length > 0) {
      setScenes(mapped);
    }
    setAspectRatio(
      scriptPlatform.toLowerCase().includes('youtube') && !scriptPlatform.toLowerCase().includes('short')
        ? '16:9'
        : '9:16'
    );
    setVideoNotice('Loaded scenes from your script. Add optional photos or audio, then tap Render Video.');
    setSubTab('video');
  };

  const sendScriptToPublish = () => {
    if (!scriptResult) return;
    setPubTitle(scriptResult.title);
    setPubCaption(scriptResult.description);
    setPubTags(scriptResult.tags.join(', '));
    setPubHashtags(scriptResult.hashtags.join(' '));
    setSubTab('publish');
  };

  // --- (b) Canvas Drawing Engine ---
  const drawFrame = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    scene: VideoScene,
    sceneIdx: number,
    totalScenes: number,
    sceneProgress: number, // 0..1
    globalProgress: number // 0..1
  ) => {
    const bgDark = isUltron ? '#0B0507' : '#05080F';
    const bgMid = isUltron ? '#1A0A10' : '#0A1628';
    const accent = isUltron ? '#EF4444' : '#4FC3F7';
    const accentBright = isUltron ? '#FCA5A5' : '#81D4FA';
    const hot = isUltron ? '#FEE2E2' : '#E1F5FE';

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, bgDark);
    grad.addColorStop(0.55, bgMid);
    grad.addColorStop(1, bgDark);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle HUD grid lines
    ctx.strokeStyle = isUltron ? 'rgba(239, 68, 68, 0.08)' : 'rgba(79, 195, 247, 0.08)';
    ctx.lineWidth = 1;
    const gridStep = Math.round(width / 10);
    for (let x = 0; x < width; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Transition math (first 18% of scene)
    const transT = Math.min(1, sceneProgress / 0.18);
    const easeOut = 1 - Math.pow(1 - transT, 3);
    let alpha = 1;
    let offsetX = 0;
    let scale = 1;

    if (scene.transition === 'fade') {
      alpha = easeOut;
    } else if (scene.transition === 'slide') {
      offsetX = (1 - easeOut) * width * 0.28;
      alpha = Math.min(1, easeOut * 1.25);
    } else if (scene.transition === 'zoom') {
      scale = 1.0 + sceneProgress * 0.08;
      alpha = Math.min(1, easeOut * 1.3);
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(width / 2 + offsetX, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);

    // Optional uploaded image (cover fit)
    const cachedImg = scene.imageUrl ? imageCacheRef.current.get(scene.imageUrl) : null;
    if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
      const imgRatio = cachedImg.naturalWidth / cachedImg.naturalHeight;
      const canvasRatio = width / height;
      let drawW = width;
      let drawH = height;
      if (imgRatio > canvasRatio) {
        drawW = height * imgRatio;
      } else {
        drawH = width / imgRatio;
      }
      ctx.drawImage(cachedImg, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);

      // Dark readability scrim
      const scrim = ctx.createLinearGradient(0, height * 0.35, 0, height);
      scrim.addColorStop(0, 'rgba(5, 8, 15, 0.25)');
      scrim.addColorStop(1, 'rgba(5, 8, 15, 0.88)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, height);
    } else {
      // Procedural glowing energy knot visual if no image uploaded
      const cx = width / 2;
      const cy = height * 0.38;
      const radius = Math.min(width, height) * 0.17;
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius * 1.6);
      glow.addColorStop(0, hot);
      glow.addColorStop(0.3, accentBright);
      glow.addColorStop(0.65, isUltron ? 'rgba(239,68,68,0.18)' : 'rgba(79,195,247,0.18)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      const rot = globalProgress * Math.PI * 3;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.05, rot, rot + Math.PI * 1.3);
      ctx.stroke();
      ctx.strokeStyle = accentBright;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.28, -rot * 1.4, -rot * 1.4 + Math.PI * 1.1);
      ctx.stroke();
    }

    // Caption Glass Box
    const padX = Math.round(width * 0.08);
    const maxTextW = width - padX * 2;
    const captionSize = Math.round(width * (aspectRatio === '9:16' ? 0.072 : 0.048));
    const subSize = Math.round(width * (aspectRatio === '9:16' ? 0.036 : 0.025));

    ctx.font = `700 ${captionSize}px system-ui, -apple-system, sans-serif`;
    const capLines = wrapCanvasText(ctx, scene.caption || 'SENTINEL STUDIO', maxTextW);
    ctx.font = `400 ${subSize}px system-ui, -apple-system, sans-serif`;
    const subLines = scene.subtitle ? wrapCanvasText(ctx, scene.subtitle, maxTextW) : [];

    const textBlockY = cachedImg ? height * 0.66 : height * 0.62;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    // Main caption with crisp glow
    ctx.font = `800 ${captionSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = hot;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 16;
    capLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, textBlockY + idx * (captionSize * 1.18));
    });

    // Subtitle
    ctx.shadowBlur = 0;
    ctx.font = `500 ${subSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = '#CBD5E1';
    const subStartY = textBlockY + capLines.length * (captionSize * 1.18) + 18;
    subLines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, subStartY + idx * (subSize * 1.32));
    });

    ctx.restore();

    // HUD Corner Frame Brackets
    const m = Math.round(width * 0.045);
    const b = Math.round(width * 0.055);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(m, m + b); ctx.lineTo(m, m); ctx.lineTo(m + b, m);
    ctx.moveTo(width - m - b, m); ctx.lineTo(width - m, m); ctx.lineTo(width - m, m + b);
    ctx.moveTo(m, height - m - b); ctx.lineTo(m, height - m); ctx.lineTo(m + b, height - m);
    ctx.moveTo(width - m - b, height - m); ctx.lineTo(width - m, height - m); ctx.lineTo(width - m, height - m - b);
    ctx.stroke();

    // Scene indicator & progress bar
    ctx.font = `600 ${Math.round(width * 0.024)}px ui-monospace, monospace`;
    ctx.fillStyle = accentBright;
    ctx.textAlign = 'left';
    ctx.fillText(`SCENE ${sceneIdx + 1}/${totalScenes}`, m + 14, m + 22);

    const barY = height - m - 14;
    const barW = width - (m + 14) * 2;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(m + 14, barY, barW, 6);
    ctx.fillStyle = accent;
    ctx.fillRect(m + 14, barY, barW * Math.max(0, Math.min(1, globalProgress)), 6);
  };

  // Keep canvas painted on first scene when idle
  useEffect(() => {
    if (subTab !== 'video' || isPreviewing || isRendering) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = aspectRatio === '9:16' ? 540 : 960;
    const h = aspectRatio === '9:16' ? 960 : 540;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx || scenes.length === 0) return;

    let cancelled = false;
    (async () => {
      if (scenes[0].imageUrl && !imageCacheRef.current.has(scenes[0].imageUrl)) {
        const img = await loadHtmlImage(scenes[0].imageUrl);
        if (img && !cancelled) imageCacheRef.current.set(scenes[0].imageUrl, img);
      }
      if (!cancelled) {
        drawFrame(ctx, w, h, scenes[0], 0, scenes.length, 0.5, 0.15);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [subTab, scenes, aspectRatio, isUltron, isPreviewing, isRendering]);

  const preloadSceneImages = async () => {
    for (const s of scenes) {
      if (s.imageUrl && !imageCacheRef.current.has(s.imageUrl)) {
        const img = await loadHtmlImage(s.imageUrl);
        if (img) imageCacheRef.current.set(s.imageUrl, img);
      }
    }
  };

  const stopPreview = () => {
    if (previewRafRef.current) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    setIsPreviewing(false);
  };

  const startPreview = async () => {
    if (isRendering || scenes.length === 0) return;
    if (isPreviewing) {
      stopPreview();
      return;
    }
    await preloadSceneImages();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = aspectRatio === '9:16' ? 540 : 960;
    const h = aspectRatio === '9:16' ? 960 : 540;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setIsPreviewing(true);
    const totalMs = totalDurationSec * 1000;
    const startTs = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTs;
      if (elapsed >= totalMs) {
        stopPreview();
        return;
      }
      let acc = 0;
      let activeIdx = 0;
      let sceneElapsed = 0;
      for (let i = 0; i < scenes.length; i += 1) {
        const dur = Math.max(1, scenes[i].durationSec) * 1000;
        if (elapsed < acc + dur) {
          activeIdx = i;
          sceneElapsed = elapsed - acc;
          break;
        }
        acc += dur;
      }
      const activeDur = Math.max(1, scenes[activeIdx].durationSec) * 1000;
      drawFrame(
        ctx,
        w,
        h,
        scenes[activeIdx],
        activeIdx,
        scenes.length,
        sceneElapsed / activeDur,
        elapsed / totalMs
      );
      previewRafRef.current = requestAnimationFrame(tick);
    };

    previewRafRef.current = requestAnimationFrame(tick);
  };

  const handleRenderVideo = async () => {
    if (isRendering || scenes.length === 0) return;
    if (typeof MediaRecorder === 'undefined') {
      setVideoNotice('Your browser does not support MediaRecorder video export. Try Chrome on Android or desktop.');
      return;
    }

    stopPreview();
    await preloadSceneImages();
    const canvas = canvasRef.current;
    if (!canvas) return;

    const w = aspectRatio === '9:16' ? 720 : 1280;
    const h = aspectRatio === '9:16' ? 1280 : 720;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setIsRendering(true);
    setRenderProgress(0);
    setVideoNotice(null);
    cancelRenderRef.current = false;

    const canvasStream = canvas.captureStream(30);
    const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    let audioCtx: AudioContext | null = null;
    let audioSource: AudioBufferSourceNode | null = null;

    if (audioFile) {
      try {
        audioCtx = new AudioContext();
        const arrayBuf = await audioFile.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrayBuf);
        const dest = audioCtx.createMediaStreamDestination();
        audioSource = audioCtx.createBufferSource();
        audioSource.buffer = decoded;
        audioSource.loop = true;
        audioSource.connect(dest);
        combinedTracks.push(...dest.stream.getAudioTracks());
      } catch {
        setVideoNotice('Could not decode audio file — rendering video without audio track.');
      }
    }

    const combinedStream = new MediaStream(combinedTracks);
    const { mimeType, ext } = pickBestVideoMimeType();
    const chunks: Blob[] = [];
    const recorder = mimeType
      ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 2_500_000 })
      : new MediaRecorder(combinedStream);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
      };
    });

    recorder.start(250);
    if (audioSource) {
      try {
        audioSource.start(0);
      } catch {
        // Ignore audio start error
      }
    }

    const totalMs = totalDurationSec * 1000;
    const startTs = performance.now();

    await new Promise<void>((resolve) => {
      const renderTick = (now: number) => {
        if (cancelRenderRef.current) {
          resolve();
          return;
        }
        const elapsed = now - startTs;
        if (elapsed >= totalMs) {
          setRenderProgress(100);
          resolve();
          return;
        }
        let acc = 0;
        let activeIdx = 0;
        let sceneElapsed = 0;
        for (let i = 0; i < scenes.length; i += 1) {
          const dur = Math.max(1, scenes[i].durationSec) * 1000;
          if (elapsed < acc + dur) {
            activeIdx = i;
            sceneElapsed = elapsed - acc;
            break;
          }
          acc += dur;
        }
        const activeDur = Math.max(1, scenes[activeIdx].durationSec) * 1000;
        drawFrame(
          ctx,
          w,
          h,
          scenes[activeIdx],
          activeIdx,
          scenes.length,
          sceneElapsed / activeDur,
          elapsed / totalMs
        );
        setRenderProgress(Math.min(99, Math.round((elapsed / totalMs) * 100)));
        requestAnimationFrame(renderTick);
      };
      requestAnimationFrame(renderTick);
    });

    try {
      audioSource?.stop();
      await audioCtx?.close();
    } catch {
      // Ignore audio teardown errors
    }

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    const blob = await donePromise;

    if (!cancelRenderRef.current && blob.size > 0) {
      if (renderedVideo?.url) URL.revokeObjectURL(renderedVideo.url);
      const url = URL.createObjectURL(blob);
      const fileName = `sentinel-video-${new Date().toISOString().slice(0, 10)}.${ext}`;
      setRenderedVideo({ blob, url, mimeType: blob.type || mimeType || 'video/webm', fileName });
      setVideoNotice(`Rendered ${fileName} (${(blob.size / (1024 * 1024)).toFixed(2)} MB). Ready to download or publish.`);
    }

    setIsRendering(false);
  };

  const handleSceneImageUpload = (sceneId: string, file: File | undefined) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setScenes((prev) => prev.map((s) => (s.id === sceneId ? { ...s, imageUrl: url } : s)));
  };

  const addScene = () => {
    setScenes((prev) => [
      ...prev,
      {
        id: makeSafeId('scene'),
        caption: `SCENE ${prev.length + 1}`,
        subtitle: 'Add your next beat or caption here.',
        durationSec: 3,
        transition: 'fade',
      },
    ]);
  };

  // --- (c) External Video Provider Call ---
  const handleExternalVideoGenerate = async () => {
    if (!extPrompt.trim() || extLoading) return;
    setExtLoading(true);
    setExtResult(null);
    try {
      const res = await fetch('/api/studio/video-provider/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ prompt: extPrompt.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
        videoUrl?: string;
      };
      setExtResult({
        ok: Boolean(data.ok),
        message: data.message || data.error || 'External provider did not return a response.',
        videoUrl: data.videoUrl,
      });
    } catch {
      setExtResult({
        ok: false,
        message: 'Could not reach the server. Check your connection and try again.',
      });
    } finally {
      setExtLoading(false);
    }
  };

  // --- Step 6: Publish Assistant Actions (ALWAYS behind Approve / Reject card) ---
  const buildFullCaptionText = () => {
    const parts = [pubTitle.trim(), pubCaption.trim(), pubHashtags.trim()].filter(Boolean);
    if (aiDisclosed) {
      parts.push('(Created with AI-assisted tools)');
    }
    return parts.join('\n\n');
  };

  const triggerDownloadRenderedVideo = () => {
    if (!renderedVideo) return;
    const a = document.createElement('a');
    a.href = renderedVideo.url;
    a.download = renderedVideo.fileName;
    a.click();
  };

  const handlePrepareYouTubeConnect = async () => {
    setPublishStatus(null);
    try {
      const res = await fetch('/api/youtube/auth-url', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setPublishStatus(data.error || 'YouTube OAuth is not configured on this server.');
        return;
      }
      setYtAuthUrl(data.url);
    } catch {
      setPublishStatus('Could not request YouTube OAuth URL.');
    }
  };

  const handleDisconnectYouTube = async () => {
    try {
      const res = await fetch('/api/youtube/disconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (res.ok) {
        setYtStatus((await res.json()) as YouTubeStatus);
        setPublishStatus('Disconnected YouTube account.');
      }
    } catch {
      setPublishStatus('Failed to disconnect YouTube.');
    }
  };

  const handleConfirmPublishApproval = async (approved: boolean) => {
    const actionKind = pendingPublishApproval;
    setPendingPublishApproval(null);
    if (!actionKind) return;

    if (!approved) {
      onLogActivity({
        kind: 'publish_rejected',
        title: `Rejected publish (${PLATFORM_ANDROID_PKG[pubPlatform].label})`,
        details: pubTitle || 'Untitled post package',
        status: 'rejected',
      });
      setPublishStatus('Publish cancelled. Nothing was shared or uploaded.');
      return;
    }

    if (actionKind === 'youtube_upload') {
      if (!renderedVideo) {
        setPublishStatus('Render a video in Video Maker first before uploading to YouTube.');
        return;
      }
      setUploadingYouTube(true);
      setPublishStatus('Uploading approved video to YouTube via official API...');
      try {
        const videoBase64 = await blobToBase64(renderedVideo.blob);
        const res = await fetch('/api/youtube/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            title: pubTitle.trim() || 'SENTINEL Studio Video',
            description: buildFullCaptionText(),
            tags: pubTags
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
            privacyStatus: pubPrivacy,
            videoBase64,
            mimeType: renderedVideo.mimeType,
            approved: true,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          videoUrl?: string;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'YouTube upload failed.');
        }
        onLogActivity({
          kind: 'publish_approved',
          title: 'Uploaded to YouTube (Official API)',
          details: `${pubTitle || 'Untitled'} · ${data.videoUrl || ''}`,
          status: 'approved',
        });
        setPublishStatus(`Uploaded to YouTube! ${data.videoUrl || ''}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'YouTube upload failed.';
        onLogActivity({
          kind: 'publish_approved',
          title: 'YouTube upload error',
          details: msg,
          status: 'error',
        });
        setPublishStatus(msg);
      } finally {
        setUploadingYouTube(false);
      }
      return;
    }

    // Standard Publish: Web Share API (with file if supported), else download + copy + optional Android open_app
    const fullCaption = buildFullCaptionText();
    try {
      await navigator.clipboard.writeText(fullCaption);
    } catch {
      // Clipboard optional
    }

    let usedWebShare = false;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        if (renderedVideo) {
          const file = new File([renderedVideo.blob], renderedVideo.fileName, {
            type: renderedVideo.mimeType,
          });
          if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: pubTitle || 'SENTINEL Video',
              text: fullCaption,
              files: [file],
            });
            usedWebShare = true;
          }
        }
        if (!usedWebShare) {
          await navigator.share({
            title: pubTitle || 'SENTINEL Post',
            text: fullCaption,
          });
          usedWebShare = true;
        }
      } catch {
        // User closed share sheet or unsupported file share -> fall back cleanly
      }
    }

    if (!usedWebShare) {
      if (renderedVideo) {
        triggerDownloadRenderedVideo();
      }
      if (isAndroidNativeBridgeAvailable()) {
        executeApprovedPhoneAction('open_app', PLATFORM_ANDROID_PKG[pubPlatform].pkg);
      }
      setPublishStatus(
        `${renderedVideo ? 'Video downloaded & ' : ''}Caption copied to clipboard. Open ${
          PLATFORM_ANDROID_PKG[pubPlatform].label
        } to post.`
      );
    } else {
      setPublishStatus('Opened your device share sheet with your approved package.');
    }

    onLogActivity({
      kind: 'publish_approved',
      title: `Approved publish (${PLATFORM_ANDROID_PKG[pubPlatform].label})`,
      details: `${pubTitle || 'Post package'}${usedWebShare ? ' via Web Share' : ' (download + copy)'}`,
      status: 'approved',
    });
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-4xl mx-auto space-y-5 pb-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-white">Creator Studio</h1>
          <p className="text-sm text-slate-400">
            Write timed scripts, render free offline videos right in your browser, and publish safely with approval.
          </p>
        </div>

        {/* Sub-Tab Switcher */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl hud-glass">
          {(
            [
              { id: 'script', label: 'Script Lab', icon: Clapperboard },
              { id: 'video', label: 'Video Maker', icon: Film },
              { id: 'publish', label: 'Publish', icon: Share2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
                  active ? 'hud-accent-btn' : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* ===================== SUB-TAB 1: SCRIPT LAB ===================== */}
        {subTab === 'script' && (
          <div className="space-y-5">
            <form onSubmit={handleGenerateScript} className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Video topic or idea</label>
                <textarea
                  rows={2}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  maxLength={800}
                  placeholder="Example: 3 free Android productivity tricks nobody uses"
                  className="w-full rounded-xl bg-black/50 border border-white/12 p-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-accent)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Platform</label>
                  <select
                    value={scriptPlatform}
                    onChange={(e) => setScriptPlatform(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3 text-sm text-white"
                  >
                    <option value="YouTube Shorts">YouTube Shorts</option>
                    <option value="YouTube Long-Form">YouTube Long-Form</option>
                    <option value="Instagram Reels">Instagram Reels</option>
                    <option value="TikTok">TikTok</option>
                    <option value="X Video">X Video</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Target length (seconds)</label>
                  <input
                    type="number"
                    min={15}
                    max={600}
                    value={durationSec}
                    onChange={(e) => setDurationSec(Number(e.target.value) || 45)}
                    className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Tone</label>
                  <input
                    type="text"
                    value={tone}
                    onChange={(e) => setTone(e.target.value)}
                    maxLength={60}
                    className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white"
                  />
                </div>
              </div>

              {scriptError && (
                <div className="rounded-xl bg-red-950/70 border border-red-500/35 px-3.5 py-2.5 text-xs text-red-200">
                  {scriptError}
                </div>
              )}

              <button
                type="submit"
                disabled={generatingScript || !topic.trim()}
                className="min-h-[46px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2 disabled:opacity-40"
              >
                <Sparkles className="w-4 h-4" />
                <span>{generatingScript ? 'Generating script package...' : 'Generate full script package'}</span>
              </button>
            </form>

            {scriptResult && (
              <div className="space-y-4">
                {/* Action Handoff Bar */}
                <div className="hud-glass-elevated rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-white truncate">{scriptResult.title}</h2>
                    <p className="text-xs text-slate-400">
                      Reminder: label AI-generated content when required by your platform.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={sendScriptToVideoMaker}
                      className="min-h-[42px] px-4 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Film className="w-4 h-4" />
                      <span>Send to Video Maker</span>
                    </button>
                    <button
                      type="button"
                      onClick={sendScriptToPublish}
                      className="min-h-[42px] px-4 rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>Send to Publish</span>
                    </button>
                  </div>
                </div>

                {/* Hooks & Thumbnail Text */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="hud-glass rounded-2xl p-4 space-y-2.5">
                    <h3 className="text-sm font-semibold hud-accent-text">Hook options</h3>
                    <ul className="space-y-2 text-xs text-slate-200">
                      {scriptResult.hookOptions.map((hook, i) => (
                        <li key={i} className="rounded-lg bg-black/40 border border-white/8 p-2.5">
                          {hook}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="hud-glass rounded-2xl p-4 space-y-2.5">
                    <h3 className="text-sm font-semibold hud-accent-text">Thumbnail text ideas</h3>
                    <div className="flex flex-wrap gap-2">
                      {scriptResult.thumbnailText.map((txt, i) => (
                        <span
                          key={i}
                          className="px-3 py-1.5 rounded-lg bg-black/50 border border-[var(--hud-border)] text-xs font-bold tracking-wide text-white"
                        >
                          {txt}
                        </span>
                      ))}
                    </div>
                    <div className="pt-2 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-300">Description</span>
                        <button
                          type="button"
                          onClick={() => void copyText('desc', scriptResult.description)}
                          className="text-[11px] hud-accent-text flex items-center gap-1"
                        >
                          {copiedKey === 'desc' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedKey === 'desc' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed bg-black/35 rounded-lg p-2.5 border border-white/8">
                        {scriptResult.description}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400">
                        Tags: {scriptResult.tags.join(', ')}
                      </p>
                      <p className="text-[11px] font-mono hud-accent-text">
                        {scriptResult.hashtags.join(' ')}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Timed Script */}
                <div className="hud-glass rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold hud-accent-text">Timed script</h3>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          'script',
                          scriptResult.scriptSections
                            .map((s) => `[${s.timing}] ${s.spoken}\n(Visual: ${s.visualCue})`)
                            .join('\n\n')
                        )
                      }
                      className="text-xs hud-accent-text flex items-center gap-1"
                    >
                      {copiedKey === 'script' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'script' ? 'Copied' : 'Copy script'}</span>
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {scriptResult.scriptSections.map((sec, idx) => (
                      <div key={idx} className="rounded-xl bg-black/40 border border-white/8 p-3 space-y-1">
                        <div className="text-[11px] font-mono hud-accent-text">{sec.timing}</div>
                        <p className="text-sm text-slate-100 leading-relaxed">{sec.spoken}</p>
                        <p className="text-xs text-slate-400">Visual: {sec.visualCue}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Shot List */}
                <div className="hud-glass rounded-2xl p-4 space-y-2.5">
                  <h3 className="text-sm font-semibold hud-accent-text">Shot list</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {scriptResult.shotList.map((shot) => (
                      <div key={shot.scene} className="rounded-xl bg-black/40 border border-white/8 p-3 space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className="hud-accent-text">Scene {shot.scene}</span>
                          <span className="text-slate-400">{shot.durationSec}s</span>
                        </div>
                        <p className="text-xs font-semibold text-white">{shot.caption}</p>
                        <p className="text-xs text-slate-400">{shot.shot}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ===================== SUB-TAB 2: FREE VIDEO MAKER ===================== */}
        {subTab === 'video' && (
          <div className="space-y-5">
            {videoNotice && (
              <div className="hud-glass-elevated rounded-xl px-4 py-2.5 text-xs text-slate-200 flex items-center justify-between gap-2">
                <span>{videoNotice}</span>
                <button type="button" onClick={() => setVideoNotice(null)} className="text-slate-400 hover:text-white">
                  Dismiss
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5 items-start">
              {/* Live Canvas Preview & Export Controls */}
              <div className="hud-glass rounded-2xl p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-slate-300">
                    Offline Canvas Studio
                  </span>
                  <div className="flex items-center gap-1 bg-black/45 p-0.5 rounded-lg border border-white/10">
                    {(['9:16', '16:9'] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        disabled={isRendering}
                        onClick={() => setAspectRatio(ratio)}
                        className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold ${
                          aspectRatio === ratio ? 'hud-accent-btn' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="w-full flex items-center justify-center bg-black/60 rounded-xl overflow-hidden border border-white/10 p-2">
                  <canvas
                    ref={canvasRef}
                    className={`rounded-lg bg-black max-w-full ${
                      aspectRatio === '9:16' ? 'max-h-[340px] aspect-[9/16]' : 'w-full aspect-video'
                    }`}
                  />
                </div>

                {/* Optional Audio Track */}
                <label className="min-h-[42px] px-3 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between gap-2 text-xs text-slate-300 cursor-pointer hover:border-[var(--hud-border-strong)]">
                  <span className="flex items-center gap-2 truncate">
                    <Music className="w-4 h-4 hud-accent-text shrink-0" />
                    <span className="truncate">{audioFile ? audioFile.name : 'Add optional music / voiceover'}</span>
                  </span>
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(e) => setAudioFile(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                  {audioFile && (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.preventDefault();
                        setAudioFile(null);
                      }}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </label>

                <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
                  <span>{scenes.length} scenes</span>
                  <span>Total: {totalDurationSec}s · 100% Free</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isRendering || scenes.length === 0}
                    onClick={() => void startPreview()}
                    className="min-h-[44px] rounded-xl hud-glass hover:border-[var(--hud-border-strong)] text-xs font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-40"
                  >
                    {isPreviewing ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPreviewing ? 'Stop' : 'Preview'}</span>
                  </button>
                  {isRendering ? (
                    <button
                      type="button"
                      onClick={() => {
                        cancelRenderRef.current = true;
                      }}
                      className="min-h-[44px] rounded-xl bg-red-600/80 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Cancel ({renderProgress}%)</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={scenes.length === 0}
                      onClick={() => void handleRenderVideo()}
                      className="min-h-[44px] rounded-xl hud-accent-btn text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Render video</span>
                    </button>
                  )}
                </div>

                {renderedVideo && (
                  <div className="rounded-xl bg-black/50 border border-[var(--hud-border-strong)] p-3 space-y-2.5">
                    <video
                      src={renderedVideo.url}
                      controls
                      playsInline
                      className="w-full max-h-48 rounded-lg bg-black"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={triggerDownloadRenderedVideo}
                        className="min-h-[40px] rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubTab('publish')}
                        className="min-h-[40px] rounded-lg hud-accent-btn text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Publish</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Scenes Timeline Editor */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">Scenes</h2>
                  <button
                    type="button"
                    onClick={addScene}
                    className="min-h-[40px] px-3.5 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add scene</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {scenes.map((scene, idx) => (
                    <div key={scene.id} className="hud-glass rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono hud-accent-text">Scene {idx + 1}</span>
                        <div className="flex items-center gap-2">
                          <select
                            value={scene.transition}
                            onChange={(e) =>
                              setScenes((prev) =>
                                prev.map((s) =>
                                  s.id === scene.id
                                    ? { ...s, transition: e.target.value as TransitionType }
                                    : s
                                )
                              )
                            }
                            aria-label="Scene transition"
                            className="min-h-[36px] rounded-lg bg-black/50 border border-white/12 px-2 text-xs text-slate-200"
                          >
                            <option value="fade">Fade</option>
                            <option value="slide">Slide</option>
                            <option value="zoom">Zoom</option>
                            <option value="cut">Cut</option>
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={15}
                            value={scene.durationSec}
                            onChange={(e) =>
                              setScenes((prev) =>
                                prev.map((s) =>
                                  s.id === scene.id
                                    ? { ...s, durationSec: Math.min(15, Math.max(1, Number(e.target.value) || 2)) }
                                    : s
                                )
                              )
                            }
                            aria-label="Scene duration in seconds"
                            className="w-16 min-h-[36px] rounded-lg bg-black/50 border border-white/12 px-2 text-xs font-mono text-white text-center"
                          />
                          <span className="text-xs text-slate-400">s</span>
                          {scenes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setScenes((prev) => prev.filter((s) => s.id !== scene.id))}
                              aria-label="Remove scene"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-400"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <input
                        type="text"
                        value={scene.caption}
                        onChange={(e) =>
                          setScenes((prev) =>
                            prev.map((s) => (s.id === scene.id ? { ...s, caption: e.target.value } : s))
                          )
                        }
                        maxLength={90}
                        placeholder="Main headline caption"
                        className="w-full min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-sm font-semibold text-white"
                      />
                      <input
                        type="text"
                        value={scene.subtitle}
                        onChange={(e) =>
                          setScenes((prev) =>
                            prev.map((s) => (s.id === scene.id ? { ...s, subtitle: e.target.value } : s))
                          )
                        }
                        maxLength={140}
                        placeholder="Supporting subtitle (optional)"
                        className="w-full min-h-[40px] rounded-xl bg-black/40 border border-white/10 px-3 text-xs text-slate-200"
                      />

                      <div className="flex items-center justify-between gap-2">
                        <label className="min-h-[38px] px-3 rounded-lg bg-white/6 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer">
                          <ImageIcon className="w-3.5 h-3.5 hud-accent-text" />
                          <span>{scene.imageUrl ? 'Replace image' : 'Add background photo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleSceneImageUpload(scene.id, e.target.files?.[0])}
                            className="hidden"
                          />
                        </label>
                        {scene.imageUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setScenes((prev) =>
                                prev.map((s) => (s.id === scene.id ? { ...s, imageUrl: undefined } : s))
                              )
                            }
                            className="text-xs text-slate-400 hover:text-red-300"
                          >
                            Remove photo
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Optional External Video Provider Slot (Step 5c) */}
                <div className="hud-glass rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Wand2 className="w-4 h-4 hud-accent-text" />
                      <h3 className="text-sm font-semibold text-white">External AI video API (optional)</h3>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenVideoSettings}
                      className="text-xs hud-accent-text hover:underline"
                    >
                      {videoProvider.configured ? 'Configure' : 'Set up in Settings'}
                    </button>
                  </div>

                  {!videoProvider.configured ? (
                    <p className="text-xs text-slate-400">
                      Disabled by default. You can optionally connect your own free-tier or self-hosted text-to-video API in Settings &gt; Video API.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      <p className="text-xs text-slate-300">
                        Active provider: <span className="font-semibold text-white">{videoProvider.name}</span> ({videoProvider.model})
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={extPrompt}
                          onChange={(e) => setExtPrompt(e.target.value)}
                          placeholder="Describe a short video clip to request..."
                          className="flex-1 min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={extLoading || !extPrompt.trim()}
                          onClick={() => void handleExternalVideoGenerate()}
                          className="min-h-[42px] px-4 rounded-xl hud-accent-btn text-xs font-semibold disabled:opacity-40"
                        >
                          {extLoading ? 'Sending...' : 'Generate'}
                        </button>
                      </div>
                      {extResult && (
                        <div
                          className={`rounded-xl px-3 py-2 text-xs ${
                            extResult.ok
                              ? 'bg-black/45 border border-[var(--hud-border-strong)] text-slate-100'
                              : 'bg-red-950/60 border border-red-500/35 text-red-200'
                          }`}
                        >
                          <p>{extResult.message}</p>
                          {extResult.videoUrl && (
                            <a
                              href={extResult.videoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 hud-accent-text underline mt-1"
                            >
                              <span>Open generated clip</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===================== SUB-TAB 3: PUBLISH ASSISTANT (STEP 6) ===================== */}
        {subTab === 'publish' && (
          <div className="space-y-5">
            <div className="hud-glass rounded-xl px-4 py-3 text-xs text-slate-300 flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 hud-accent-text shrink-0" />
              <span>
                Every share or upload requires your explicit Approve click. SENTINEL never asks for website passwords and never auto-clicks inside other apps.
              </span>
            </div>

            {publishStatus && (
              <div className="hud-glass-elevated rounded-xl px-4 py-3 text-xs text-slate-100 flex items-center justify-between gap-2">
                <span>{publishStatus}</span>
                <button
                  type="button"
                  onClick={() => setPublishStatus(null)}
                  className="text-slate-400 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Platform Picker */}
            <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['youtube', 'instagram', 'tiktok', 'x'] as const).map((plat) => (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => setPubPlatform(plat)}
                    className={`min-h-[44px] rounded-xl text-xs font-semibold border transition-all ${
                      pubPlatform === plat
                        ? 'hud-accent-btn'
                        : 'border-white/10 bg-black/35 text-slate-300 hover:text-white'
                    }`}
                  >
                    {PLATFORM_ANDROID_PKG[plat].label}
                  </button>
                ))}
              </div>

              {/* Post Package Fields */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Title / headline</label>
                  <input
                    type="text"
                    value={pubTitle}
                    onChange={(e) => setPubTitle(e.target.value)}
                    placeholder="Video or post title"
                    className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3.5 text-sm text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Caption / description</label>
                  <textarea
                    rows={4}
                    value={pubCaption}
                    onChange={(e) => setPubCaption(e.target.value)}
                    placeholder="Write your caption or load one from Script Lab"
                    className="w-full rounded-xl bg-black/50 border border-white/12 p-3.5 text-sm text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Tags (comma-separated)</label>
                    <input
                      type="text"
                      value={pubTags}
                      onChange={(e) => setPubTags(e.target.value)}
                      placeholder="productivity, android, ai"
                      className="w-full min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Hashtags</label>
                    <input
                      type="text"
                      value={pubHashtags}
                      onChange={(e) => setPubHashtags(e.target.value)}
                      placeholder="#shorts #creator #sentinel"
                      className="w-full min-h-[42px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-white"
                    />
                  </div>
                </div>

                {/* AI-Content Disclosure Reminder */}
                <label className="flex items-start gap-2.5 rounded-xl bg-black/35 border border-white/10 p-3 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiDisclosed}
                    onChange={(e) => setAiDisclosed(e.target.checked)}
                    className="mt-0.5 accent-[var(--hud-accent)]"
                  />
                  <span>
                    Include AI-assisted content disclosure note in caption (recommended so you stay compliant with YouTube, Instagram, and TikTok AI labels).
                  </span>
                </label>

                <div className="text-xs text-slate-400">
                  Attached video:{' '}
                  {renderedVideo ? (
                    <span className="hud-accent-text font-mono">
                      {renderedVideo.fileName} ({(renderedVideo.blob.size / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                  ) : (
                    <span>None yet (optional — render one in Video Maker)</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setPendingPublishApproval('share')}
                    className="min-h-[46px] px-5 rounded-xl hud-accent-btn text-sm font-semibold flex items-center gap-2"
                  >
                    <Send className="w-4 h-4" />
                    <span>Prepare share / export</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText('pubfull', buildFullCaptionText())}
                    className="min-h-[46px] px-4 rounded-xl hud-glass text-xs font-semibold text-slate-200 flex items-center gap-1.5"
                  >
                    {copiedKey === 'pubfull' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedKey === 'pubfull' ? 'Caption copied' : 'Copy caption'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Optional Official YouTube OAuth Upload Card */}
            {pubPlatform === 'youtube' && (
              <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Youtube className="w-5 h-5 hud-accent-text" />
                    <h3 className="text-sm font-semibold text-white">Optional direct YouTube upload (Official OAuth)</h3>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    {ytStatus.connected ? 'Connected' : ytStatus.oauthConfigured ? 'Ready' : 'Not configured'}
                  </span>
                </div>

                {!ytStatus.oauthConfigured ? (
                  <p className="text-xs text-slate-400 leading-relaxed">
                    To enable official YouTube Data API uploads, add <span className="font-mono text-slate-200">YOUTUBE_CLIENT_ID</span> and{' '}
                    <span className="font-mono text-slate-200">YOUTUBE_CLIENT_SECRET</span> in your server Secrets. Until then, use &ldquo;Prepare share / export&rdquo; above — it is 100% free and works immediately.
                  </p>
                ) : !ytStatus.connected ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-slate-300">
                      Connect your YouTube channel using Google&apos;s official OAuth consent screen. SENTINEL never sees your Google password.
                    </p>
                    {!ytAuthUrl ? (
                      <button
                        type="button"
                        onClick={() => void handlePrepareYouTubeConnect()}
                        className="min-h-[44px] px-4 rounded-xl bg-white text-slate-950 hover:bg-slate-200 text-xs font-semibold flex items-center gap-2"
                      >
                        <Youtube className="w-4 h-4" />
                        <span>Connect YouTube (Official OAuth)</span>
                      </button>
                    ) : (
                      <a
                        href={ytAuthUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl hud-accent-btn text-xs font-semibold"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Continue to Google OAuth consent</span>
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-200">
                        Connected channel: <strong className="text-white">{ytStatus.channelTitle || 'YouTube Channel'}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDisconnectYouTube()}
                        className="text-slate-400 hover:text-red-300"
                      >
                        Disconnect
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <select
                        value={pubPrivacy}
                        onChange={(e) => setPubPrivacy(e.target.value as 'private' | 'unlisted' | 'public')}
                        aria-label="YouTube privacy"
                        className="min-h-[44px] rounded-xl bg-black/50 border border-white/12 px-3 text-xs text-white"
                      >
                        <option value="private">Private (safest)</option>
                        <option value="unlisted">Unlisted</option>
                        <option value="public">Public</option>
                      </select>
                      <button
                        type="button"
                        disabled={!renderedVideo || uploadingYouTube}
                        onClick={() => setPendingPublishApproval('youtube_upload')}
                        className="min-h-[44px] px-4 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-2 disabled:opacity-40"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{uploadingYouTube ? 'Uploading...' : 'Upload rendered video to YouTube'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Mandatory Approve / Reject Gate Card */}
            {pendingPublishApproval && (
              <div className="hud-glass-elevated rounded-2xl p-4 sm:p-5 border-[var(--hud-border-strong)] space-y-3">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-5 h-5 hud-accent-text shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-white">
                      Approval required before publishing
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {pendingPublishApproval === 'youtube_upload'
                        ? `Upload "${pubTitle || 'SENTINEL Studio Video'}" to YouTube (${pubPrivacy}) using your connected OAuth token?`
                        : `Share your ${PLATFORM_ANDROID_PKG[pubPlatform].label} post package (${
                            renderedVideo ? renderedVideo.fileName : 'caption only'
                          }) via your device share sheet or download + copy?`}
                    </p>
                    <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Decision will be recorded in Settings &gt; Activity.</span>
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleConfirmPublishApproval(true)}
                    className="min-h-[44px] px-5 rounded-xl hud-accent-btn text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmPublishApproval(false)}
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
                  >
                    <X className="w-4 h-4" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
