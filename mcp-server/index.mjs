#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  buildCaptionsFromScript,
  countScriptWords,
  ensureDataDirs,
  estimateScriptDurationSeconds,
  estimateSpeechSeconds,
  getOrCreateActiveProject,
  getSafeChannelProfile,
  listLocalMediaFolder,
  readJsonKey,
  resolveDataDir,
  writeJsonKey,
} from './storage.mjs';

const DATA_DIR = resolveDataDir();
const DIRS = ensureDataDirs(DATA_DIR);

const server = new McpServer({
  name: 'estudio-flowsvaldim',
  version: '1.1.0',
});

const BlockSchema = z.object({
  type: z
    .enum(['hook', 'intro', 'content', 'broll', 'cta', 'outro'])
    .describe('Tipo do bloco de retenção para YouTube'),
  heading: z.string().min(1).describe('Título curto da seção (ex: Gancho Inicial 0-15s)'),
  speech: z.string().describe('Texto falado naturalmente no Teleprompter e nas legendas'),
  visualNotes: z
    .string()
    .default('')
    .describe('O que mostrar na tela (cortes, B-Roll, texto de destaque, zoom)'),
});

function formatDurationPt(sec) {
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return mins > 0 ? `${mins}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
}

// =====================================================================
// RESOURCES (Contexto de leitura rápida para Claude Desktop / Code)
// =====================================================================

server.resource(
  'perfil-canal',
  'flowsvaldim://canal/perfil',
  {
    description: 'Perfil do canal no YouTube (nome, nicho, tom de voz) e pasta portátil ativa',
    mimeType: 'application/json',
  },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify(getSafeChannelProfile(DATA_DIR), null, 2),
      },
    ],
  })
);

server.resource(
  'lista-roteiros',
  'flowsvaldim://roteiros',
  {
    description: 'Resumo de todos os roteiros salvos no Estúdio Flowsvaldim',
    mimeType: 'application/json',
  },
  async (uri) => {
    const scripts = readJsonKey(DATA_DIR, 'roteiros', []);
    const summary = scripts.map((s) => ({
      id: s.id,
      title: s.title,
      status: s.status,
      format: s.format,
      favorite: Boolean(s.favorite),
      words: countScriptWords(s),
      estimatedSeconds: estimateScriptDurationSeconds(s),
      updatedAt: s.updatedAt,
    }));
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(summary, null, 2),
        },
      ],
    };
  }
);

server.resource(
  'projeto-video-ativo',
  'flowsvaldim://projeto/ativo',
  {
    description: 'Estado atual da timeline multi-faixa (vídeos, narração, música e legendas)',
    mimeType: 'application/json',
  },
  async (uri) => {
    const project = getOrCreateActiveProject(DATA_DIR);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(project, null, 2),
        },
      ],
    };
  }
);

// =====================================================================
// TOOLS — ESTÚDIO DE ROTEIROS & CANAL
// =====================================================================

server.tool(
  'obter_perfil_canal',
  'Lê o perfil do canal do criador (nome, nicho, tom padrão) e o caminho da pasta portátil do Estúdio Flowsvaldim.',
  {},
  async () => {
    const profile = getSafeChannelProfile(DATA_DIR);
    return {
      content: [{ type: 'text', text: JSON.stringify(profile, null, 2) }],
    };
  }
);

server.tool(
  'listar_roteiros',
  'Lista os roteiros salvos no Estúdio Flowsvaldim com ID, título, formato (longo/shorts), status, palavras e duração estimada.',
  {
    busca: z.string().optional().describe('Filtra por termo no título, tema ou tags'),
    status: z
      .enum(['ideia', 'roteiro-pronto', 'gravado', 'editando', 'publicado'])
      .optional()
      .describe('Filtra por status de produção'),
    formato: z.enum(['longo', 'shorts']).optional().describe('Filtra por vídeo longo (16:9) ou Shorts (9:16)'),
  },
  async ({ busca, status, formato }) => {
    const scripts = readJsonKey(DATA_DIR, 'roteiros', []);
    const q = (busca || '').trim().toLowerCase();

    const filtered = scripts
      .filter((s) => {
        if (status && s.status !== status) return false;
        if (formato && s.format !== formato) return false;
        if (q) {
          const hay = `${s.title || ''} ${s.topic || ''} ${(s.tags || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((s) => {
        const secs = estimateScriptDurationSeconds(s);
        return {
          id: s.id,
          title: s.title,
          topic: s.topic,
          format: s.format,
          status: s.status,
          favorite: Boolean(s.favorite),
          blocksCount: (s.blocks || []).length,
          words: countScriptWords(s),
          estimatedDuration: formatDurationPt(secs),
          updatedAt: s.updatedAt,
        };
      });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              pastaPortatil: DATA_DIR,
              total: filtered.length,
              roteiros: filtered,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  'ler_roteiro',
  'Lê o conteúdo completo de um roteiro (incluindo blocos de fala, direções visuais, títulos sugeridos e ideia de thumbnail) pelo ID ou título.',
  {
    idOuTitulo: z.string().min(1).describe('ID exato do roteiro ou parte do título'),
  },
  async ({ idOuTitulo }) => {
    const scripts = readJsonKey(DATA_DIR, 'roteiros', []);
    const needle = idOuTitulo.trim().toLowerCase();
    const found =
      scripts.find((s) => s.id === idOuTitulo) ||
      scripts.find((s) => String(s.title || '').toLowerCase().includes(needle));

    if (!found) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Nenhum roteiro encontrado com "${idOuTitulo}". Use listar_roteiros para ver os IDs disponíveis.`,
          },
        ],
      };
    }

    const secs = estimateScriptDurationSeconds(found);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ...found,
              metrics: {
                words: countScriptWords(found),
                estimatedSeconds: secs,
                estimatedDuration: formatDurationPt(secs),
              },
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  'criar_roteiro',
  'Cria e salva um novo roteiro estruturado para YouTube diretamente na biblioteca do Estúdio Flowsvaldim (roteiros.json).',
  {
    title: z.string().min(2).describe('Título principal do vídeo no YouTube'),
    topic: z.string().default('').describe('Tema central do vídeo'),
    targetAudience: z.string().default('Público geral interessado no tema').describe('Público-alvo'),
    tone: z.string().default('Dinâmico, amigável e direto ao ponto').describe('Tom de voz'),
    format: z.enum(['longo', 'shorts']).default('longo').describe('longo (16:9) ou shorts (9:16)'),
    status: z
      .enum(['ideia', 'roteiro-pronto', 'gravado', 'editando', 'publicado'])
      .default('roteiro-pronto'),
    tags: z.array(z.string()).default(['YouTube']).describe('Tags organizacionais'),
    thumbnailIdea: z.string().default('').describe('Conceito visual para a capa (thumbnail)'),
    suggestedTitles: z.array(z.string()).default([]).describe('Lista de 3 a 5 variações de títulos com alto CTR'),
    notes: z.string().default('').describe('Anotações extras de produção'),
    blocks: z.array(BlockSchema).min(1).describe('Blocos estruturados do roteiro (Gancho, Conteúdo, CTA, etc.)'),
  },
  async (input) => {
    const scripts = readJsonKey(DATA_DIR, 'roteiros', []);
    const now = new Date().toISOString();
    const id = `script-${Date.now()}`;

    const newScript = {
      id,
      title: input.title,
      topic: input.topic || input.title,
      targetAudience: input.targetAudience,
      tone: input.tone,
      format: input.format,
      status: input.status,
      favorite: false,
      tags: input.tags,
      thumbnailIdea: input.thumbnailIdea,
      suggestedTitles: input.suggestedTitles.length ? input.suggestedTitles : [input.title],
      notes: input.notes,
      createdAt: now,
      updatedAt: now,
      blocks: input.blocks.map((b, idx) => ({
        id: `blk-${Date.now()}-${idx}`,
        type: b.type,
        heading: b.heading,
        speech: b.speech,
        visualNotes: b.visualNotes || '',
        estimatedSeconds: estimateSpeechSeconds(b.speech),
      })),
    };

    const next = [newScript, ...scripts];
    writeJsonKey(DATA_DIR, 'roteiros', next);

    const totalSecs = estimateScriptDurationSeconds(newScript);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ok: true,
              mensagem: `Roteiro "${newScript.title}" salvo no Estúdio Flowsvaldim!`,
              id: newScript.id,
              blocos: newScript.blocks.length,
              palavras: countScriptWords(newScript),
              duracaoEstimada: formatDurationPt(totalSecs),
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  'atualizar_roteiro',
  'Atualiza campos ou blocos de um roteiro existente no Estúdio Flowsvaldim.',
  {
    id: z.string().min(1).describe('ID do roteiro a atualizar'),
    title: z.string().optional(),
    topic: z.string().optional(),
    status: z.enum(['ideia', 'roteiro-pronto', 'gravado', 'editando', 'publicado']).optional(),
    format: z.enum(['longo', 'shorts']).optional(),
    favorite: z.boolean().optional(),
    thumbnailIdea: z.string().optional(),
    suggestedTitles: z.array(z.string()).optional(),
    notes: z.string().optional(),
    blocks: z.array(BlockSchema).optional().describe('Se enviado, substitui os blocos do roteiro mantendo IDs válidos'),
  },
  async ({ id, blocks, ...patch }) => {
    const scripts = readJsonKey(DATA_DIR, 'roteiros', []);
    const index = scripts.findIndex((s) => s.id === id);
    if (index === -1) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Roteiro "${id}" não encontrado.` }],
      };
    }

    const current = scripts[index];
    const cleanPatch = Object.fromEntries(
      Object.entries(patch).filter(([, val]) => val !== undefined)
    );

    const updated = {
      ...current,
      ...cleanPatch,
      ...(blocks
        ? {
            blocks: blocks.map((b, idx) => ({
              id: `blk-${Date.now()}-${idx}`,
              type: b.type,
              heading: b.heading,
              speech: b.speech,
              visualNotes: b.visualNotes || '',
              estimatedSeconds: estimateSpeechSeconds(b.speech),
            })),
          }
        : {}),
      updatedAt: new Date().toISOString(),
    };

    scripts[index] = updated;
    writeJsonKey(DATA_DIR, 'roteiros', scripts);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ok: true,
              mensagem: `Roteiro "${updated.title}" atualizado com sucesso.`,
              id: updated.id,
              status: updated.status,
              duracaoEstimada: formatDurationPt(estimateScriptDurationSeconds(updated)),
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  'excluir_roteiro',
  'Remove um roteiro da biblioteca do Estúdio Flowsvaldim pelo ID.',
  {
    id: z.string().min(1).describe('ID do roteiro a excluir'),
  },
  async ({ id }) => {
    const scripts = readJsonKey(DATA_DIR, 'roteiros', []);
    const target = scripts.find((s) => s.id === id);
    if (!target) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Roteiro "${id}" não encontrado.` }],
      };
    }
    const remaining = scripts.filter((s) => s.id !== id);
    writeJsonKey(DATA_DIR, 'roteiros', remaining);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            ok: true,
            mensagem: `Roteiro "${target.title}" removido. Restam ${remaining.length} roteiro(s).`,
          }),
        },
      ],
    };
  }
);

// =====================================================================
// TOOLS — EDITOR VISUAL DE VÍDEO, ÁUDIO E LEGENDAS
// =====================================================================

server.tool(
  'gerar_legendas_no_editor',
  'Converte as falas de um roteiro salvo em blocos de legenda sincronizados diretamente na timeline do Editor Visual (projeto_ativo.json).',
  {
    scriptId: z.string().min(1).describe('ID do roteiro fonte'),
    duracaoAlvoSegundos: z
      .number()
      .positive()
      .optional()
      .describe('Duração total em segundos para escalar as legendas (ex: duração da narração gravada)'),
  },
  async ({ scriptId, duracaoAlvoSegundos }) => {
    const scripts = readJsonKey(DATA_DIR, 'roteiros', []);
    const script = scripts.find((s) => s.id === scriptId);
    if (!script) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Roteiro "${scriptId}" não encontrado.` }],
      };
    }

    const captions = buildCaptionsFromScript(script, duracaoAlvoSegundos);
    if (captions.length === 0) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'O roteiro selecionado não possui falas preenchidas.' }],
      };
    }

    const project = getOrCreateActiveProject(DATA_DIR);
    const updatedProject = {
      ...project,
      linkedScriptId: script.id,
      aspectRatio: script.format === 'shorts' ? '9:16' : '16:9',
      captions,
      updatedAt: new Date().toISOString(),
    };
    writeJsonKey(DATA_DIR, 'projeto_ativo', updatedProject);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ok: true,
              mensagem: `${captions.length} legendas sincronizadas enviadas para o Editor Visual!`,
              aspectRatio: updatedProject.aspectRatio,
              duracaoTotalLegendas: `${(
                captions[captions.length - 1].startTime + captions[captions.length - 1].duration
              ).toFixed(1)}s`,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  'inspecionar_projeto_video',
  'Inspeciona o projeto ativo do Editor Visual: proporção (16:9 ou 9:16), mídias importadas, faixas de vídeo/narração/música e legendas.',
  {},
  async () => {
    const project = getOrCreateActiveProject(DATA_DIR);
    const clips = project.clips || [];
    const captions = project.captions || [];

    const maxEnd = Math.max(
      0,
      ...clips.map((c) => (c.startTime || 0) + (c.duration || 0)),
      ...captions.map((c) => (c.startTime || 0) + (c.duration || 0))
    );

    const summary = {
      id: project.id,
      name: project.name,
      linkedScriptId: project.linkedScriptId || null,
      aspectRatio: project.aspectRatio,
      duracaoTotalSegundos: Number(maxEnd.toFixed(2)),
      assetsCount: (project.assets || []).length,
      faixas: {
        video: clips.filter((c) => c.trackType === 'video'),
        voice: clips.filter((c) => c.trackType === 'voice'),
        music: clips.filter((c) => c.trackType === 'music'),
        captions,
      },
      updatedAt: project.updatedAt,
    };

    return {
      content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
    };
  }
);

