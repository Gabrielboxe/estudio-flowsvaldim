import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Captions,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  Image,
  Mic,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Star,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  ScriptBlock,
  ScriptDocument,
  ScriptSectionType,
  ScriptStatus,
  StudioSettings,
} from '../types/studio';
import {
  estimateSpeechSeconds,
  generateFullYouTubeScript,
  improveHookWithAI,
  suggestTitlesAndThumbWithAI,
} from '../services/aiScriptService';

interface ScriptStudioProps {
  scripts: ScriptDocument[];
  activeScriptId: string;
  settings: StudioSettings;
  onSelectScript: (id: string) => void;
  onUpdateScripts: (next: ScriptDocument[]) => void;
  onSendToTeleprompter: (script: ScriptDocument) => void;
  onSendCaptionsToEditor: (script: ScriptDocument) => void;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
}

const SECTION_LABELS: Record<ScriptSectionType, string> = {
  hook: 'Gancho (0-15s)',
  intro: 'Introdução',
  content: 'Conteúdo',
  broll: 'Cena / B-Roll',
  cta: 'Chamada (CTA)',
  outro: 'Encerramento',
};

const STATUS_LABELS: Record<ScriptStatus, string> = {
  ideia: 'Ideia',
  'roteiro-pronto': 'Roteiro Pronto',
  gravado: 'Gravado',
  editando: 'Editando',
  publicado: 'Publicado',
};

const PROVIDER_BADGES: Record<StudioSettings['aiProvider'], string> = {
  offline: 'Modo Estruturado Offline',
  ollama: 'Ollama Local (Offline)',
  gemini: 'Google Gemini',
  groq: 'Groq Cloud',
  openai: 'OpenAI',
};

