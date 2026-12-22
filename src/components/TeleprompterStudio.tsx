import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  FlipHorizontal,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Square,
  Type,
  Volume2,
} from 'lucide-react';
import type { MediaAsset, ScriptDocument } from '../types/studio';
import { arrayBufferToBase64 } from '../services/portableBridge';

interface TeleprompterStudioProps {
  scripts: ScriptDocument[];
  activeScriptId: string;
  onSelectScript: (id: string) => void;
  onAddVoiceoverToTimeline: (asset: MediaAsset, script?: ScriptDocument, syncCaptions?: boolean) => void;
  onNotify: (msg: string) => void;
}

interface RecordedTake {
  id: string;
  title: string;
  blobUrl: string;
  base64: string;
  duration: number;
  peaks: number[];
  savedDesktopAsset?: {
    name: string;
    filePath: string;
    mediaUrl: string;
    duration: number;
  };
}

async function computeAudioPeaks(arrayBuffer: ArrayBuffer, buckets = 48): Promise<{ duration: number; peaks: number[] }> {
  try {
    const ctx = new AudioContext();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channel = decoded.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / buckets));
    const peaks: number[] = [];
    for (let i = 0; i < buckets; i++) {
      let max = 0;
      const start = i * step;
      const end = Math.min(channel.length, start + step);
      for (let j = start; j < end; j++) {
        const v = Math.abs(channel[j]);
        if (v > max) max = v;
      }
      peaks.push(Math.min(1, Math.max(0.12, max * 1.4)));
    }
    await ctx.close();
    return { duration: decoded.duration, peaks };
  } catch {
    return {
      duration: 5,
      peaks: Array.from({ length: buckets }, (_, i) => 0.25 + 0.45 * Math.abs(Math.sin(i * 0.6))),
    };
  }
}