server.tool(
  'editar_timeline_projeto',
  'Executa ajustes diretos na timeline do projeto ativo: adicionar/atualizar/remover legendas, juntar clipes de vídeo sem espaços, nivelar música de fundo ou alternar entre 16:9 e 9:16.',
  {
    acao: z
      .enum([
        'adicionar_legenda',
        'atualizar_legenda',
        'remover_legenda',
        'juntar_videos',
        'nivelar_musica',
        'definir_proporcao',
      ])
      .describe('Operação a aplicar na timeline'),
    legendaId: z.string().optional().describe('ID da legenda (para atualizar_legenda ou remover_legenda)'),
    texto: z.string().optional().describe('Texto da legenda'),
    inicioSeg: z.number().min(0).optional().describe('Tempo inicial da legenda em segundos'),
    duracaoSeg: z.number().min(0.4).optional().describe('Duração da legenda em segundos'),
    estilo: z
      .enum(['cinema-box', 'destaque-shorts', 'minimal-clean', 'tarja-editorial'])
      .optional(),
    posicaoY: z.enum(['bottom', 'center', 'top']).optional(),
    volumeMusica: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe('Volume alvo para nivelar_musica (padrão 0.20 = 20%)'),
    proporcao: z.enum(['16:9', '9:16']).optional().describe('Nova proporção da tela'),
  },
  async (args) => {
    const project = getOrCreateActiveProject(DATA_DIR);
    let mensagem = '';

    if (args.acao === 'adicionar_legenda') {
      const cap = {
        id: `cap-mcp-${Date.now()}`,
        text: args.texto || 'Novo destaque na tela',
        startTime: Number((args.inicioSeg ?? 0).toFixed(2)),
        duration: Number((args.duracaoSeg ?? 3.5).toFixed(2)),
        preset: args.estilo || 'cinema-box',
        positionY: args.posicaoY || 'bottom',
        fontSize: project.aspectRatio === '9:16' ? 54 : 48,
        textColor: '#ffffff',
        accentColor: '#f05a30',
      };
      project.captions = [...(project.captions || []), cap];
      mensagem = `Legenda "${cap.text}" adicionada em ${cap.startTime}s (ID: ${cap.id}).`;
    } else if (args.acao === 'atualizar_legenda') {
      if (!args.legendaId) {
        return { isError: true, content: [{ type: 'text', text: 'Informe legendaId para atualizar.' }] };
      }
      let found = false;
      project.captions = (project.captions || []).map((c) => {
        if (c.id !== args.legendaId) return c;
        found = true;
        return {
          ...c,
          ...(args.texto !== undefined ? { text: args.texto } : {}),
          ...(args.inicioSeg !== undefined ? { startTime: args.inicioSeg } : {}),
          ...(args.duracaoSeg !== undefined ? { duration: args.duracaoSeg } : {}),
          ...(args.estilo !== undefined ? { preset: args.estilo } : {}),
          ...(args.posicaoY !== undefined ? { positionY: args.posicaoY } : {}),
        };
      });
      if (!found) {
        return { isError: true, content: [{ type: 'text', text: `Legenda "${args.legendaId}" não encontrada.` }] };
      }
      mensagem = `Legenda "${args.legendaId}" atualizada.`;
    } else if (args.acao === 'remover_legenda') {
      project.captions = (project.captions || []).filter((c) => c.id !== args.legendaId);
      mensagem = `Legenda "${args.legendaId}" removida.`;
    } else if (args.acao === 'juntar_videos') {
      const vids = (project.clips || [])
        .filter((c) => c.trackType === 'video')
        .sort((a, b) => a.startTime - b.startTime);
      const others = (project.clips || []).filter((c) => c.trackType !== 'video');
      let cursor = 0;
      const packed = vids.map((v) => {
        const next = { ...v, startTime: Number(cursor.toFixed(2)) };
        cursor += v.duration;
        return next;
      });
      project.clips = [...packed, ...others];
      mensagem = `${packed.length} clipe(s) de vídeo alinhados em sequência sem espaços vazios.`;
    } else if (args.acao === 'nivelar_musica') {
      const vol = args.volumeMusica ?? 0.2;
      let count = 0;
      project.clips = (project.clips || []).map((c) => {
        if (c.trackType !== 'music') return c;
        count++;
        return {
          ...c,
          volume: vol,
          fadeIn: Math.max(0.6, c.fadeIn || 0),
          fadeOut: Math.max(1.2, c.fadeOut || 0),
        };
      });
      mensagem = `${count} trilha(s) de música ajustada(s) para ${Math.round(vol * 100)}% com fades suaves.`;
    } else if (args.acao === 'definir_proporcao') {
      project.aspectRatio = args.proporcao || '16:9';
      mensagem = `Proporção do projeto alterada para ${project.aspectRatio}.`;
    }

    project.updatedAt = new Date().toISOString();
    writeJsonKey(DATA_DIR, 'projeto_ativo', project);

    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: true, mensagem }, null, 2) }],
    };
  }
);

