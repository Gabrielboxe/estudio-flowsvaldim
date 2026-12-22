import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  AIProviderId,
  PortableEnvironmentInfo,
  ScriptDocument,
  StudioSettings,
  VideoProject,
} from '../types/studio';
import { openPortableFolder } from '../services/portableBridge';

interface SettingsViewProps {
  settings: StudioSettings;
  envInfo: PortableEnvironmentInfo;
  scripts: ScriptDocument[];
  project: VideoProject;
  onUpdateSettings: (next: StudioSettings) => void;
  onRestoreBackup: (payload: {
    settings?: StudioSettings;
    scripts?: ScriptDocument[];
    project?: VideoProject;
  }) => void;
  onNotify: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  envInfo,
  scripts,
  project,
  onUpdateSettings,
  onRestoreBackup,
  onNotify,
}) => {
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [checkingOllama, setCheckingOllama] = useState(false);

  const patch = (partial: Partial<StudioSettings>) => {
    onUpdateSettings({ ...settings, ...partial });
  };

  const handleDetectOllama = async () => {
    setCheckingOllama(true);
    try {
      if (window.studioDesktop) {
        const res = await window.studioDesktop.listOllamaModels(settings.ollamaUrl);
        if (res.ok && res.models.length > 0) {
          setOllamaModels(res.models);
          patch({ ollamaModel: res.models[0] });
          onNotify(`${res.models.length} modelo(s) Ollama encontrados no PC!`);
        } else {
          onNotify(
            `Ollama não detectado em ${settings.ollamaUrl}. Verifique se o Ollama está aberto.`
          );
        }
      } else {
        const resp = await fetch(`${settings.ollamaUrl.replace(/\/+$/, '')}/api/tags`);
        const json = await resp.json();
        const names = Array.isArray(json.models)
          ? json.models.map((m: { name: string }) => m.name)
          : [];
        setOllamaModels(names);
        if (names[0]) patch({ ollamaModel: names[0] });
        onNotify(`${names.length} modelo(s) Ollama detectados!`);
      }
    } catch {
      onNotify('Não foi possível conectar ao Ollama local. Confirme se ele está em execução.');
    } finally {
      setCheckingOllama(false);
    }
  };

  const handleExportFullBackup = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      app: 'Estúdio Flowsvaldim Portable',
      settings,
      scripts,
      project,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `estudio-flowsvaldim-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Backup completo exportado!');
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        onRestoreBackup(parsed);
        onNotify('Backup restaurado com sucesso!');
      } catch {
        onNotify('Arquivo de backup inválido.');
      }
    };
    reader.readAsText(file);
  };

  const providers: Array<{ id: AIProviderId; title: string; subtitle: string }> = [
    {
      id: 'offline',
      title: 'Estruturado Offline',
      subtitle: 'Funciona na hora, sem internet e sem chave',
    },
    {
      id: 'gemini',
      title: 'Google Gemini',
      subtitle: 'Rápido e gratuito via Google AI Studio',
    },
    {
      id: 'groq',
      title: 'Groq Cloud',
      subtitle: 'Llama 3.3 ultra-rápido com plano gratuito',
    },
    {
      id: 'openai',
      title: 'OpenAI (GPT-4o)',
      subtitle: 'Usa sua chave da plataforma OpenAI',
    },
    {
      id: 'ollama',
      title: 'Ollama Local (PC)',
      subtitle: 'IA 100% offline rodando na máquina',
    },
  ];

  return (
    <div className="settings-page">
      <div style={{ marginBottom: 22 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 6px' }}>
          Configurações do Estúdio Portátil
        </h1>
        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13.5 }}>
          Todos os seus roteiros, chaves, gravações e projetos ficam salvos localmente junto ao
          aplicativo para levar em qualquer pasta ou pendrive.
        </p>
      </div>

      {/* CARD 1: IA */}
      <div className="settings-card">
        <h2 className="panel-title" style={{ fontSize: 15, marginBottom: 14 }}>
          <Sparkles size={17} color="var(--accent-primary)" />
          Motor de Inteligência Artificial para Roteiros
        </h2>

        <div className="provider-grid">
          {providers.map((p) => (
            <button
              key={p.id}
              className={`provider-option ${settings.aiProvider === p.id ? 'active' : ''}`}
              onClick={() => patch({ aiProvider: p.id })}
            >
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>{p.title}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                {p.subtitle}
              </div>
            </button>
          ))}
        </div>

        {settings.aiProvider === 'gemini' && (
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <div>
              <label className="field-label">Chave de API do Google Gemini (AI Studio)</label>
              <input
                type="password"
                className="input-control"
                placeholder="AIzaSy..."
                value={settings.geminiApiKey}
                onChange={(e) => patch({ geminiApiKey: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Modelo Gemini</label>
              <input
                type="text"
                className="input-control"
                value={settings.geminiModel}
                onChange={(e) => patch({ geminiModel: e.target.value })}
              />
            </div>
          </div>
        )}

        {settings.aiProvider === 'groq' && (
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <div>
              <label className="field-label">Chave de API da Groq (console.groq.com)</label>
              <input
                type="password"
                className="input-control"
                placeholder="gsk_..."
                value={settings.groqApiKey}
                onChange={(e) => patch({ groqApiKey: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Modelo Groq</label>
              <input
                type="text"
                className="input-control"
                value={settings.groqModel}
                onChange={(e) => patch({ groqModel: e.target.value })}
              />
            </div>
          </div>
        )}

        {settings.aiProvider === 'openai' && (
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <div>
              <label className="field-label">Chave de API da OpenAI</label>
              <input
                type="password"
                className="input-control"
                placeholder="sk-..."
                value={settings.openaiApiKey}
                onChange={(e) => patch({ openaiApiKey: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Modelo OpenAI</label>
              <input
                type="text"
                className="input-control"
                value={settings.openaiModel}
                onChange={(e) => patch({ openaiModel: e.target.value })}
              />
            </div>
          </div>
        )}

        {settings.aiProvider === 'ollama' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr auto', gap: 12, alignItems: 'end' }}>
            <div>
              <label className="field-label">Endereço Local do Ollama</label>
              <input
                type="text"
                className="input-control"
                value={settings.ollamaUrl}
                onChange={(e) => patch({ ollamaUrl: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Modelo Instalado</label>
              {ollamaModels.length > 0 ? (
                <select
                  className="select-control"
                  value={settings.ollamaModel}
                  onChange={(e) => patch({ ollamaModel: e.target.value })}
                >
                  {ollamaModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  className="input-control"
                  placeholder="llama3.2"
                  value={settings.ollamaModel}
                  onChange={(e) => patch({ ollamaModel: e.target.value })}
                />
              )}
            </div>
            <button
              className="btn btn-secondary"
              onClick={handleDetectOllama}
              disabled={checkingOllama}
            >
              <RefreshCw size={14} />
              {checkingOllama ? 'Buscando...' : 'Detectar Modelos'}
            </button>
          </div>
        )}

        {settings.aiProvider === 'offline' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 14px',
              background: 'var(--bg-surface-2)',
              borderRadius: 'var(--radius-sm)',
              fontSize: 12.5,
              color: 'var(--text-secondary)',
            }}
          >
            <CheckCircle2 size={16} color="var(--status-success)" />
            Pronto para usar sem configuração! Quando quiser respostas generativas personalizadas,
            basta selecionar Gemini, Groq, OpenAI ou o Ollama instalado no Windows.
          </div>
        )}
      </div>

      {/* CARD 2: IDENTIDADE DO CANAL */}
      <div className="settings-card">
        <h2 className="panel-title" style={{ fontSize: 15, marginBottom: 14 }}>
          <Cpu size={17} color="var(--track-voice)" />
          Perfil do Canal no YouTube
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div>
            <label className="field-label">Nome do Canal</label>
            <input
              type="text"
              className="input-control"
              value={settings.channelName}
              onChange={(e) => patch({ channelName: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">Nicho / Assuntos Principais</label>
            <input
              type="text"
              className="input-control"
              value={settings.channelNiche}
              onChange={(e) => patch({ channelNiche: e.target.value })}
            />
          </div>
        </div>
      </div>

      {/* CARD 3: ARMAZENAMENTO PORTÁTIL */}
      <div className="settings-card">
        <h2 className="panel-title" style={{ fontSize: 15, marginBottom: 14 }}>
          <HardDrive size={17} color="var(--track-caption)" />
          Armazenamento Portátil & Pastas no Computador
        </h2>

        <div
          style={{
            padding: '11px 14px',
            background: 'var(--bg-app)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-subtle)',
            fontFamily: 'var(--font-mono)',
            fontSize: 12,
            color: 'var(--text-secondary)',
            marginBottom: 14,
          }}
        >
          Pasta ativa de dados: <strong style={{ color: 'var(--text-primary)' }}>{envInfo.dataDir}</strong>
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            cursor: 'pointer',
            marginBottom: 16,
            fontSize: 13,
          }}
        >
          <input
            type="checkbox"
            checked={settings.copyMediaToPortableFolder}
            onChange={(e) => patch({ copyMediaToPortableFolder: e.target.checked })}
          />
          <span>
            Copiar vídeos e áudios importados para dentro de <code>Estudio-Flowsvaldim-Dados/midia</code>{' '}
            (recomendado para levar projetos no pendrive entre PCs)
          </span>
        </label>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {envInfo.isDesktop && (
            <>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => openPortableFolder('data')}
              >
                <FolderOpen size={14} /> Abrir Pasta Portátil
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => openPortableFolder('recordings')}
              >
                <FolderOpen size={14} /> Abrir Gravações de Voz
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => openPortableFolder('exports')}
              >
                <FolderOpen size={14} /> Abrir Vídeos Exportados
              </button>
            </>
          )}

          <button className="btn btn-secondary btn-sm" onClick={handleExportFullBackup}>
            <Download size={14} /> Exportar Backup (.JSON)
          </button>

          <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Restaurar Backup
            <input
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={handleImportBackup}
            />
          </label>
        </div>
      </div>
    </div>
  );
};