export const TeleprompterStudio: React.FC<TeleprompterStudioProps> = ({
  scripts,
  activeScriptId,
  onSelectScript,
  onAddVoiceoverToTimeline,
  onNotify,
}) => {
  const activeScript = scripts.find((s) => s.id === activeScriptId) || scripts[0];

  // Prompter display controls
  const [isScrolling, setIsScrolling] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState(2.2);
  const [fontSize, setFontSize] = useState(32);
  const [mirrored, setMirrored] = useState(false);
  const [showVisualCues, setShowVisualCues] = useState(true);

  // Audio recording states
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [vuLevel, setVuLevel] = useState(0);
  const [takes, setTakes] = useState<RecordedTake[]>([]);
  const [syncCaptionsOnSend, setSyncCaptionsOnSend] = useState(true);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartMsRef = useRef<number>(0);
  const vuRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((list) => {
        const mics = list.filter((d) => d.kind === 'audioinput');
        setDevices(mics);
        if (mics[0] && !selectedDeviceId) {
          setSelectedDeviceId(mics[0].deviceId);
        }
      })
      .catch(() => {});
  }, [selectedDeviceId]);

  // Smooth teleprompter auto-scroll loop
  useEffect(() => {
    if (!isScrolling) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      if (viewportRef.current) {
        viewportRef.current.scrollTop += scrollSpeed * 24 * dt;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isScrolling, scrollSpeed]);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setElapsedSec((performance.now() - recordStartMsRef.current) / 1000);
    }, 100);
    return () => clearInterval(id);
  }, [isRecording]);

  // Cleanup audio streams on unmount
  useEffect(() => {
    return () => {
      if (vuRafRef.current) cancelAnimationFrame(vuRafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  const stopStreamCleanup = () => {
    if (vuRafRef.current) {
      cancelAnimationFrame(vuRafRef.current);
      vuRafRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setVuLevel(0);
  };

  const beginActualRecording = async () => {
    try {
      const constraints: MediaStreamConstraints = {
        audio: selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true },
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      // Setup live VU meter
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const dataArr = new Uint8Array(analyser.frequencyBinCount);

      const updateMeter = () => {
        analyser.getByteTimeDomainData(dataArr);
        let peak = 0;
        for (let i = 0; i < dataArr.length; i++) {
          const centered = Math.abs(dataArr[i] - 128) / 128;
          if (centered > peak) peak = centered;
        }
        setVuLevel(Math.min(100, Math.round(peak * 185)));
        vuRafRef.current = requestAnimationFrame(updateMeter);
      };
      vuRafRef.current = requestAnimationFrame(updateMeter);

      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const measuredDuration = Math.max(1, (performance.now() - recordStartMsRef.current) / 1000);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const arrayBuf = await blob.arrayBuffer();
        const base64 = arrayBufferToBase64(arrayBuf);
        const { duration, peaks } = await computeAudioPeaks(arrayBuf);
        const finalDuration = Number.isFinite(duration) && duration > 0.3 ? duration : measuredDuration;
        const blobUrl = URL.createObjectURL(blob);

        let savedDesktopAsset: RecordedTake['savedDesktopAsset'];
        if (window.studioDesktop) {
          try {
            const saved = await window.studioDesktop.saveRecording({
              base64Audio: base64,
              title: activeScript?.title || 'narracao',
              fallbackDuration: finalDuration,
            });
            savedDesktopAsset = saved;
          } catch {
            // Fallback to blobUrl if local WAV save encounters error
          }
        }

        const newTake: RecordedTake = {
          id: `take-${Date.now()}`,
          title: `Narração — ${activeScript?.title.slice(0, 26) || 'Tomada'}`,
          blobUrl,
          base64,
          duration: savedDesktopAsset?.duration || finalDuration,
          peaks,
          savedDesktopAsset,
        };

        setTakes((prev) => [newTake, ...prev]);
        stopStreamCleanup();
        onNotify('Gravação finalizada e pronta para enviar ao editor!');
      };

      recordStartMsRef.current = performance.now();
      setElapsedSec(0);
      recorder.start(200);
      setIsRecording(true);
      setIsScrolling(true);
    } catch (err) {
      stopStreamCleanup();
      onNotify(
        err instanceof Error
          ? `Não foi possível acessar o microfone: ${err.message}`
          : 'Permissão de microfone negada ou nenhum microfone conectado.'
      );
    }
  };

  const handleStartWithCountdown = () => {
    if (isRecording || countdown !== null) return;
    setCountdown(3);
    let count = 3;
    const timer = window.setInterval(() => {
      count -= 1;
      if (count <= 0) {
        clearInterval(timer);
        setCountdown(null);
        beginActualRecording();
      } else {
        setCountdown(count);
      }
    }, 850);
  };

  const handleStopRecording = () => {
    setIsScrolling(false);
    setIsRecording(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      stopStreamCleanup();
    }
  };

  const handleSendTakeToEditor = (take: RecordedTake) => {
    const asset: MediaAsset = {
      id: `asset-voice-${take.id}`,
      name: take.savedDesktopAsset?.name || `${take.title}.wav`,
      filePath: take.savedDesktopAsset?.filePath,
      mediaUrl: take.savedDesktopAsset?.mediaUrl || take.blobUrl,
      kind: 'audio',
      duration: take.duration,
      hasAudio: true,
      sourceTag: 'gravacao',
      peaks: take.peaks,
    };
    onAddVoiceoverToTimeline(asset, activeScript, syncCaptionsOnSend);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const tenths = Math.floor((sec % 1) * 10);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
  };

  return (
    <div className="teleprompter-layout">
      {/* PALCO DO TELEPROMPTER */}
      <section className="prompter-stage" aria-label="Teleprompter de Leitura">
        <div className="prompter-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <select
              aria-label="Selecionar roteiro para leitura"
              className="select-control"
              style={{ width: 250 }}
              value={activeScript?.id || ''}
              onChange={(e) => onSelectScript(e.target.value)}
            >
              {scripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>

            <button
              id="btn-prompter-scroll-toggle"
              className={`btn ${isScrolling ? 'btn-primary' : 'btn-secondary'} btn-sm`}
              onClick={() => setIsScrolling((v) => !v)}
            >
              {isScrolling ? <Pause size={14} /> : <Play size={14} />}
              {isScrolling ? 'Pausar Rolagem' : 'Rolar Texto'}
            </button>

            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setIsScrolling(false);
                if (viewportRef.current) viewportRef.current.scrollTop = 0;
              }}
              title="Voltar ao topo"
            >
              <RotateCcw size={14} />
              Topo
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Velocidade:</span>
              <input
                type="range"
                min={0.6}
                max={6}
                step={0.2}
                value={scrollSpeed}
                onChange={(e) => setScrollSpeed(parseFloat(e.target.value))}
                style={{ width: 85 }}
              />
              <span style={{ fontFamily: 'var(--font-mono)', width: 32 }}>{scrollSpeed.toFixed(1)}x</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12 }}>
              <Type size={14} color="var(--text-secondary)" />
              <input
                type="range"
                min={22}
                max={54}
                step={2}
                value={fontSize}
                onChange={(e) => setFontSize(parseInt(e.target.value, 10))}
                style={{ width: 80 }}
              />
            </label>

            <button
              className={`btn btn-sm ${showVisualCues ? 'btn-secondary' : 'btn-ghost'}`}
              onClick={() => setShowVisualCues((v) => !v)}
            >
              Dicas Visuais
            </button>

            <button
              className={`btn btn-sm ${mirrored ? 'btn-secondary' : 'btn-ghost'}`}
              onClick={() => setMirrored((v) => !v)}
              title="Espelhar horizontalmente para teleprompter físico"
            >
              <FlipHorizontal size={14} />
            </button>
          </div>
        </div>

        <div className="prompter-reading-guide" />

        {countdown !== null && (
          <div className="countdown-overlay">
            <div className="countdown-number">{countdown}</div>
            <div style={{ fontSize: 16, color: 'var(--text-secondary)' }}>
              Prepare a voz... gravando em instantes
            </div>
          </div>
        )}

        <div
          ref={viewportRef}
          className="prompter-viewport"
          style={{
            transform: mirrored ? 'scaleX(-1)' : 'none',
          }}
        >
          {activeScript?.blocks.map((b, i) => (
            <div key={b.id} className="prompter-block">
              <div
                style={{
                  fontSize: 12,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: 'var(--text-muted)',
                  marginBottom: 8,
                  fontWeight: 700,
                }}
              >
                {i + 1}. {b.heading}
              </div>

              {showVisualCues && b.visualNotes && (
                <div className="prompter-visual-cue">
                  [Cena: {b.visualNotes}]
                </div>
              )}

              <p
                style={{
                  fontSize: `${fontSize}px`,
                  lineHeight: 1.48,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  margin: '6px 0 0',
                  letterSpacing: '-0.01em',
                }}
              >
                {b.speech || '(Bloco sem fala escrita)'}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* PAINEL DE GRAVAÇÃO DE VOZ */}
      <aside className="recorder-sidebar" aria-label="Estúdio de Gravação de Voz">
        <div>
          <h2 className="panel-title" style={{ fontSize: 15, marginBottom: 4 }}>
            <Mic size={17} color="var(--track-voice)" />
            Gravador de Narração
          </h2>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            Grave lendo o roteiro ao lado e envie direto para a faixa de voz do editor.
          </p>
        </div>

        <div>
          <label className="field-label">Microfone de Entrada</label>
          <select
            className="select-control"
            value={selectedDeviceId}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
            disabled={isRecording}
          >
            {devices.length === 0 && <option value="">Microfone Padrão do Sistema</option>}
            {devices.map((d, idx) => (
              <option key={d.deviceId || idx} value={d.deviceId}>
                {d.label || `Microfone ${idx + 1}`}
              </option>
            ))}
          </select>
        </div>

        {/* Medidor VU */}
        <div
          style={{
            background: 'var(--bg-surface-2)',
            padding: '12px 14px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <span style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Volume2 size={14} /> Nível da Voz
            </span>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 15,
                fontWeight: 700,
                color: isRecording ? 'var(--accent-primary)' : 'var(--text-primary)',
              }}
            >
              {formatTimer(elapsedSec)}
            </span>
          </div>
          <div className="vu-meter-track">
            <div className="vu-meter-fill" style={{ width: `${vuLevel}%` }} />
          </div>
        </div>

        {!isRecording ? (
          <button
            id="btn-start-voice-recording"
            className="btn btn-primary"
            style={{ padding: '12px 16px', fontSize: 14 }}
            onClick={handleStartWithCountdown}
            disabled={countdown !== null}
          >
            <Mic size={17} />
            {countdown !== null ? `Iniciando em ${countdown}...` : 'Iniciar Gravação (3, 2, 1)'}
          </button>
        ) : (
          <button
            id="btn-stop-voice-recording"
            className="btn btn-danger"
            style={{ padding: '12px 16px', fontSize: 14 }}
            onClick={handleStopRecording}
          >
            <Square size={16} fill="currentColor" />
            Finalizar Gravação
          </button>
        )}

        <label
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            fontSize: 12,
            color: 'var(--text-secondary)',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={syncCaptionsOnSend}
            onChange={(e) => setSyncCaptionsOnSend(e.target.checked)}
            style={{ marginTop: 2 }}
          />
          <span>
            Gerar também os blocos de legenda na timeline sincronizados com a duração desta narração
          </span>
        </label>

        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14, flex: 1 }}>
          <span className="field-label">Tomadas Gravadas Nesta Sessão ({takes.length})</span>

          {takes.length === 0 ? (
            <div
              style={{
                padding: '18px 14px',
                textAlign: 'center',
                background: 'var(--bg-surface-2)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-muted)',
                fontSize: 12,
              }}
            >
              Nenhuma gravação ainda. Clique em <strong>Iniciar Gravação</strong> acima para gravar
              sua voz acompanhando o teleprompter.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {takes.map((t) => (
                <div
                  key={t.id}
                  style={{
                    background: 'var(--bg-surface-2)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    padding: 11,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 600 }}>
                    <span>{t.title}</span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                      {t.duration.toFixed(1)}s
                    </span>
                  </div>
                  <audio controls src={t.blobUrl} style={{ width: '100%', height: 32 }} />
                  <button
                    className="btn btn-teal btn-sm"
                    onClick={() => handleSendTakeToEditor(t)}
                  >
                    Usar na Timeline do Editor <ArrowRight size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