server.tool(
  'listar_midias_locais',
  'Lista os arquivos salvos nas pastas portáteis do Estúdio Flowsvaldim (midia, gravacoes de voz e videos exportados).',
  {},
  async () => {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              pastaPortatil: DIRS.dataDir,
              midia: listLocalMediaFolder(DIRS.mediaDir),
              gravacoes: listLocalMediaFolder(DIRS.recordingsDir),
              exportados: listLocalMediaFolder(DIRS.exportsDir),
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// =====================================================================
// PROMPTS (Fluxos prontos para usar no Claude Desktop / Claude Code)
// =====================================================================

server.prompt(
  'criar_roteiro_youtube',
  'Cria um roteiro de alta retenção para YouTube alinhado ao perfil do canal e já salva no Estúdio Flowsvaldim.',
  {
    tema: z.string().describe('Tema ou ideia principal do vídeo'),
    formato: z.enum(['longo', 'shorts']).optional().describe('longo (16:9) ou shorts (9:16)'),
  },
  ({ tema, formato }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Você é o roteirista oficial do meu canal no Estúdio Flowsvaldim.
1. Primeiro chame a tool \`obter_perfil_canal\` para conhecer o nome do canal, nicho e tom de voz.
2. Crie um roteiro completo em português do Brasil sobre: "${tema}" no formato "${formato || 'longo'}".
3. Estruture em blocos naturais para teleprompter (Gancho de 0-15s muito forte, Introdução curta, Pontos práticos com notas visuais de B-Roll/cortes, Chamada CTA natural e Encerramento conectando ao próximo vídeo).
4. Inclua 5 títulos magnéticos de alto CTR e 1 ideia clara de thumbnail.
5. Salve imediatamente o roteiro usando a tool \`criar_roteiro\` e me mostre um resumo pronto para gravar.`,
        },
      },
    ],
  })
);

