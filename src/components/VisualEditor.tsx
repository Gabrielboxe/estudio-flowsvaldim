import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Copy,
  Download,
  Film,
  FolderOpen,
  Layers,
  Magnet,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  Scissors,
  SkipBack,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import type {
  CaptionItem,
  CaptionStylePreset,
  MediaAsset,
  ScriptDocument,
  StudioSettings,
  TimelineClip,
  VideoProject,
} from '../types/studio';
import { drawCaptionOnCanvas, renderCaptionOverlayPng } from '../services/captionRenderer';
import { createDemoSceneCardPng } from '../services/demoMediaGenerator';
import { openPortableFolder } from '../services/portableBridge';

interface VisualEditorProps {
  project: VideoProject;
  activeScript?: ScriptDocument;
  settings: StudioSettings;
  onUpdateProject: (next: VideoProject) => void;
  onSyncCaptionsFromScript: () => void;
  onNotify: (msg: string) => void;
}

type SelectionTarget =
  | { kind: 'clip'; id: string }
  | { kind: 'caption'; id: string }
  | null;

interface DragInteraction {
  itemKind: 'clip' | 'caption';
  id: string;
  mode: 'move' | 'trim-left' | 'trim-right';
  initialX: number;
  origStart: number;
  origDuration: number;
  origTrimStart: number;
  maxSourceDuration: number;
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export const VisualEditor: React.FC<VisualEditorProps> = ({
  project,
  activeScript,
  settings,
  onUpdateProject,
  onSyncCaptionsFromScript,
  onNotify,
}) => {
  const [binTab, setBinTab] = useState<'media' | 'captions' | 'cards'>('media');
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [pxPerSec, setPxPerSec] = useState(54);
  const [selection, setSelection] = useState<SelectionTarget>(null);

  // Scene card quick creator state
  const [cardTitle, setCardTitle] = useState('Ponto Principal');
  const [cardSub, setCardSub] = useState('Explicação simples e visual');
  const [cardBadge, setCardBadge] = useState('Destaque');
  const [cardColor, setCardColor] = useState('#f05a30');

  // Export modal state
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportQuality, setExportQuality] = useState<'1080p' | '720p'>('1080p');
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [lastExportedPath, setLastExportedPath] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const browserFileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaElementsRef = useRef<Map<string, HTMLVideoElement | HTMLAudioElement | HTMLImageElement>>(
    new Map()
  );
  const dragRef = useRef<DragInteraction | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const playLastTsRef = useRef<number>(0);

  const projectRef = useRef(project);
  projectRef.current = project;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  const totalDuration = useMemo(() => {
    let maxEnd = 8;
    for (const c of project.clips) {
      if (c.startTime + c.duration > maxEnd) maxEnd = c.startTime + c.duration;
    }
    for (const cap of project.captions) {
      if (cap.startTime + cap.duration > maxEnd) maxEnd = cap.startTime + cap.duration;
    }
    return Math.ceil(maxEnd + 1);
  }, [project.clips, project.captions]);

  const patchProject = useCallback(
    (patch: Partial<VideoProject>) => {
      onUpdateProject({
        ...projectRef.current,
        ...patch,
        updatedAt: new Date().toISOString(),
      });
    },
    [onUpdateProject]
  );

