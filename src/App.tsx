import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clapperboard,
  FileText,
  Film,
  HardDrive,
  Mic,
  Settings,
} from 'lucide-react';
import type {
  CaptionItem,
  MediaAsset,
  PortableEnvironmentInfo,
  ScriptDocument,
  StudioSettings,
  StudioTab,
  TimelineClip,
  VideoProject,
} from './types/studio';
import {
  getPortableEnvInfo,
  loadPortableData,
  openPortableFolder,
  savePortableData,
} from './services/portableBridge';
import {
  createStarterProject,
  DEFAULT_SETTINGS,
  INITIAL_SCRIPTS,
} from './services/demoMediaGenerator';
import { ScriptStudio } from './components/ScriptStudio';
import { TeleprompterStudio } from './components/TeleprompterStudio';
import { VisualEditor } from './components/VisualEditor';
import { SettingsView } from './components/SettingsView';

/**
 * Splits a YouTube script's speech blocks into crisp, readable 1-2 line caption segments,
 * scaled proportionally to match a recorded voiceover duration (or natural speech rate).
 */
function generateCaptionsFromScript(
  script: ScriptDocument,
  targetDurationSec?: number
): CaptionItem[] {
  const phrases: string[] = [];

  for (const block of script.blocks) {
    if (!block.speech.trim()) continue;
    // Split on sentence boundaries first, then chunk long sentences into ~10-word phrases
    const sentences = block.speech
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      const words = sentence.split(/\s+/);
      if (words.length <= 11) {
        phrases.push(sentence);
      } else {
        for (let i = 0; i < words.length; i += 9) {
          phrases.push(words.slice(i, i + 9).join(' '));
        }
      }
    }
  }

  if (phrases.length === 0) return [];

  const wordCounts = phrases.map((p) => Math.max(1, p.split(/\s+/).length));
  const totalWords = wordCounts.reduce((a, b) => a + b, 0);
  const totalTime =
    targetDurationSec && targetDurationSec > 1
      ? targetDurationSec
      : Math.max(4, totalWords / 2.35);

  let cursor = 0;
  return phrases.map((text, idx) => {
    const share = wordCounts[idx] / totalWords;
    const dur = Math.max(1.4, Number((totalTime * share).toFixed(2)));
    const item: CaptionItem = {
      id: `cap-sync-${Date.now()}-${idx}`,
      text,
      startTime: Number(cursor.toFixed(2)),
      duration: dur,
      preset: script.format === 'shorts' ? 'destaque-shorts' : 'cinema-box',
      positionY: 'bottom',
      fontSize: script.format === 'shorts' ? 54 : 48,
      textColor: '#ffffff',
      accentColor: '#f05a30',
    };
    cursor += dur;
    return item;
  });
}