server.prompt(
  'otimizar_gancho_e_ctr',
  'Melhora o gancho inicial (0-15s), sugere 5 títulos de alto CTR e ideia de thumbnail para um roteiro já salvo.',
  {
    idOuTitulo: z.string().describe('ID ou parte do título do roteiro existente'),
  },
  ({ idOuTitulo }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Use a tool \`ler_roteiro\` para abrir o roteiro "${idOuTitulo}".
Depois:
1. Reescreva o primeiro bloco (Gancho 0-15s) para maximizar retenção gerando curiosidade imediata sem clickbait falso.
2. Sugira 5 títulos de alto CTR e uma ideia visual forte de Thumbnail.
3. Salve as melhorias diretamente no Estúdio Flowsvaldim usando \`atualizar_roteiro\`.`,
        },
      },
    ],
  })
);

server.prompt(
  'preparar_edicao_e_legendas',
  'Sincroniza legendas de um roteiro na timeline do Editor Visual e revisa ritmo de cortes e volume da música.',
  {
    idOuTitulo: z.string().describe('ID ou título do roteiro a preparar para edição'),
  },
  ({ idOuTitulo }) => ({
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `1. Abra o roteiro "${idOuTitulo}" com \`ler_roteiro\` e inspecione a timeline com \`inspecionar_projeto_video\`.
2. Gere as legendas sincronizadas na timeline usando \`gerar_legendas_no_editor\` (se houver uma narração na faixa voice, use a duração dela como \`duracaoAlvoSegundos\`).
3. Use \`editar_timeline_projeto\` com \`nivelar_musica\` (20%) e \`juntar_videos\` se houver espaços vazios.
4. Me entregue um checklist curto do que falta para exportar o MP4 final no Estúdio Flowsvaldim.`,
        },
      },
    ],
  })
);

// =====================================================================
// BOOT STDIO TRANSPORT
// =====================================================================
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[Estúdio Flowsvaldim MCP] Conectado via stdio | Pasta portátil: ${DATA_DIR}`);
}

main().catch((err) => {
  console.error('[Estúdio Flowsvaldim MCP] Erro fatal ao iniciar:', err);
  process.exit(1);
});