  // Manage hidden HTMLVideoElement / HTMLAudioElement / HTMLImageElement pool per timeline clip
  useEffect(() => {
    const map = mediaElementsRef.current;
    const activeClipIds = new Set(project.clips.map((c) => c.id));

    // Cleanup removed clips
    for (const [clipId, el] of map.entries()) {
      if (!activeClipIds.has(clipId)) {
        if (el instanceof HTMLMediaElement) {
          el.pause();
          el.src = '';
        }
        map.delete(clipId);
      }
    }

    // Create elements for new clips
    for (const clip of project.clips) {
      const asset = project.assets.find((a) => a.id === clip.assetId);
      if (!asset) continue;

      const existing = map.get(clip.id);
      if (!existing) {
        if (clip.kind === 'image') {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            renderMonitorFrame(currentTimeRef.current, false);
          };
          img.src = asset.mediaUrl;
          map.set(clip.id, img);
        } else if (clip.kind === 'video') {
          const vid = document.createElement('video');
          vid.crossOrigin = 'anonymous';
          vid.preload = 'auto';
          vid.playsInline = true;
          vid.onloadeddata = () => {
            renderMonitorFrame(currentTimeRef.current, false);
          };
          vid.src = asset.mediaUrl;
          map.set(clip.id, vid);
        } else {
          const aud = document.createElement('audio');
          aud.crossOrigin = 'anonymous';
          aud.preload = 'auto';
          aud.src = asset.mediaUrl;
          map.set(clip.id, aud);
        }
      }
    }
  }, [project.clips, project.assets]);

  // Pause all media elements on unmount
  useEffect(() => {
    const map = mediaElementsRef.current;
    return () => {
      for (const el of map.values()) {
        if (el instanceof HTMLMediaElement) {
          el.pause();
        }
      }
    };
  }, []);

  // Compute envelope gain (volume * fadeIn * fadeOut)
  const computeClipGain = (clip: TimelineClip, localOffsetSec: number): number => {
    if (clip.muted) return 0;
    let factor = 1;
    if (clip.fadeIn > 0.02 && localOffsetSec < clip.fadeIn) {
      factor *= Math.max(0, localOffsetSec / clip.fadeIn);
    }
    const remaining = clip.duration - localOffsetSec;
    if (clip.fadeOut > 0.02 && remaining < clip.fadeOut) {
      factor *= Math.max(0, remaining / clip.fadeOut);
    }
    return Math.min(1, Math.max(0, clip.volume * factor));
  };

  // Sync HTMLMediaElements and draw monitor Canvas frame
  const renderMonitorFrame = useCallback(
    (timeSec: number, playing: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const isVertical = project.aspectRatio === '9:16';
      const targetW = isVertical ? 540 : 960;
      const targetH = isVertical ? 960 : 540;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      // Clear studio canvas
      ctx.fillStyle = '#0b0d12';
      ctx.fillRect(0, 0, targetW, targetH);

      const map = mediaElementsRef.current;

      // Sync all clips
      const activeVideoClips: Array<{
        clip: TimelineClip;
        el: HTMLVideoElement | HTMLImageElement;
        opacity: number;
      }> = [];

      for (const clip of project.clips) {
        const el = map.get(clip.id);
        if (!el) continue;

        const inRange = timeSec >= clip.startTime && timeSec < clip.startTime + clip.duration;
        const localTime = timeSec - clip.startTime;
        const mediaTargetTime = clip.trimStart + localTime * (clip.speed || 1);

        if (el instanceof HTMLMediaElement) {
          if (inRange) {
            el.playbackRate = clip.speed || 1;
            el.volume = computeClipGain(clip, localTime);
            el.muted = clip.muted;

            const drift = Math.abs(el.currentTime - mediaTargetTime);
            if (!playing) {
              if ( !el.paused ) el.pause();
              if (drift > 0.06 && Number.isFinite(mediaTargetTime)) {
                try {
                  el.currentTime = mediaTargetTime;
                } catch {}
              }
            } else {
              if (drift > 0.28 && Number.isFinite(mediaTargetTime)) {
                try {
                  el.currentTime = mediaTargetTime;
                } catch {}
              }
              if (el.paused) {
                el.play().catch(() => {});
              }
            }
          } else {
            if (!el.paused) el.pause();
          }
        }

        if (inRange && clip.trackType === 'video' && (el instanceof HTMLVideoElement || el instanceof HTMLImageElement)) {
          let opacity = 1;
          if (playing || localTime > 0.01) {
            if (clip.fadeIn > 0.02 && localTime < clip.fadeIn) {
              opacity *= Math.max(0.05, localTime / clip.fadeIn);
            }
            const rem = clip.duration - localTime;
            if (clip.fadeOut > 0.02 && rem < clip.fadeOut) {
              opacity *= Math.max(0, rem / clip.fadeOut);
            }
          }
          activeVideoClips.push({ clip, el, opacity });
        }
      }

      // Draw active video/image layers
      if (activeVideoClips.length === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Nenhum vídeo ou cena neste ponto da timeline', targetW / 2, targetH / 2);
      } else {
        for (const { el, opacity } of activeVideoClips) {
          const srcW =
            el instanceof HTMLVideoElement ? el.videoWidth || targetW : el.naturalWidth || targetW;
          const srcH =
            el instanceof HTMLVideoElement ? el.videoHeight || targetH : el.naturalHeight || targetH;
          if (srcW > 0 && srcH > 0) {
            const scale = Math.min(targetW / srcW, targetH / srcH);
            const drawW = srcW * scale;
            const drawH = srcH * scale;
            const drawX = (targetW - drawW) / 2;
            const drawY = (targetH - drawH) / 2;
            ctx.save();
            ctx.globalAlpha = opacity;
            try {
              ctx.drawImage(el, drawX, drawY, drawW, drawH);
            } catch {}
            ctx.restore();
          }
        }
      }

      // Draw active captions on top
      for (const cap of project.captions) {
        if (timeSec >= cap.startTime && timeSec < cap.startTime + cap.duration) {
          drawCaptionOnCanvas(ctx, cap, targetW, targetH);
        }
      }
    },
    [project.aspectRatio, project.clips, project.captions]
  );

  // Playback RAF loop
  useEffect(() => {
    if (!isPlaying) {
      renderMonitorFrame(currentTime, false);
      return;
    }

    let rafId = 0;
    playLastTsRef.current = performance.now();

    const loop = (now: number) => {
      const dt = (now - playLastTsRef.current) / 1000;
      playLastTsRef.current = now;

      const nextTime = currentTimeRef.current + dt;
      if (nextTime >= totalDuration) {
        setIsPlaying(false);
        setCurrentTime(0);
        currentTimeRef.current = 0;
        renderMonitorFrame(0, false);
        return;
      }

      currentTimeRef.current = nextTime;
      setCurrentTime(nextTime);
      renderMonitorFrame(nextTime, true);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration, renderMonitorFrame]);

  // Re-render canvas when paused and currentTime or project changes
  useEffect(() => {
    if (!isPlaying) {
      renderMonitorFrame(currentTime, false);
    }
  }, [currentTime, isPlaying, renderMonitorFrame]);

  // ==================== TIMELINE ACTIONS ====================
  const handleSplitAtPlayhead = useCallback(() => {
    const t = currentTimeRef.current;
    const proj = projectRef.current;

    // 1. Check if selected item spans playhead
    if (selection?.kind === 'clip') {
      const clip = proj.clips.find((c) => c.id === selection.id);
      if (clip && t > clip.startTime + 0.15 && t < clip.startTime + clip.duration - 0.15) {
        const leftDur = t - clip.startTime;
        const rightDur = clip.duration - leftDur;
        const leftClip: TimelineClip = { ...clip, duration: leftDur, fadeOut: 0 };
        const rightClip: TimelineClip = {
          ...clip,
          id: `clip-${Date.now()}`,
          startTime: t,
          duration: rightDur,
          trimStart: clip.trimStart + leftDur * (clip.speed || 1),
          fadeIn: 0,
        };
        patchProject({
          clips: proj.clips.flatMap((c) => (c.id === clip.id ? [leftClip, rightClip] : [c])),
        });
        setSelection({ kind: 'clip', id: rightClip.id });
        onNotify('Clipe dividido na posição da agulha!');
        return;
      }
    }

    if (selection?.kind === 'caption') {
      const cap = proj.captions.find((c) => c.id === selection.id);
      if (cap && t > cap.startTime + 0.15 && t < cap.startTime + cap.duration - 0.15) {
        const leftDur = t - cap.startTime;
        const rightCap: CaptionItem = {
          ...cap,
          id: `cap-${Date.now()}`,
          startTime: t,
          duration: cap.duration - leftDur,
        };
        patchProject({
          captions: proj.captions.flatMap((c) =>
            c.id === cap.id ? [{ ...cap, duration: leftDur }, rightCap] : [c]
          ),
        });
        setSelection({ kind: 'caption', id: rightCap.id });
        onNotify('Legenda dividida na agulha!');
        return;
      }
    }

    // 2. Otherwise split the topmost video/voice/music clip under playhead
    const candidate = proj.clips.find(
      (c) => t > c.startTime + 0.15 && t < c.startTime + c.duration - 0.15
    );
    if (candidate) {
      const leftDur = t - candidate.startTime;
      const rightClip: TimelineClip = {
        ...candidate,
        id: `clip-${Date.now()}`,
        startTime: t,
        duration: candidate.duration - leftDur,
        trimStart: candidate.trimStart + leftDur * (candidate.speed || 1),
        fadeIn: 0,
      };
      patchProject({
        clips: proj.clips.flatMap((c) =>
          c.id === candidate.id ? [{ ...candidate, duration: leftDur, fadeOut: 0 }, rightClip] : [c]
        ),
      });
      setSelection({ kind: 'clip', id: rightClip.id });
      onNotify(`"${candidate.name}" dividido em duas partes!`);
    } else {
      onNotify('Posicione a agulha vermelha sobre um clipe ou legenda para dividir.');
    }
  }, [selection, patchProject, onNotify]);

  const handleDeleteSelected = useCallback(() => {
    if (!selection) return;
    const proj = projectRef.current;
    if (selection.kind === 'clip') {
      patchProject({ clips: proj.clips.filter((c) => c.id !== selection.id) });
    } else {
      patchProject({ captions: proj.captions.filter((c) => c.id !== selection.id) });
    }
    setSelection(null);
    onNotify('Item removido da timeline.');
  }, [selection, patchProject, onNotify]);

  // Global keyboard shortcuts (Space = Play/Pause, S = Split, Delete = Remove)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection) {
          e.preventDefault();
          handleDeleteSelected();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSplitAtPlayhead, handleDeleteSelected, selection]);

  // Pointer drag & trim handlers on timeline
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const deltaSec = (e.clientX - drag.initialX) / pxPerSec;
      const proj = projectRef.current;

      if (drag.itemKind === 'clip') {
        const updatedClips = proj.clips.map((c) => {
          if (c.id !== drag.id) return c;

          if (drag.mode === 'move') {
            let nextStart = Math.max(0, drag.origStart + deltaSec);
            // Magnetic snap to 0 or playhead
            if (Math.abs(nextStart) < 0.12) nextStart = 0;
            if (Math.abs(nextStart - currentTimeRef.current) < 0.12) {
              nextStart = currentTimeRef.current;
            }
            return { ...c, startTime: Number(nextStart.toFixed(2)) };
          }

          if (drag.mode === 'trim-left') {
            const maxShiftRight = drag.origDuration - 0.3;
            const maxShiftLeft = c.kind === 'image' ? drag.origStart : Math.min(drag.origStart, drag.origTrimStart / (c.speed || 1));
            const clamped = Math.max(-maxShiftLeft, Math.min(maxShiftRight, deltaSec));
            return {
              ...c,
              startTime: Number((drag.origStart + clamped).toFixed(2)),
              duration: Number((drag.origDuration - clamped).toFixed(2)),
              trimStart:
                c.kind === 'image'
                  ? 0
                  : Number(Math.max(0, drag.origTrimStart + clamped * (c.speed || 1)).toFixed(2)),
            };
          }

          // trim-right
          const maxAvail =
            c.kind === 'image'
              ? 120
              : Math.max(0.3, (drag.maxSourceDuration - drag.origTrimStart) / (c.speed || 1));
          const nextDur = Math.max(0.3, Math.min(maxAvail, drag.origDuration + deltaSec));
          return { ...c, duration: Number(nextDur.toFixed(2)) };
        });
        onUpdateProject({ ...proj, clips: updatedClips });
      } else {
        const updatedCaps = proj.captions.map((cap) => {
          if (cap.id !== drag.id) return cap;
          if (drag.mode === 'move') {
            const nextStart = Math.max(0, drag.origStart + deltaSec);
            return { ...cap, startTime: Number(nextStart.toFixed(2)) };
          }
          if (drag.mode === 'trim-left') {
            const clamped = Math.max(-drag.origStart, Math.min(drag.origDuration - 0.4, deltaSec));
            return {
              ...cap,
              startTime: Number((drag.origStart + clamped).toFixed(2)),
              duration: Number((drag.origDuration - clamped).toFixed(2)),
            };
          }
          const nextDur = Math.max(0.4, drag.origDuration + deltaSec);
          return { ...cap, duration: Number(nextDur.toFixed(2)) };
        });
        onUpdateProject({ ...proj, captions: updatedCaps });
      }
    };

    const onMouseUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [pxPerSec, onUpdateProject]);

  // ==================== MEDIA IMPORT & ADD TO TIMELINE ====================
  const addAssetToTimeline = (
    asset: MediaAsset,
    preferredTrack?: 'video' | 'voice' | 'music',
    existingAssetsList?: MediaAsset[]
  ) => {
    const proj = projectRef.current;
    const assetsList = existingAssetsList || proj.assets;
    const trackType: 'video' | 'voice' | 'music' =
      preferredTrack ||
      (asset.kind === 'audio'
        ? asset.sourceTag === 'gravacao'
          ? 'voice'
          : 'music'
        : 'video');

    const trackClips = proj.clips.filter((c) => c.trackType === trackType);
    const trackEnd = trackClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);

    const newClip: TimelineClip = {
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      assetId: asset.id,
      trackType,
      name: asset.name,
      kind: asset.kind,
      startTime: Number(trackEnd.toFixed(2)),
      duration: Number((asset.kind === 'image' ? 5 : asset.duration).toFixed(2)),
      trimStart: 0,
      sourceDuration: asset.kind === 'image' ? 120 : asset.duration,
      volume: trackType === 'music' ? 0.25 : 1,
      muted: false,
      fadeIn: trackType === 'music' ? 0.6 : 0.1,
      fadeOut: trackType === 'music' ? 1.0 : 0.1,
      speed: 1,
    };

    patchProject({
      assets: assetsList,
      clips: [...proj.clips, newClip],
    });
    setSelection({ kind: 'clip', id: newClip.id });
    onNotify(`"${asset.name}" adicionado na faixa de ${trackType === 'video' ? 'Vídeo' : trackType === 'voice' ? 'Narração' : 'Música'}!`);
  };

  const handleImportClick = async () => {
    if (window.studioDesktop) {
      const picked = await window.studioDesktop.pickMediaFiles({
        kind: 'all',
        copyToPortable: settings.copyMediaToPortableFolder,
      });
      if (!picked.length) return;

      const newAssets: MediaAsset[] = picked.map((item) => ({
        id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: item.name,
        filePath: item.filePath,
        mediaUrl: item.mediaUrl,
        kind: item.kind,
        duration: item.duration,
        hasAudio: item.hasAudio,
        width: item.width,
        height: item.height,
        sourceTag: 'importado',
      }));

      const nextAssets = [...projectRef.current.assets, ...newAssets];
      patchProject({ assets: nextAssets });
      // Auto-place first imported item onto timeline for frictionless UX
      addAssetToTimeline(newAssets[0], undefined, nextAssets);
      return;
    }

    browserFileInputRef.current?.click();
  };

  const handleBrowserFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const added: MediaAsset[] = [];
    for (const f of files) {
      const url = URL.createObjectURL(f);
      const isImg = f.type.startsWith('image/');
      const isAud = f.type.startsWith('audio/');
      let dur = isImg ? 5 : 8;

      if (!isImg) {
        dur = await new Promise<number>((resolve) => {
          const media = document.createElement(isAud ? 'audio' : 'video');
          media.preload = 'metadata';
          media.onloadedmetadata = () =>
            resolve(Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 8);
          media.onerror = () => resolve(8);
          media.src = url;
        });
      }

      added.push({
        id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: f.name,
        mediaUrl: url,
        kind: isImg ? 'image' : isAud ? 'audio' : 'video',
        duration: dur,
        hasAudio: !isImg,
        sourceTag: 'importado',
      });
    }

    const nextAssets = [...projectRef.current.assets, ...added];
    patchProject({ assets: nextAssets });
    addAssetToTimeline(added[0], undefined, nextAssets);
    e.target.value = '';
  };

  const handleCreateVisualCard = async () => {
    const pngDataUrl = createDemoSceneCardPng(cardTitle, cardSub, cardColor, cardBadge);
    let filePath: string | undefined;
    let mediaUrl = pngDataUrl;

    if (window.studioDesktop) {
      try {
        const saved = await window.studioDesktop.saveGeneratedFile({
          base64Data: pngDataUrl.replace(/^data:image\/png;base64,/, ''),
          fileName: `Cartela-${cardTitle.slice(0, 18)}.png`,
          kind: 'image',
        });
        filePath = saved.filePath;
        mediaUrl = saved.mediaUrl;
      } catch {}
    }

    const newAsset: MediaAsset = {
      id: `asset-card-${Date.now()}`,
      name: `Cartela: ${cardTitle.slice(0, 20)}`,
      filePath,
      mediaUrl,
      kind: 'image',
      duration: 5,
      hasAudio: false,
      sourceTag: 'demo',
    };

    const nextAssets = [...project.assets, newAsset];
    addAssetToTimeline(newAsset, 'video', nextAssets);
  };

  const handleAddCaptionAtPlayhead = () => {
    const newCap: CaptionItem = {
      id: `cap-${Date.now()}`,
      text: 'Novo texto ou legenda na tela',
      startTime: Number(currentTime.toFixed(2)),
      duration: 3.5,
      preset: 'cinema-box',
      positionY: 'bottom',
      fontSize: 48,
      textColor: '#ffffff',
      accentColor: '#f05a30',
    };
    patchProject({ captions: [...project.captions, newCap] });
    setSelection({ kind: 'caption', id: newCap.id });
    onNotify('Legenda adicionada na posição da agulha!');
  };

  const handleCloseVideoGaps = () => {
    const vids = project.clips
      .filter((c) => c.trackType === 'video')
      .sort((a, b) => a.startTime - b.startTime);
    const others = project.clips.filter((c) => c.trackType !== 'video');

    let cursor = 0;
    const packed = vids.map((v) => {
      const next = { ...v, startTime: Number(cursor.toFixed(2)) };
      cursor += v.duration;
      return next;
    });

    patchProject({ clips: [...packed, ...others] });
    onNotify('Clipes de vídeo alinhados em sequência sem espaços vazios!');
  };

  const handleSmartMusicDuck = () => {
    const updated = project.clips.map((c) =>
      c.trackType === 'music'
        ? { ...c, volume: 0.2, fadeIn: Math.max(0.6, c.fadeIn), fadeOut: Math.max(1.2, c.fadeOut) }
        : c
    );
    patchProject({ clips: updated });
    onNotify('Música de fundo ajustada para 20% com entrada e saída suaves!');
  };

  // ==================== EXPORT VIDEO ====================
  const handleRunExport = async () => {
    const isVert = project.aspectRatio === '9:16';
    const outW =
      exportQuality === '1080p' ? (isVert ? 1080 : 1920) : isVert ? 720 : 1280;
    const outH =
      exportQuality === '1080p' ? (isVert ? 1920 : 1080) : isVert ? 1280 : 720;

    // 1. Native Windows Portable Desktop MP4 Export via bundled FFmpeg
    if (window.studioDesktop) {
      const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'video';
      const targetPath = await window.studioDesktop.pickExportPath(`${slug}-${exportQuality}.mp4`);
      if (!targetPath) return;

      setIsExporting(true);
      setExportProgress(2);
      setLastExportedPath(null);

      const unsub = window.studioDesktop.onExportProgress((pct) => {
        setExportProgress(pct);
      });

      try {
        const videoClipsPayload = project.clips
          .filter((c) => c.trackType === 'video')
          .map((c) => {
            const asset = project.assets.find((a) => a.id === c.assetId);
            return {
              filePath: asset?.filePath,
              kind: c.kind,
              startTime: c.startTime,
              duration: c.duration,
              trimStart: c.trimStart,
              volume: c.volume,
              fadeIn: c.fadeIn,
              fadeOut: c.fadeOut,
              muted: c.muted,
              speed: c.speed,
            };
          });

        const audioClipsPayload = project.clips
          .filter((c) => c.trackType === 'voice' || c.trackType === 'music')
          .map((c) => {
            const asset = project.assets.find((a) => a.id === c.assetId);
            return {
              filePath: asset?.filePath,
              trackType: c.trackType,
              startTime: c.startTime,
              duration: c.duration,
              trimStart: c.trimStart,
              volume: c.volume,
              fadeIn: c.fadeIn,
              fadeOut: c.fadeOut,
              muted: c.muted,
              speed: c.speed,
            };
          });

        const captionOverlays = project.captions.map((cap) => ({
          pngDataUrl: renderCaptionOverlayPng(cap, outW, outH),
          startTime: cap.startTime,
          duration: cap.duration,
        }));

        const contentEnd = Math.max(
          1,
          ...project.clips.map((c) => c.startTime + c.duration),
          ...project.captions.map((c) => c.startTime + c.duration)
        );

        const res = await window.studioDesktop.renderMp4({
          outputPath: targetPath,
          width: outW,
          height: outH,
          fps: 30,
          totalDuration: contentEnd,
          videoClips: videoClipsPayload,
          audioClips: audioClipsPayload,
          captionOverlays,
        });

        setExportProgress(100);
        setLastExportedPath(res.outputPath);
        onNotify('Vídeo MP4 exportado com sucesso!');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Erro na exportação MP4.');
      } finally {
        unsub();
        setIsExporting(false);
      }
      return;
    }

    // 2. Web Preview Mode Fallback: Real-time Canvas + WebM Exporter
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.captureStream !== 'function') {
      onNotify('Exportação nativa MP4 disponível no aplicativo portátil Windows (.exe).');
      return;
    }

    setIsExporting(true);
    setExportProgress(5);
    const contentEnd = Math.max(
      2,
      ...project.clips.map((c) => c.startTime + c.duration),
      ...project.captions.map((c) => c.startTime + c.duration)
    );

    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'video'}.webm`;
      a.click();
      URL.revokeObjectURL(url);
      setIsExporting(false);
      setExportProgress(100);
      onNotify('Prévia de vídeo exportada! (No app Windows .exe, exporta em MP4 Full HD via FFmpeg).');
    };

    setCurrentTime(0);
    currentTimeRef.current = 0;
    recorder.start(200);
    setIsPlaying(true);

    const started = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = (performance.now() - started) / 1000;
      setExportProgress(Math.min(98, Math.round((elapsed / contentEnd) * 100)));
      if (elapsed >= contentEnd) {
        clearInterval(timer);
        setIsPlaying(false);
        if (recorder.state !== 'inactive') recorder.stop();
      }
    }, 150);
  };

  // Selected item lookup for Inspector
  const selectedClip =
    selection?.kind === 'clip' ? project.clips.find((c) => c.id === selection.id) || null : null;
  const selectedCaption =
    selection?.kind === 'caption'
      ? project.captions.find((c) => c.id === selection.id) || null
      : null;

  const updateSelectedClip = (patch: Partial<TimelineClip>) => {
    if (!selectedClip) return;
    patchProject({
      clips: project.clips.map((c) => (c.id === selectedClip.id ? { ...c, ...patch } : c)),
    });
  };

  const updateSelectedCaption = (patch: Partial<CaptionItem>) => {
    if (!selectedCaption) return;
    patchProject({
      captions: project.captions.map((c) =>
        c.id === selectedCaption.id ? { ...c, ...patch } : c
      ),
    });
  };

  const timelineWidthPx = Math.max(900, (totalDuration + 4) * pxPerSec);
  const rulerStepSec = pxPerSec >= 75 ? 1 : pxPerSec >= 40 ? 2 : 5;
  const rulerTicks: number[] = [];
  for (let s = 0; s <= totalDuration + 3; s += rulerStepSec) {
    rulerTicks.push(s);
  }

  return (
    <div className="editor-layout">
      <input
        ref={browserFileInputRef}
        type="file"
        multiple
        accept="video/*,audio/*,image/*"
        style={{ display: 'none' }}
        onChange={handleBrowserFilesSelected}
      />

      {/* PARTE SUPERIOR: ACERVO + MONITOR + INSPETOR */}
      <div className="editor-upper">
        {/* PAINEL ESQUERDO: MÍDIAS, LEGENDAS E CARTELAS */}
        <aside className="media-bin-panel" aria-label="Mídias do Projeto">
          <div className="panel-header">
            <h2 className="panel-title">
              <Layers size={15} color="var(--track-video)" />
              Acervo do Vídeo
            </h2>
            <button
              id="btn-import-media"
              className="btn btn-primary btn-sm"
              onClick={handleImportClick}
            >
              <Upload size={13} />
              Importar
            </button>
          </div>

          <div className="media-bin-tabs">
            <button
              className={`bin-tab ${binTab === 'media' ? 'active' : ''}`}
              onClick={() => setBinTab('media')}
            >
              Mídias ({project.assets.length})
            </button>
            <button
              className={`bin-tab ${binTab === 'captions' ? 'active' : ''}`}
              onClick={() => setBinTab('captions')}
            >
              Legendas ({project.captions.length})
            </button>
            <button
              className={`bin-tab ${binTab === 'cards' ? 'active' : ''}`}
              onClick={() => setBinTab('cards')}
            >
              Criar Cena
            </button>
          </div>

          {binTab === 'media' && (
            <div className="asset-grid">
              {project.assets.map((asset) => (
                <div key={asset.id} className="asset-item">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {asset.name}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {asset.kind === 'video'
                        ? 'Vídeo'
                        : asset.kind === 'image'
                          ? 'Imagem / Cena'
                          : 'Áudio'}{' '}
                      • {asset.duration.toFixed(1)}s
                    </div>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => addAssetToTimeline(asset)}
                    title="Adicionar na timeline"
                  >
                    <Plus size={13} />
                    Usar
                  </button>
                </div>
              ))}
            </div>
          )}

          {binTab === 'captions' && (
            <div className="asset-grid">
              <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ flex: 1 }}
                  onClick={handleAddCaptionAtPlayhead}
                >
                  <Plus size={13} /> Nova Legenda
                </button>
                {activeScript && (
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1 }}
                    onClick={onSyncCaptionsFromScript}
                    title="Trazer falas do roteiro ativo como legendas"
                  >
                    Do Roteiro
                  </button>
                )}
              </div>

              {[...project.captions]
                .sort((a, b) => a.startTime - b.startTime)
                .map((cap) => (
                  <div
                    key={cap.id}
                    className="asset-item"
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setSelection({ kind: 'caption', id: cap.id });
                      setCurrentTime(cap.startTime + 0.05);
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {cap.text}
                      </div>
                      <div
                        style={{
                          fontSize: 10.5,
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--track-caption)',
                        }}
                      >
                        {formatTimecode(cap.startTime)} →{' '}
                        {formatTimecode(cap.startTime + cap.duration)}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          )}

          {binTab === 'cards' && (
            <div className="asset-grid" style={{ gap: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Crie cartelas de capítulo ou destaque visual direto no app para ilustrar seus
                tópicos:
              </div>
              <div>
                <label className="field-label">Selo Superior</label>
                <input
                  type="text"
                  className="input-control"
                  value={cardBadge}
                  onChange={(e) => setCardBadge(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Título Principal da Cena</label>
                <input
                  type="text"
                  className="input-control"
                  value={cardTitle}
                  onChange={(e) => setCardTitle(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Subtítulo Explicativo</label>
                <input
                  type="text"
                  className="input-control"
                  value={cardSub}
                  onChange={(e) => setCardSub(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Cor de Destaque</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {['#f05a30', '#28b8a6', '#e6a82e', '#3898ec'].map((hex) => (
                    <button
                      key={hex}
                      onClick={() => setCardColor(hex)}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 6,
                        background: hex,
                        border: cardColor === hex ? '2px solid #fff' : '1px solid transparent',
                        cursor: 'pointer',
                      }}
                      aria-label={`Cor ${hex}`}
                    />
                  ))}
                </div>
              </div>
              <button className="btn btn-primary btn-sm" onClick={handleCreateVisualCard}>
                <Plus size={14} /> Gerar e Inserir na Timeline
              </button>
            </div>
          )}
        </aside>

        {/* CENTRO: MONITOR DE VÍDEO EM TEMPO REAL */}
        <section className="monitor-center" aria-label="Monitor de Pré-visualização">
          <div className="monitor-header-bar">
            <input
              type="text"
              className="input-control"
              style={{
                maxWidth: 270,
                background: 'var(--bg-surface-1)',
                fontWeight: 600,
                padding: '5px 10px',
              }}
              value={project.name}
              onChange={(e) => patchProject({ name: e.target.value })}
              aria-label="Nome do projeto de vídeo"
            />

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <select
                aria-label="Proporção da tela"
                className="select-control"
                style={{ width: 'auto', padding: '5px 10px', fontSize: 12 }}
                value={project.aspectRatio}
                onChange={(e) =>
                  patchProject({ aspectRatio: e.target.value as '16:9' | '9:16' })
                }
              >
                <option value="16:9">16:9 YouTube Horizontal</option>
                <option value="9:16">9:16 YouTube Shorts</option>
              </select>

              <button
                id="btn-open-export"
                className="btn btn-primary btn-sm"
                onClick={() => setShowExportModal(true)}
              >
                <Download size={14} />
                Exportar Vídeo
              </button>
            </div>
          </div>

          <div className="canvas-frame-wrap">
            <canvas ref={canvasRef} className="preview-canvas" />
          </div>

          <div className="transport-bar">
            <span className="timecode-readout">
              {formatTimecode(currentTime)}{' '}
              <span style={{ color: 'var(--text-muted)' }}>/ {formatTimecode(totalDuration)}</span>
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                className="btn btn-secondary btn-icon"
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentTime(0);
                }}
                title="Voltar ao início"
              >
                <SkipBack size={15} />
              </button>
              <button
                id="btn-editor-play-pause"
                className="btn btn-primary"
                style={{ padding: '7px 18px' }}
                onClick={() => setIsPlaying((p) => !p)}
              >
                {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                {isPlaying ? 'Pausar' : 'Reproduzir'}
              </button>
            </div>

            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              Atalhos: <code>Espaço</code> Play • <code>S</code> Cortar • <code>Del</code> Apagar
            </span>
          </div>
        </section>

        {/* PAINEL DIREITO: INSPETOR INTUITIVO */}
        <aside className="inspector-panel" aria-label="Ajustes do Item Selecionado">
          <div className="panel-header">
            <h2 className="panel-title">Ajustes Rápidos</h2>
            {selection && (
              <button
                className="btn btn-danger btn-sm"
                onClick={handleDeleteSelected}
                title="Remover da timeline"
              >
                <Trash2 size={13} />
                Remover
              </button>
            )}
          </div>

          <div className="inspector-body">
            {!selectedClip && !selectedCaption && (
              <div
                style={{
                  padding: '22px 14px',
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: 12.5,
                  background: 'var(--bg-surface-2)',
                  borderRadius: 'var(--radius-md)',
                }}
              >
                Clique em qualquer bloco de <strong>Vídeo</strong>, <strong>Narração</strong>,{' '}
                <strong>Música</strong> ou <strong>Legenda</strong> na timeline abaixo para ajustar
                volume, texto, velocidade ou fades.
              </div>
            )}

            {selectedClip && (
              <>
                <div>
                  <label className="field-label">Nome na Timeline</label>
                  <input
                    type="text"
                    className="input-control"
                    value={selectedClip.name}
                    onChange={(e) => updateSelectedClip({ name: e.target.value })}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="field-label">Início (seg)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      className="input-control"
                      value={selectedClip.startTime}
                      onChange={(e) =>
                        updateSelectedClip({ startTime: Math.max(0, parseFloat(e.target.value) || 0) })
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label">Duração (seg)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0.3}
                      className="input-control"
                      value={selectedClip.duration}
                      onChange={(e) =>
                        updateSelectedClip({ duration: Math.max(0.3, parseFloat(e.target.value) || 1) })
                      }
                    />
                  </div>
                </div>

                {selectedClip.kind !== 'image' && (
                  <>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="field-label">
                          Volume ({Math.round(selectedClip.volume * 100)}%)
                        </label>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => updateSelectedClip({ muted: !selectedClip.muted })}
                        >
                          {selectedClip.muted ? <VolumeX size={14} color="var(--status-danger)" /> : <Volume2 size={14} />}
                          {selectedClip.muted ? 'Mudo' : 'Ativo'}
                        </button>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.05}
                        style={{ width: '100%' }}
                        value={selectedClip.volume}
                        onChange={(e) => updateSelectedClip({ volume: parseFloat(e.target.value) })}
                      />
                    </div>

                    <div>
                      <label className="field-label">
                        Velocidade ({selectedClip.speed.toFixed(2)}x)
                      </label>
                      <input
                        type="range"
                        min={0.5}
                        max={2}
                        step={0.05}
                        style={{ width: '100%' }}
                        value={selectedClip.speed}
                        onChange={(e) => updateSelectedClip({ speed: parseFloat(e.target.value) })}
                      />
                    </div>
                  </>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="field-label">
                      Entrada Suave ({selectedClip.fadeIn.toFixed(1)}s)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={0.1}
                      style={{ width: '100%' }}
                      value={selectedClip.fadeIn}
                      onChange={(e) => updateSelectedClip({ fadeIn: parseFloat(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label className="field-label">
                      Saída Suave ({selectedClip.fadeOut.toFixed(1)}s)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={0.1}
                      style={{ width: '100%' }}
                      value={selectedClip.fadeOut}
                      onChange={(e) => updateSelectedClip({ fadeOut: parseFloat(e.target.value) })}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, paddingTop: 6 }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1 }}
                    onClick={handleSplitAtPlayhead}
                  >
                    <Scissors size={13} /> Cortar na Agulha
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const dup: TimelineClip = {
                        ...selectedClip,
                        id: `clip-${Date.now()}`,
                        startTime: Number((selectedClip.startTime + selectedClip.duration).toFixed(2)),
                      };
                      patchProject({ clips: [...project.clips, dup] });
                      setSelection({ kind: 'clip', id: dup.id });
                    }}
                    title="Duplicar clipe ao lado"
                  >
                    <Copy size={13} />
                  </button>
                </div>
              </>
            )}

            {selectedCaption && (
              <>
                <div>
                  <label className="field-label">Texto Exibido na Tela</label>
                  <textarea
                    className="textarea-control"
                    rows={3}
                    value={selectedCaption.text}
                    onChange={(e) => updateSelectedCaption({ text: e.target.value })}
                  />
                </div>

                <div>
                  <label className="field-label">Estilo Visual da Legenda</label>
                  <select
                    className="select-control"
                    value={selectedCaption.preset}
                    onChange={(e) =>
                      updateSelectedCaption({ preset: e.target.value as CaptionStylePreset })
                    }
                  >
                    <option value="cinema-box">Caixa Cinema Escura</option>
                    <option value="destaque-shorts">Destaque Vibrante (Shorts)</option>
                    <option value="minimal-clean">Minimalista com Sombra</option>
                    <option value="tarja-editorial">Tarja Editorial</option>
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="field-label">Posição Vertical</label>
                    <select
                      className="select-control"
                      value={selectedCaption.positionY}
                      onChange={(e) =>
                        updateSelectedCaption({
                          positionY: e.target.value as 'bottom' | 'center' | 'top',
                        })
                      }
                    >
                      <option value="bottom">Inferior</option>
                      <option value="center">Centro</option>
                      <option value="top">Superior</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label">Tamanho ({selectedCaption.fontSize}px)</label>
                    <input
                      type="range"
                      min={28}
                      max={84}
                      step={2}
                      style={{ width: '100%', marginTop: 8 }}
                      value={selectedCaption.fontSize}
                      onChange={(e) =>
                        updateSelectedCaption({ fontSize: parseInt(e.target.value, 10) })
                      }
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="field-label">Início (seg)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      className="input-control"
                      value={selectedCaption.startTime}
                      onChange={(e) =>
                        updateSelectedCaption({
                          startTime: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label">Duração (seg)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0.4}
                      className="input-control"
                      value={selectedCaption.duration}
                      onChange={(e) =>
                        updateSelectedCaption({
                          duration: Math.max(0.4, parseFloat(e.target.value) || 1),
                        })
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="field-label">Cor de Destaque</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {['#f05a30', '#28b8a6', '#e6a82e', '#3898ec', '#e5484d'].map((hex) => (
                      <button
                        key={hex}
                        onClick={() => updateSelectedCaption({ accentColor: hex })}
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          background: hex,
                          border:
                            selectedCaption.accentColor === hex
                              ? '2px solid #fff'
                              : '1px solid transparent',
                          cursor: 'pointer',
                        }}
                        aria-label={`Cor de legenda ${hex}`}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* PARTE INFERIOR: TIMELINE MULTI-FAIXA VISUAL */}
      <section className="timeline-dock" aria-label="Timeline Multi-Faixa">
        <div className="timeline-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              id="btn-timeline-split"
              className="btn btn-secondary btn-sm"
              onClick={handleSplitAtPlayhead}
            >
              <Scissors size={13} />
              Cortar na Agulha (S)
            </button>

            <button className="btn btn-secondary btn-sm" onClick={handleAddCaptionAtPlayhead}>
              <Captions size={13} />+ Texto Aqui
            </button>

            <button
              className="btn btn-ghost btn-sm"
              onClick={handleCloseVideoGaps}
              title="Juntar clipes de vídeo removendo espaços vazios"
            >
              <Magnet size={13} />
              Juntar Vídeos
            </button>

            <button
              className="btn btn-ghost btn-sm"
              onClick={handleSmartMusicDuck}
              title="Ajustar música de fundo para 20% para destacar a voz"
            >
              <Music size={13} />
              Nivelar Música (20%)
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ZoomIn size={14} color="var(--text-muted)" />
            <input
              aria-label="Zoom da timeline"
              type="range"
              min={24}
              max={130}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(parseInt(e.target.value, 10))}
              style={{ width: 105 }}
            />
          </div>
        </div>

        <div className="timeline-body">
          {/* Cabeçalhos fixos das 4 faixas */}
          <div className="track-headers">
            <div className="track-header-cell">
              <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Captions size={14} color="var(--track-caption)" /> Legendas
              </span>
            </div>
            <div className="track-header-cell">
              <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Film size={14} color="var(--track-video)" /> Vídeo / Cenas
              </span>
            </div>
            <div className="track-header-cell">
              <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Mic size={14} color="var(--track-voice)" /> Narração (Voz)
              </span>
            </div>
            <div className="track-header-cell">
              <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Music size={14} color="var(--track-music)" /> Música / SFX
              </span>
            </div>
          </div>

          {/* Área rolável das faixas */}
          <div ref={timelineScrollRef} className="timeline-scroll-area">
            <div className="timeline-canvas-inner" style={{ width: timelineWidthPx }}>
              {/* Agulha (Playhead) */}
              <div
                className="playhead-line"
                style={{ left: `${currentTime * pxPerSec}px` }}
              >
                <div className="playhead-cap" />
              </div>

              {/* Régua de tempo clicável */}
              <div
                className="timeline-ruler"
                onMouseDown={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const clickedSec = Math.max(0, (e.clientX - rect.left) / pxPerSec);
                  setIsPlaying(false);
                  setCurrentTime(clickedSec);
                }}
              >
                {rulerTicks.map((s) => (
                  <div
                    key={s}
                    className="ruler-tick"
                    style={{ left: `${s * pxPerSec}px` }}
                  >
                    {formatTimecode(s)}
                  </div>
                ))}
              </div>

              {/* FAIXA 1: LEGENDAS */}
              <div className="track-lane">
                {project.captions.map((cap) => {
                  const isSel = selection?.kind === 'caption' && selection.id === cap.id;
                  return (
                    <div
                      key={cap.id}
                      className={`timeline-block kind-caption ${isSel ? 'selected' : ''}`}
                      style={{
                        left: `${cap.startTime * pxPerSec}px`,
                        width: `${Math.max(24, cap.duration * pxPerSec)}px`,
                      }}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'caption', id: cap.id });
                        dragRef.current = {
                          itemKind: 'caption',
                          id: cap.id,
                          mode: 'move',
                          initialX: e.clientX,
                          origStart: cap.startTime,
                          origDuration: cap.duration,
                          origTrimStart: 0,
                          maxSourceDuration: 300,
                        };
                      }}
                    >
                      <div
                        className="trim-handle left"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setSelection({ kind: 'caption', id: cap.id });
                          dragRef.current = {
                            itemKind: 'caption',
                            id: cap.id,
                            mode: 'trim-left',
                            initialX: e.clientX,
                            origStart: cap.startTime,
                            origDuration: cap.duration,
                            origTrimStart: 0,
                            maxSourceDuration: 300,
                          };
                        }}
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {cap.text}
                      </span>
                      <div
                        className="trim-handle right"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setSelection({ kind: 'caption', id: cap.id });
                          dragRef.current = {
                            itemKind: 'caption',
                            id: cap.id,
                            mode: 'trim-right',
                            initialX: e.clientX,
                            origStart: cap.startTime,
                            origDuration: cap.duration,
                            origTrimStart: 0,
                            maxSourceDuration: 300,
                          };
                        }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* FAIXAS 2, 3 e 4: VÍDEO, NARRAÇÃO E MÚSICA */}
              {(['video', 'voice', 'music'] as const).map((laneType) => (
                <div key={laneType} className="track-lane">
                  {project.clips
                    .filter((c) => c.trackType === laneType)
                    .map((clip) => {
                      const isSel = selection?.kind === 'clip' && selection.id === clip.id;
                      const asset = project.assets.find((a) => a.id === clip.assetId);
                      const peaks = asset?.peaks;

                      return (
                        <div
                          key={clip.id}
                          className={`timeline-block kind-${laneType} ${isSel ? 'selected' : ''}`}
                          style={{
                            left: `${clip.startTime * pxPerSec}px`,
                            width: `${Math.max(24, clip.duration * pxPerSec)}px`,
                            opacity: clip.muted ? 0.45 : 1,
                          }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelection({ kind: 'clip', id: clip.id });
                            dragRef.current = {
                              itemKind: 'clip',
                              id: clip.id,
                              mode: 'move',
                              initialX: e.clientX,
                              origStart: clip.startTime,
                              origDuration: clip.duration,
                              origTrimStart: clip.trimStart,
                              maxSourceDuration: clip.sourceDuration,
                            };
                          }}
                        >
                          {peaks && peaks.length > 0 && (
                            <div className="waveform-bars">
                              {peaks.slice(0, 36).map((p, idx) => (
                                <div
                                  key={idx}
                                  className="waveform-bar"
                                  style={{ height: `${Math.round(p * 100)}%` }}
                                />
                              ))}
                            </div>
                          )}

                          <div
                            className="trim-handle left"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelection({ kind: 'clip', id: clip.id });
                              dragRef.current = {
                                itemKind: 'clip',
                                id: clip.id,
                                mode: 'trim-left',
                                initialX: e.clientX,
                                origStart: clip.startTime,
                                origDuration: clip.duration,
                                origTrimStart: clip.trimStart,
                                maxSourceDuration: clip.sourceDuration,
                              };
                            }}
                          />
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              position: 'relative',
                              zIndex: 2,
                            }}
                          >
                            {clip.name}
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              opacity: 0.75,
                              fontFamily: 'var(--font-mono)',
                              position: 'relative',
                              zIndex: 2,
                            }}
                          >
                            {clip.kind !== 'image' ? `${Math.round(clip.volume * 100)}%` : ''}
                          </span>
                          <div
                            className="trim-handle right"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelection({ kind: 'clip', id: clip.id });
                              dragRef.current = {
                                itemKind: 'clip',
                                id: clip.id,
                                mode: 'trim-right',
                                initialX: e.clientX,
                                origStart: clip.startTime,
                                origDuration: clip.duration,
                                origTrimStart: clip.trimStart,
                                maxSourceDuration: clip.sourceDuration,
                              };
                            }}
                          />
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* MODAL DE EXPORTAÇÃO DE VÍDEO */}
      {showExportModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>
              Exportar Vídeo Pronto para o YouTube
            </h2>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary)' }}>
              Combina todas as cenas de vídeo, narração, trilha sonora (com volumes e fades) e
              legendas estilizadas em um único arquivo final.
            </p>

            <div style={{ marginBottom: 16 }}>
              <label className="field-label">Qualidade de Resolução</label>
              <select
                className="select-control"
                value={exportQuality}
                onChange={(e) => setExportQuality(e.target.value as '1080p' | '720p')}
                disabled={isExporting}
              >
                <option value="1080p">
                  Full HD 1080p ({project.aspectRatio === '9:16' ? '1080x1920' : '1920x1080'}) —
                  Recomendado YouTube
                </option>
                <option value="720p">
                  HD 720p Rápido ({project.aspectRatio === '9:16' ? '720x1280' : '1280x720'}) —
                  Renderização mais veloz
                </option>
              </select>
            </div>

            {isExporting && (
              <div style={{ marginBottom: 16 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    marginBottom: 6,
                  }}
                >
                  <span>Renderizando vídeo e mixando áudio...</span>
                  <strong style={{ fontFamily: 'var(--font-mono)' }}>{exportProgress}%</strong>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${exportProgress}%` }} />
                </div>
              </div>
            )}

            {lastExportedPath && !isExporting && (
              <div
                style={{
                  padding: '10px 12px',
                  background: 'hsla(150, 64%, 46%, 0.14)',
                  border: '1px solid hsla(150, 64%, 46%, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  marginBottom: 16,
                  fontSize: 12.5,
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Vídeo MP4 salvo com sucesso!</div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, wordBreak: 'break-all', marginBottom: 8 }}>
                  {lastExportedPath}
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => openPortableFolder(lastExportedPath)}
                >
                  <FolderOpen size={13} /> Mostrar na Pasta
                </button>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                className="btn btn-ghost"
                disabled={isExporting}
                onClick={() => setShowExportModal(false)}
              >
                Fechar
              </button>
              <button
                id="btn-confirm-export"
                className="btn btn-primary"
                disabled={isExporting}
                onClick={handleRunExport}
              >
                <Download size={15} />
                {isExporting ? 'Exportando...' : 'Iniciar Exportação'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