export function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('roteiros');
  const [isLoaded, setIsLoaded] = useState(false);

  const [envInfo, setEnvInfo] = useState<PortableEnvironmentInfo>({
    isDesktop: false,
    platform: 'win32',
    portableBaseDir: './Estudio-Flowsvaldim',
    dataDir: './Estudio-Flowsvaldim-Dados',
    mediaDir: './Estudio-Flowsvaldim-Dados/midia',
    recordingsDir: './Estudio-Flowsvaldim-Dados/gravacoes',
    exportsDir: './Estudio-Flowsvaldim-Dados/exportados',
  });

  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [scripts, setScripts] = useState<ScriptDocument[]>(INITIAL_SCRIPTS);
  const [activeScriptId, setActiveScriptId] = useState<string>(INITIAL_SCRIPTS[0].id);
  const [project, setProject] = useState<VideoProject | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastScriptsJsonRef = useRef<string>('');
  const lastProjectJsonRef = useRef<string>('');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 3600);
  }, []);

  // Initial load from portable storage
  useEffect(() => {
    let mounted = true;
    (async () => {
      const info = await getPortableEnvInfo();
      const loadedSettings = await loadPortableData<StudioSettings>(
        'configuracoes',
        DEFAULT_SETTINGS
      );
      const savedScripts = await loadPortableData<ScriptDocument[] | null>('roteiros', null);
      const savedProject = await loadPortableData<VideoProject | null>('projeto_ativo', null);
      const initialProject = savedProject || (await createStarterProject());
      const validScripts =
        savedScripts && savedScripts.length > 0 ? savedScripts : INITIAL_SCRIPTS;

      // Seed portable files on first launch so external MCP clients (e.g. Claude) see them immediately
      if (!savedScripts) {
        savePortableData('roteiros', validScripts);
      }
      if (!savedProject) {
        savePortableData('projeto_ativo', initialProject);
      }

      if (!mounted) return;
      setEnvInfo(info);
      setSettings({ ...DEFAULT_SETTINGS, ...loadedSettings });
      lastScriptsJsonRef.current = JSON.stringify(validScripts);
      lastProjectJsonRef.current = JSON.stringify(initialProject);
      setScripts(validScripts);
      setActiveScriptId(validScripts[0].id);
      setProject(initialProject);
      setIsLoaded(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Live sync when external tools (such as Estúdio Flowsvaldim MCP via Claude) update portable JSON files
  useEffect(() => {
    if (!isLoaded || !window.studioDesktop) return;

    const syncFromDisk = async () => {
      const diskScripts = await loadPortableData<ScriptDocument[] | null>('roteiros', null);
      const diskProject = await loadPortableData<VideoProject | null>('projeto_ativo', null);
      let changed = false;

      if (diskScripts && diskScripts.length > 0) {
        const serialized = JSON.stringify(diskScripts);
        if (serialized !== lastScriptsJsonRef.current) {
          lastScriptsJsonRef.current = serialized;
          setScripts(diskScripts);
          changed = true;
        }
      }

      if (diskProject) {
        const serialized = JSON.stringify(diskProject);
        if (serialized !== lastProjectJsonRef.current) {
          lastProjectJsonRef.current = serialized;
          setProject(diskProject);
          changed = true;
        }
      }

      if (changed) {
        showToast('Sincronizado com alterações externas (MCP / Claude)!');
      }
    };

    window.addEventListener('focus', syncFromDisk);
    return () => window.removeEventListener('focus', syncFromDisk);
  }, [isLoaded, showToast]);

  // Auto-persist changes to portable folder
  const handleUpdateSettings = useCallback((next: StudioSettings) => {
    setSettings(next);
    savePortableData('configuracoes', next);
  }, []);

  const handleUpdateScripts = useCallback((next: ScriptDocument[]) => {
    lastScriptsJsonRef.current = JSON.stringify(next);
    setScripts(next);
    savePortableData('roteiros', next);
  }, []);

  const handleUpdateProject = useCallback((next: VideoProject) => {
    lastProjectJsonRef.current = JSON.stringify(next);
    setProject(next);
    savePortableData('projeto_ativo', next);
  }, []);

  const activeScript = scripts.find((s) => s.id === activeScriptId) || scripts[0];

  const handleSendToTeleprompter = (script: ScriptDocument) => {
    setActiveScriptId(script.id);
    setActiveTab('teleprompter');
    showToast(`Roteiro "${script.title}" aberto no Teleprompter!`);
  };

  const handleSendCaptionsToEditor = (script: ScriptDocument) => {
    if (!project) return;
    const captions = generateCaptionsFromScript(script);
    if (captions.length === 0) {
      showToast('Escreva alguma fala nos blocos do roteiro antes de gerar legendas.');
      return;
    }
    const nextProj: VideoProject = {
      ...project,
      linkedScriptId: script.id,
      aspectRatio: script.format === 'shorts' ? '9:16' : '16:9',
      captions,
      updatedAt: new Date().toISOString(),
    };
    handleUpdateProject(nextProj);
    setActiveTab('editor');
    showToast(`${captions.length} legendas sincronizadas enviadas para a timeline!`);
  };

  const handleAddVoiceoverToTimeline = (
    voiceAsset: MediaAsset,
    script?: ScriptDocument,
    syncCaptions?: boolean
  ) => {
    if (!project) return;
    const voiceClips = project.clips.filter((c) => c.trackType === 'voice');
    const voiceEnd = voiceClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);

    const newVoiceClip: TimelineClip = {
      id: `clip-voice-${Date.now()}`,
      assetId: voiceAsset.id,
      trackType: 'voice',
      name: voiceAsset.name,
      kind: 'audio',
      startTime: Number(voiceEnd.toFixed(2)),
      duration: Number(voiceAsset.duration.toFixed(2)),
      trimStart: 0,
      sourceDuration: voiceAsset.duration,
      volume: 1.05,
      muted: false,
      fadeIn: 0.08,
      fadeOut: 0.15,
      speed: 1,
    };

    let nextCaptions = project.captions;
    if (syncCaptions && script) {
      const synced = generateCaptionsFromScript(script, voiceAsset.duration).map((c) => ({
        ...c,
        startTime: Number((c.startTime + voiceEnd).toFixed(2)),
      }));
      if (synced.length > 0) {
        nextCaptions = voiceEnd === 0 ? synced : [...project.captions, ...synced];
      }
    }

    // Mark script as recorded
    if (script) {
      handleUpdateScripts(
        scripts.map((s) => (s.id === script.id ? { ...s, status: 'editando' } : s))
      );
    }

    handleUpdateProject({
      ...project,
      assets: [voiceAsset, ...project.assets],
      clips: [...project.clips, newVoiceClip],
      captions: nextCaptions,
      updatedAt: new Date().toISOString(),
    });

    setActiveTab('editor');
    showToast('Narração adicionada na faixa de voz do Editor Visual!');
  };

  if (!isLoaded || !project) {
    return (
      <div
        style={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-secondary)',
        }}
      >
        Carregando Estúdio Flowsvaldim...
      </div>
    );
  }

  return (
    <div className="studio-shell">
      {/* BARRA SUPERIOR DE NAVEGAÇÃO DO FLUXO DE CRIAÇÃO */}
      <header className="studio-topbar">
        <div className="brand-cluster">
          <div className="brand-mark">
            <Clapperboard size={18} />
          </div>
          <div>
            <h1 className="brand-title">Estúdio Flowsvaldim</h1>
            <span className="brand-subtitle">Criador Portátil para YouTube</span>
          </div>
        </div>

        <nav className="mode-switcher" aria-label="Etapas de Criação">
          <button
            id="nav-tab-roteiros"
            className={`mode-tab ${activeTab === 'roteiros' ? 'active' : ''}`}
            onClick={() => setActiveTab('roteiros')}
          >
            <span className="mode-step-badge">1</span>
            <FileText size={15} />
            Roteiros & IA
          </button>

          <button
            id="nav-tab-teleprompter"
            className={`mode-tab ${activeTab === 'teleprompter' ? 'active' : ''}`}
            onClick={() => setActiveTab('teleprompter')}
          >
            <span className="mode-step-badge">2</span>
            <Mic size={15} />
            Teleprompter & Voz
          </button>

          <button
            id="nav-tab-editor"
            className={`mode-tab ${activeTab === 'editor' ? 'active' : ''}`}
            onClick={() => setActiveTab('editor')}
          >
            <span className="mode-step-badge">3</span>
            <Film size={15} />
            Editor de Vídeo & Áudio
          </button>
        </nav>

        <div className="topbar-actions">
          <button
            className="portable-indicator"
            onClick={() =>
              envInfo.isDesktop ? openPortableFolder('data') : setActiveTab('configuracoes')
            }
            title="Todos os dados salvos localmente na pasta portátil"
          >
            <span className="status-dot" />
            <HardDrive size={13} />
            <span>Salvo Local (Portátil)</span>
          </button>

          <button
            id="nav-tab-configuracoes"
            className={`btn btn-sm ${activeTab === 'configuracoes' ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => setActiveTab('configuracoes')}
          >
            <Settings size={15} />
            Configurações
          </button>
        </div>
      </header>

      {/* ÁREA PRINCIPAL */}
      <main className="studio-workspace">
        {activeTab === 'roteiros' && (
          <ScriptStudio
            scripts={scripts}
            activeScriptId={activeScriptId}
            settings={settings}
            onSelectScript={setActiveScriptId}
            onUpdateScripts={handleUpdateScripts}
            onSendToTeleprompter={handleSendToTeleprompter}
            onSendCaptionsToEditor={handleSendCaptionsToEditor}
            onOpenSettings={() => setActiveTab('configuracoes')}
            onNotify={showToast}
          />
        )}

        {activeTab === 'teleprompter' && (
          <TeleprompterStudio
            scripts={scripts}
            activeScriptId={activeScriptId}
            onSelectScript={setActiveScriptId}
            onAddVoiceoverToTimeline={handleAddVoiceoverToTimeline}
            onNotify={showToast}
          />
        )}

        {activeTab === 'editor' && (
          <VisualEditor
            project={project}
            activeScript={activeScript}
            settings={settings}
            onUpdateProject={handleUpdateProject}
            onSyncCaptionsFromScript={() =>
              activeScript && handleSendCaptionsToEditor(activeScript)
            }
            onNotify={showToast}
          />
        )}

        {activeTab === 'configuracoes' && (
          <SettingsView
            settings={settings}
            envInfo={envInfo}
            scripts={scripts}
            project={project}
            onUpdateSettings={handleUpdateSettings}
            onRestoreBackup={(backup) => {
              if (backup.settings) handleUpdateSettings(backup.settings);
              if (backup.scripts?.length) {
                handleUpdateScripts(backup.scripts);
                setActiveScriptId(backup.scripts[0].id);
              }
              if (backup.project) handleUpdateProject(backup.project);
            }}
            onNotify={showToast}
          />
        )}
      </main>

      {toastMsg && (
        <div className="toast-banner" role="status">
          <CheckCircle2 size={16} color="var(--status-success)" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}

export default App;