export const ScriptStudio: React.FC<ScriptStudioProps> = ({
  scripts,
  activeScriptId,
  settings,
  onSelectScript,
  onUpdateScripts,
  onSendToTeleprompter,
  onSendCaptionsToEditor,
  onOpenSettings,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'fav'>('all');

  // AI Copilot form states
  const [aiTopic, setAiTopic] = useState('');
  const [aiAudience, setAiAudience] = useState('');
  const [aiTone, setAiTone] = useState('Dinâmico, amigável e direto ao ponto');
  const [aiCustomPrompt, setAiCustomPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  const activeScript = useMemo(
    () => scripts.find((s) => s.id === activeScriptId) || scripts[0],
    [scripts, activeScriptId]
  );

  const filteredScripts = useMemo(() => {
    return scripts.filter((s) => {
      if (filterMode === 'fav' && !s.favorite) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        s.title.toLowerCase().includes(q) ||
        s.topic.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [scripts, searchQuery, filterMode]);

  const metrics = useMemo(() => {
    if (!activeScript) return { words: 0, seconds: 0 };
    const fullSpeech = activeScript.blocks.map((b) => b.speech).join(' ');
    const words = fullSpeech.trim().split(/\s+/).filter(Boolean).length;
    const seconds = activeScript.blocks.reduce(
      (acc, b) => acc + estimateSpeechSeconds(b.speech),
      0
    );
    return { words, seconds };
  }, [activeScript]);

  const formatDuration = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return mins > 0 ? `${mins}m ${String(secs).padStart(2, '0')}s` : `${secs}s`;
  };

  const patchActiveScript = (patch: Partial<ScriptDocument>) => {
    if (!activeScript) return;
    const updated = scripts.map((s) =>
      s.id === activeScript.id
        ? { ...s, ...patch, updatedAt: new Date().toISOString() }
        : s
    );
    onUpdateScripts(updated);
  };

  const handleCreateNewScript = () => {
    const newDoc: ScriptDocument = {
      id: `script-${Date.now()}`,
      title: 'Novo Roteiro para YouTube',
      topic: '',
      targetAudience: '',
      tone: settings.defaultTone,
      format: 'longo',
      status: 'ideia',
      favorite: false,
      tags: ['YouTube'],
      thumbnailIdea: '',
      suggestedTitles: [],
      notes: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      blocks: [
        {
          id: `blk-${Date.now()}-1`,
          type: 'hook',
          heading: 'Gancho Inicial (0s - 15s)',
          speech: '',
          visualNotes: 'Olhar para câmera + frase de impacto na tela',
          estimatedSeconds: 10,
        },
        {
          id: `blk-${Date.now()}-2`,
          type: 'content',
          heading: 'Desenvolvimento Principal',
          speech: '',
          visualNotes: 'Mostrar exemplo prático ou tela do computador',
          estimatedSeconds: 20,
        },
        {
          id: `blk-${Date.now()}-3`,
          type: 'cta',
          heading: 'Chamada & Encerramento',
          speech: '',
          visualNotes: 'Pedir inscrição e indicar próximo vídeo',
          estimatedSeconds: 10,
        },
      ],
    };
    onUpdateScripts([newDoc, ...scripts]);
    onSelectScript(newDoc.id);
    onNotify('Novo roteiro criado e salvo na pasta portátil!');
  };

  const handleDuplicateScript = () => {
    if (!activeScript) return;
    const copy: ScriptDocument = {
      ...activeScript,
      id: `script-${Date.now()}`,
      title: `${activeScript.title} (Cópia)`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      blocks: activeScript.blocks.map((b, i) => ({
        ...b,
        id: `blk-${Date.now()}-${i}`,
      })),
    };
    onUpdateScripts([copy, ...scripts]);
    onSelectScript(copy.id);
    onNotify('Roteiro duplicado com sucesso.');
  };

  const handleDeleteScript = (id: string) => {
    if (scripts.length <= 1) {
      onNotify('Mantenha pelo menos um roteiro na biblioteca.');
      return;
    }
    const remaining = scripts.filter((s) => s.id !== id);
    onUpdateScripts(remaining);
    if (activeScriptId === id) {
      onSelectScript(remaining[0].id);
    }
    onNotify('Roteiro removido.');
  };

  const handleUpdateBlock = (blockId: string, patch: Partial<ScriptBlock>) => {
    if (!activeScript) return;
    const nextBlocks = activeScript.blocks.map((b) => {
      if (b.id !== blockId) return b;
      const updated = { ...b, ...patch };
      if (patch.speech !== undefined) {
        updated.estimatedSeconds = estimateSpeechSeconds(patch.speech);
      }
      return updated;
    });
    patchActiveScript({ blocks: nextBlocks });
  };

  const handleAddBlock = (type: ScriptSectionType = 'content') => {
    if (!activeScript) return;
    const newBlock: ScriptBlock = {
      id: `blk-${Date.now()}`,
      type,
      heading: SECTION_LABELS[type],
      speech: '',
      visualNotes: '',
      estimatedSeconds: 8,
    };
    patchActiveScript({ blocks: [...activeScript.blocks, newBlock] });
  };

  const handleMoveBlock = (index: number, dir: -1 | 1) => {
    if (!activeScript) return;
    const target = index + dir;
    if (target < 0 || target >= activeScript.blocks.length) return;
    const copy = [...activeScript.blocks];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    patchActiveScript({ blocks: copy });
  };

  const handleRemoveBlock = (blockId: string) => {
    if (!activeScript || activeScript.blocks.length <= 1) return;
    patchActiveScript({
      blocks: activeScript.blocks.filter((b) => b.id !== blockId),
    });
  };

  const handleExportTxt = () => {
    if (!activeScript) return;
    const lines = [
      `TÍTULO: ${activeScript.title}`,
      `FORMATO: ${activeScript.format === 'shorts' ? 'YouTube Shorts (9:16)' : 'Vídeo Longo (16:9)'}`,
      `TEMPO ESTIMADO: ${formatDuration(metrics.seconds)} (${metrics.words} palavras)`,
      activeScript.thumbnailIdea ? `IDEIA DE THUMBNAIL: ${activeScript.thumbnailIdea}` : '',
      '====================================================',
      '',
      ...activeScript.blocks.map(
        (b, idx) =>
          `[${idx + 1}. ${b.heading.toUpperCase()}]\nFALA:\n${b.speech}\n\nNA TELA (VISUAL):\n${b.visualNotes}\n`
      ),
    ].filter(Boolean);

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeScript.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'roteiro'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Roteiro exportado em arquivo .TXT!');
  };

  // ==================== AI ACTIONS ====================
  const handleGenerateFullScript = async () => {
    if (!activeScript) return;
    const topicToUse = aiTopic.trim() || activeScript.topic.trim() || activeScript.title.trim();
    if (!topicToUse) {
      onNotify('Digite um tema ou ideia para a IA criar o roteiro.');
      return;
    }

    setIsGenerating(true);
    try {
      const result = await generateFullYouTubeScript(settings, {
        topic: topicToUse,
        audience: aiAudience || activeScript.targetAudience,
        tone: aiTone,
        format: activeScript.format,
        customInstruction: aiCustomPrompt,
      });

      patchActiveScript({
        title: result.title,
        topic: topicToUse,
        targetAudience: aiAudience || activeScript.targetAudience,
        tone: aiTone,
        status: 'roteiro-pronto',
        thumbnailIdea: result.thumbnailIdea,
        suggestedTitles: result.suggestedTitles,
        blocks: result.blocks,
      });
      onNotify(`Roteiro estruturado gerado via ${result.providerUsed}!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao consultar IA.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleImproveHook = async () => {
    if (!activeScript) return;
    setIsGenerating(true);
    try {
      const improved = await improveHookWithAI(settings, activeScript);
      const nextBlocks = [...activeScript.blocks];
      if (nextBlocks.length > 0) {
        nextBlocks[0] = {
          ...nextBlocks[0],
          type: 'hook',
          speech: improved.speech,
          visualNotes: improved.visualNotes,
          estimatedSeconds: estimateSpeechSeconds(improved.speech),
        };
        patchActiveScript({ blocks: nextBlocks });
      }
      onNotify('Gancho dos primeiros 15 segundos otimizado!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao melhorar gancho.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateTitles = async () => {
    if (!activeScript) return;
    setIsGenerating(true);
    try {
      const res = await suggestTitlesAndThumbWithAI(settings, activeScript);
      patchActiveScript({
        suggestedTitles: res.suggestedTitles,
        thumbnailIdea: res.thumbnailIdea || activeScript.thumbnailIdea,
      });
      onNotify('5 títulos magnéticos e ideia de capa atualizados!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao sugerir títulos.');
    } finally {
      setIsGenerating(false);
    }
  };

  if (!activeScript) return null;

  return (
    <div className="scripts-layout">
      {/* COLUNA 1: BIBLIOTECA DE ROTEIROS */}
      <aside className="sidebar-panel" aria-label="Biblioteca de Roteiros">
        <div className="panel-header">
          <h2 className="panel-title">
            <FileText size={16} />
            Meus Roteiros ({scripts.length})
          </h2>
          <button
            id="btn-new-script"
            className="btn btn-primary btn-sm"
            onClick={handleCreateNewScript}
            title="Criar novo roteiro"
          >
            <Plus size={14} />
            Novo
          </button>
        </div>

        <div style={{ padding: '10px 10px 4px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              id="input-search-scripts"
              type="text"
              className="input-control"
              style={{ paddingLeft: 32 }}
              placeholder="Buscar roteiro ou tema..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`btn btn-sm ${filterMode === 'all' ? 'btn-secondary' : 'btn-ghost'}`}
              style={{ flex: 1 }}
              onClick={() => setFilterMode('all')}
            >
              Todos
            </button>
            <button
              className={`btn btn-sm ${filterMode === 'fav' ? 'btn-secondary' : 'btn-ghost'}`}
              style={{ flex: 1 }}
              onClick={() => setFilterMode('fav')}
            >
              <Star size={12} />
              Favoritos
            </button>
          </div>
        </div>

        <div className="script-list">
          {filteredScripts.map((doc) => {
            const totalSecs = doc.blocks.reduce(
              (acc, b) => acc + estimateSpeechSeconds(b.speech),
              0
            );
            return (
              <div
                key={doc.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectScript(doc.id)}
                onKeyDown={(e) => e.key === 'Enter' && onSelectScript(doc.id)}
                className={`script-card ${doc.id === activeScript.id ? 'selected' : ''}`}
              >
                <div className="script-card-title">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {doc.title || 'Sem título'}
                  </span>
                  {doc.favorite && (
                    <Star size={13} fill="var(--track-caption)" color="var(--track-caption)" />
                  )}
                </div>
                <div className="script-card-meta">
                  <span className={`status-tag ${doc.status}`}>
                    {STATUS_LABELS[doc.status]}
                  </span>
                  <span>{doc.format === 'shorts' ? 'Shorts' : '16:9'}</span>
                  <span>• {formatDuration(totalSecs)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* COLUNA 2: EDITOR DE ROTEIRO EM BLOCOS */}
      <section className="script-editor-main" aria-label="Editor de Roteiro">
        <div className="script-editor-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <input
              id="input-script-title"
              type="text"
              className="script-title-input"
              value={activeScript.title}
              onChange={(e) => patchActiveScript({ title: e.target.value })}
              placeholder="Título do vídeo no YouTube..."
            />
            <button
              className="btn btn-ghost btn-icon"
              onClick={() => patchActiveScript({ favorite: !activeScript.favorite })}
              title="Marcar como favorito"
            >
              <Star
                size={17}
                fill={activeScript.favorite ? 'var(--track-caption)' : 'none'}
                color={activeScript.favorite ? 'var(--track-caption)' : 'var(--text-secondary)'}
              />
            </button>
            <button
              className="btn btn-ghost btn-icon"
              onClick={handleDuplicateScript}
              title="Duplicar roteiro"
            >
              <Copy size={16} />
            </button>
            <button
              className="btn btn-ghost btn-icon"
              onClick={handleExportTxt}
              title="Baixar roteiro em .TXT"
            >
              <Download size={16} />
            </button>
            <button
              className="btn btn-ghost btn-icon"
              onClick={() => handleDeleteScript(activeScript.id)}
              title="Excluir roteiro"
            >
              <Trash2 size={16} />
            </button>
          </div>

          <div className="script-stats-bar">
            <div className="stat-pills">
              <select
                aria-label="Status do roteiro"
                className="select-control"
                style={{ width: 'auto', padding: '4px 10px', fontSize: 12 }}
                value={activeScript.status}
                onChange={(e) => patchActiveScript({ status: e.target.value as ScriptStatus })}
              >
                {Object.entries(STATUS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    Status: {label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Formato do vídeo"
                className="select-control"
                style={{ width: 'auto', padding: '4px 10px', fontSize: 12 }}
                value={activeScript.format}
                onChange={(e) =>
                  patchActiveScript({ format: e.target.value as 'longo' | 'shorts' })
                }
              >
                <option value="longo">Vídeo Horizontal (16:9)</option>
                <option value="shorts">YouTube Shorts (9:16)</option>
              </select>

              <span className="stat-chip">
                <Clock size={13} />
                Tempo falado: <strong>{formatDuration(metrics.seconds)}</strong>
              </span>
              <span className="stat-chip">{metrics.words} palavras</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                id="btn-send-teleprompter"
                className="btn btn-teal btn-sm"
                onClick={() => onSendToTeleprompter(activeScript)}
              >
                <Mic size={14} />
                Gravar Narração
              </button>
              <button
                id="btn-send-captions"
                className="btn btn-secondary btn-sm"
                onClick={() => onSendCaptionsToEditor(activeScript)}
              >
                <Captions size={14} />
                Gerar Legendas no Editor
              </button>
            </div>
          </div>
        </div>

        <div className="blocks-scroll">
          {activeScript.blocks.map((block, index) => (
            <div key={block.id} className="script-block-card">
              <div className="block-top-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
                  <select
                    aria-label="Tipo de seção"
                    className={`block-type-badge ${block.type}`}
                    style={{ border: 'none', cursor: 'pointer' }}
                    value={block.type}
                    onChange={(e) =>
                      handleUpdateBlock(block.id, {
                        type: e.target.value as ScriptSectionType,
                      })
                    }
                  >
                    {Object.entries(SECTION_LABELS).map(([val, label]) => (
                      <option key={val} value={val} style={{ background: '#181c24', color: '#fff' }}>
                        {label}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    className="input-control"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      fontWeight: 600,
                      padding: '3px 6px',
                      maxWidth: 320,
                    }}
                    value={block.heading}
                    onChange={(e) => handleUpdateBlock(block.id, { heading: e.target.value })}
                    placeholder="Título da seção..."
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span
                    style={{
                      fontSize: 11,
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--text-muted)',
                      marginRight: 6,
                    }}
                  >
                    ~{block.estimatedSeconds}s
                  </span>
                  <button
                    className="btn btn-ghost btn-icon"
                    style={{ width: 26, height: 26, padding: 4 }}
                    onClick={() => handleMoveBlock(index, -1)}
                    disabled={index === 0}
                    title="Mover para cima"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    className="btn btn-ghost btn-icon"
                    style={{ width: 26, height: 26, padding: 4 }}
                    onClick={() => handleMoveBlock(index, 1)}
                    disabled={index === activeScript.blocks.length - 1}
                    title="Mover para baixo"
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    className="btn btn-ghost btn-icon"
                    style={{ width: 26, height: 26, padding: 4 }}
                    onClick={() => handleRemoveBlock(block.id)}
                    title="Remover bloco"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="block-columns">
                <div>
                  <label className="field-label">
                    O que falar (Vai para o Teleprompter e Legendas)
                  </label>
                  <textarea
                    className="textarea-control"
                    rows={4}
                    placeholder="Escreva a fala de forma natural, como uma conversa..."
                    value={block.speech}
                    onChange={(e) => handleUpdateBlock(block.id, { speech: e.target.value })}
                  />
                </div>
                <div>
                  <label className="field-label">
                    O que mostrar na tela (Cena / Corte / B-Roll)
                  </label>
                  <textarea
                    className="textarea-control"
                    rows={4}
                    placeholder="Ex: Mostrar tela gravada, zoom leve, inserir imagem..."
                    value={block.visualNotes}
                    onChange={(e) =>
                      handleUpdateBlock(block.id, { visualNotes: e.target.value })
                    }
                  />
                </div>
              </div>
            </div>
          ))}

          {/* Botões rápidos para adicionar novos blocos */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-secondary btn-sm" onClick={() => handleAddBlock('content')}>
              <Plus size={14} /> Adicionar Tópico
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => handleAddBlock('broll')}>
              + Cena B-Roll
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => handleAddBlock('cta')}>
              + Chamada (CTA)
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => handleAddBlock('outro')}>
              + Encerramento
            </button>
          </div>

          {/* Estratégia de Clique: Thumbnail & Títulos */}
          {(activeScript.thumbnailIdea || activeScript.suggestedTitles.length > 0) && (
            <div className="script-block-card" style={{ marginTop: 8 }}>
              <h3 className="panel-title" style={{ marginBottom: 12 }}>
                <Image size={15} color="var(--track-caption)" />
                Ideia de Capa (Thumbnail) & Títulos Sugeridos
              </h3>

              {activeScript.thumbnailIdea && (
                <div style={{ marginBottom: 12 }}>
                  <label className="field-label">Conceito Visual da Thumbnail</label>
                  <textarea
                    className="textarea-control"
                    rows={2}
                    value={activeScript.thumbnailIdea}
                    onChange={(e) => patchActiveScript({ thumbnailIdea: e.target.value })}
                  />
                </div>
              )}

              {activeScript.suggestedTitles.length > 0 && (
                <div>
                  <label className="field-label">
                    Clique em um título sugerido para usá-lo no vídeo:
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {activeScript.suggestedTitles.map((t, idx) => {
                      const isCurrent = t === activeScript.title;
                      return (
                        <button
                          key={idx}
                          className="ai-action-card"
                          style={{ padding: '7px 11px', alignItems: 'center', justifyContent: 'space-between' }}
                          onClick={() => {
                            patchActiveScript({ title: t });
                            onNotify('Título aplicado ao roteiro!');
                          }}
                        >
                          <span style={{ fontSize: 12.5 }}>{t}</span>
                          {isCurrent && <Check size={14} color="var(--status-success)" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* COLUNA 3: COPILOTO DE IA */}
      <aside className="ai-copilot-panel" aria-label="Copiloto de Inteligência Artificial">
        <div className="panel-header">
          <h2 className="panel-title">
            <Sparkles size={16} color="var(--accent-primary)" />
            Copiloto de Roteiro IA
          </h2>
          <button
            className="btn btn-ghost btn-sm"
            onClick={onOpenSettings}
            title="Configurar chave de API ou Ollama local"
          >
            <Settings2 size={14} />
            IA
          </button>
        </div>

        <div className="ai-copilot-body">
          <div
            style={{
              padding: '8px 11px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-surface-2)',
              border: '1px solid var(--border-subtle)',
              fontSize: 11.5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span style={{ color: 'var(--text-secondary)' }}>Motor ativo:</span>
            <strong style={{ color: 'var(--text-primary)' }}>
              {PROVIDER_BADGES[settings.aiProvider]}
            </strong>
          </div>

          <div>
            <label className="field-label" htmlFor="ai-topic-input">
              Sobre o que é o vídeo?
            </label>
            <textarea
              id="ai-topic-input"
              className="textarea-control"
              rows={3}
              placeholder="Ex: Como montar um setup barato para gravar vídeos em casa..."
              value={aiTopic}
              onChange={(e) => setAiTopic(e.target.value)}
            />
          </div>

          <div>
            <label className="field-label" htmlFor="ai-audience-input">
              Para quem você está falando? (Opcional)
            </label>
            <input
              id="ai-audience-input"
              type="text"
              className="input-control"
              placeholder="Ex: Iniciantes que gravam pelo celular ou PC"
              value={aiAudience}
              onChange={(e) => setAiAudience(e.target.value)}
            />
          </div>

          <div>
            <label className="field-label" htmlFor="ai-tone-select">
              Estilo da Apresentação
            </label>
            <select
              id="ai-tone-select"
              className="select-control"
              value={aiTone}
              onChange={(e) => setAiTone(e.target.value)}
            >
              <option value="Dinâmico, amigável e direto ao ponto">Dinâmico e Direto ao Ponto</option>
              <option value="Didático passo a passo para iniciantes">Didático Passo a Passo</option>
              <option value="Storytelling envolvente com curiosidade">Storytelling Envolvente</option>
              <option value="Descontraído, bem-humorado e leve">Descontraído e Leve</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="ai-extra-input">
              Pedido específico (Opcional)
            </label>
            <input
              id="ai-extra-input"
              type="text"
              className="input-control"
              placeholder="Ex: Inclua 3 dicas práticas e exemplo real"
              value={aiCustomPrompt}
              onChange={(e) => setAiCustomPrompt(e.target.value)}
            />
          </div>

          <button
            id="btn-ai-generate-script"
            className="btn btn-primary"
            style={{ width: '100%', padding: '10px 14px' }}
            disabled={isGenerating}
            onClick={handleGenerateFullScript}
          >
            <Wand2 size={16} />
            {isGenerating ? 'Criando com IA...' : 'Gerar Roteiro Estruturado'}
          </button>

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
            <span className="field-label">Melhorias Rápidas no Roteiro Atual</span>
            <div className="quick-actions-grid">
              <button
                className="ai-action-card"
                disabled={isGenerating}
                onClick={handleImproveHook}
              >
                <Sparkles size={16} color="var(--accent-primary)" style={{ marginTop: 2, flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                    Turbinar Gancho (Primeiros 15s)
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Deixa a abertura mais magnética para segurar a audiência
                  </div>
                </div>
              </button>

              <button
                className="ai-action-card"
                disabled={isGenerating}
                onClick={handleGenerateTitles}
              >
                <Image size={16} color="var(--track-caption)" style={{ marginTop: 2, flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                    Sugerir 5 Títulos + Thumbnail
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Cria opções chamativas de título e ideia visual para a capa
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
