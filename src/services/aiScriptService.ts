import type {
  ScriptBlock,
  ScriptDocument,
  ScriptSectionType,
  StudioSettings,
} from '../types/studio';

export interface GeneratedScriptResult {
  title: string;
  thumbnailIdea: string;
  suggestedTitles: string[];
  blocks: ScriptBlock[];
  providerUsed: string;
}

export function estimateSpeechSeconds(text: string): number {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (words === 0) return 0;
  // Average Brazilian Portuguese YouTube narration pace: ~140 words/min (~2.33 words/sec)
  return Math.max(3, Math.round(words / 2.33));
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function invokeLLM(
  settings: StudioSettings,
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  const provider = settings.aiProvider;
  const apiKey =
    provider === 'gemini'
      ? settings.geminiApiKey.trim()
      : provider === 'groq'
        ? settings.groqApiKey.trim()
        : provider === 'openai'
          ? settings.openaiApiKey.trim()
          : '';

  const model =
    provider === 'gemini'
      ? settings.geminiModel
      : provider === 'groq'
        ? settings.groqModel
        : provider === 'openai'
          ? settings.openaiModel
          : settings.ollamaModel;

  if (window.studioDesktop) {
    const res = await window.studioDesktop.generateAI({
      provider,
      apiKey,
      model,
      ollamaUrl: settings.ollamaUrl,
      systemPrompt,
      userPrompt,
    });
    return res.text;
  }

  // Direct browser fetch fallback when running in web preview mode
  if (provider === 'gemini') {
    if (!apiKey) throw new Error('Configure sua chave do Google Gemini na aba Configurações.');
    const chosen = model || 'gemini-2.5-flash';
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(chosen)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        }),
      }
    );
    const data = await resp.json();
    if (!resp.ok) throw new Error(data?.error?.message || `Erro Gemini ${resp.status}`);
    return data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '';
  }

  if (provider === 'groq' || provider === 'openai') {
    if (!apiKey) throw new Error(`Configure sua chave da ${provider === 'groq' ? 'Groq' : 'OpenAI'} na aba Configurações.`);
    const url =
      provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || (provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini'),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data?.error?.message || `Erro HTTP ${resp.status}`);
    return data?.choices?.[0]?.message?.content || '';
  }

  if (provider === 'ollama') {
    const cleanUrl = (settings.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const resp = await fetch(`${cleanUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model || 'llama3.2',
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!resp.ok) throw new Error(`Ollama indisponível em ${cleanUrl}`);
    const data = await resp.json();
    return data?.message?.content || '';
  }

  throw new Error('Modo offline selecionado');
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }
}

function buildOfflineStructuredScript(params: {
  topic: string;
  audience: string;
  tone: string;
  format: 'longo' | 'shorts';
  customInstruction?: string;
}): GeneratedScriptResult {
  const cleanTopic = params.topic.trim() || 'Como criar vídeos melhores para o YouTube';
  const audience = params.audience.trim() || 'quem quer aprender de forma simples e prática';
  const isShorts = params.format === 'shorts';

  if (isShorts) {
    const blocks: ScriptBlock[] = [
      {
        id: makeId('blk'),
        type: 'hook',
        heading: 'Gancho Rápido (0s - 5s)',
        speech: `Pare de errar nisso quando o assunto é ${cleanTopic}! Em menos de um minuto eu vou te mostrar o jeito mais simples de resolver.`,
        visualNotes: 'Enquadramento vertical próximo + texto grande centralizado com palavra-chave em destaque.',
        estimatedSeconds: 8,
      },
      {
        id: 'blk-' + Math.random().toString(36).slice(2, 7),
        type: 'content',
        heading: 'Segredo Principal (5s - 35s)',
        speech: `A maioria das pessoas complica demais. Para ${audience}, o passo número um é focar no essencial: prepare o ponto central antes de começar, teste na prática e ajuste um detalhe por vez.`,
        visualNotes: 'Cortes dinâmicos a cada 3 segundos mostrando o exemplo real na tela.',
        estimatedSeconds: 14,
      },
      {
        id: makeId('blk'),
        type: 'cta',
        heading: 'Fechamento & Loop (35s - 50s)',
        speech: `Quer a parte 2 mostrando os bastidores completos sobre ${cleanTopic}? Comenta "QUERO" aqui embaixo e já segue o canal!`,
        visualNotes: 'Seta apontando para os comentários + corte seco que conecta com o início do vídeo.',
        estimatedSeconds: 9,
      },
    ];

    return {
      title: `${cleanTopic}: O Segredo em 45 Segundos`,
      thumbnailIdea: `Frame vertical impactante com texto curto "${cleanTopic.slice(0, 22).toUpperCase()}" em alto contraste`,
      suggestedTitles: [
        `${cleanTopic}: O Truque que Ninguém Conta #shorts`,
        `Aprenda ${cleanTopic} em Menos de 1 Minuto`,
        `O Erro Nº 1 em ${cleanTopic} (e Como Evitar)`,
      ],
      blocks,
      providerUsed: 'Assistente Estruturado Offline',
    };
  }

  const blocks: ScriptBlock[] = [
    {
      id: makeId('blk'),
      type: 'hook',
      heading: 'Gancho de Alta Retenção (0s - 15s)',
      speech: `Se você quer dominar ${cleanTopic} sem enrolação e sem termos complicados, fica comigo nos próximos minutos. Hoje eu separei o passo a passo exato pensado especialmente para ${audience}.`,
      visualNotes: 'Olhar direto para a câmera, zoom suave e legenda destacada com a promessa central do vídeo.',
      estimatedSeconds: 14,
    },
    {
      id: makeId('blk'),
      type: 'intro',
      heading: 'Por Que Isso Importa',
      speech: `Muita gente trava logo no começo porque tenta fazer tudo ao mesmo tempo. Quando a gente organiza ${cleanTopic} em etapas claras, o resultado aparece muito mais rápido.`,
      visualNotes: 'B-Roll ilustrativo comparando o jeito confuso vs. o método organizado.',
      estimatedSeconds: 12,
    },
    {
      id: makeId('blk'),
      type: 'content',
      heading: 'Ponto 1: O Fundamento Prático',
      speech: `O primeiro pilar de ${cleanTopic} é começar pelo básico bem feito. Defina exatamente qual resultado você quer alcançar hoje e elimine tudo o que for distração no caminho.`,
      visualNotes: 'Mostrar tela ou demonstração prática com destaque visual no passo 1.',
      estimatedSeconds: 13,
    },
    {
      id: makeId('blk'),
      type: 'content',
      heading: 'Ponto 2: O Ajuste que Faz Diferença',
      speech: `Agora vem o detalhe que pouca gente comenta: consistência vale mais que perfeição. Aplique uma melhoria pequena a cada tentativa e observe o que funciona melhor na prática.${params.customInstruction ? ` (${params.customInstruction})` : ''}`,
      visualNotes: 'Inserir exemplo real ou antes/depois na tela com trilha sonora suave ao fundo.',
      estimatedSeconds: 15,
    },
    {
      id: makeId('blk'),
      type: 'cta',
      heading: 'Chamada para Ação Natural',
      speech: `Se esse passo a passo sobre ${cleanTopic} está te ajudando, deixa o like aqui embaixo e se inscreve no canal — isso ajuda demais o YouTube a entregar esse conteúdo para mais pessoas!`,
      visualNotes: 'Lower-third discreto de Inscreva-se + efeito sonoro leve.',
      estimatedSeconds: 11,
    },
    {
      id: makeId('blk'),
      type: 'outro',
      heading: 'Resumo & Próximo Passo',
      speech: `Agora me conta nos comentários: qual parte de ${cleanTopic} você vai colocar em prática primeiro? Vou deixar aqui do lado outro vídeo do canal que complementa tudo o que vimos hoje. Até o próximo vídeo!`,
      visualNotes: 'Tela final (End Screen) reservando espaço para o card de vídeo recomendado.',
      estimatedSeconds: 13,
    },
  ];

  return {
    title: `${cleanTopic}: Guia Prático Passo a Passo`,
    thumbnailIdea: `Rosto expressivo à esquerda + elemento visual de "${cleanTopic}" à direita com 3 palavras grandes em amarelo/laranja: "SIMPLES E DIRETO"`,
    suggestedTitles: [
      `${cleanTopic}: Guia Prático Passo a Passo (Sem Complicação)`,
      `Como Começar em ${cleanTopic} do Jeito Certo em 2026`,
      `3 Segredos Práticos sobre ${cleanTopic} que Todo Iniciante Precisa Saber`,
      `Pare de Errar em ${cleanTopic}: Faça Isso no Lugar!`,
      `O Método Mais Simples para Dominar ${cleanTopic}`,
    ],
    blocks,
    providerUsed: 'Assistente Estruturado Offline',
  };
}

export async function generateFullYouTubeScript(
  settings: StudioSettings,
  params: {
    topic: string;
    audience: string;
    tone: string;
    format: 'longo' | 'shorts';
    customInstruction?: string;
  }
): Promise<GeneratedScriptResult> {
  if (settings.aiProvider === 'offline') {
    return buildOfflineStructuredScript(params);
  }

  const systemPrompt = `Você é um roteirista especialista em retenção para YouTube no Brasil.
Canal: "${settings.channelName}" (Nicho: ${settings.channelNiche}).
Responda APENAS com um objeto JSON válido (sem markdown extra fora do JSON) seguindo exatamente este formato:
{
  "title": "Título principal magnético",
  "thumbnailIdea": "Descrição visual clara e objetiva para a capa (thumbnail)",
  "suggestedTitles": ["Título 1", "Título 2", "Título 3", "Título 4", "Título 5"],
  "blocks": [
    {
      "type": "hook" | "intro" | "content" | "broll" | "cta" | "outro",
      "heading": "Nome curto da seção",
      "speech": "Texto natural e falado exatamente como o criador vai ler no teleprompter",
      "visualNotes": "O que mostrar na tela (cortes, B-roll, textos)"
    }
  ]
}`;

  const userPrompt = `Crie um roteiro completo para YouTube (${params.format === 'shorts' ? 'YouTube Shorts vertical de até 55 segundos' : 'Vídeo horizontal completo e envolvente com 5 a 7 blocos'}).
Tema do vídeo: ${params.topic}
Público-alvo: ${params.audience || 'Público geral interessado no tema'}
Tom de voz: ${params.tone || settings.defaultTone}
${params.customInstruction ? `Instrução extra do criador: ${params.customInstruction}` : ''}`;

  const rawText = await invokeLLM(settings, systemPrompt, userPrompt);
  const parsed = extractJsonObject(rawText);

  if (!parsed || !Array.isArray(parsed.blocks) || parsed.blocks.length === 0) {
    // Graceful fallback if model returned plain text instead of JSON
    const paragraphs = rawText
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (paragraphs.length > 0) {
      const blocks: ScriptBlock[] = paragraphs.map((p, idx) => {
        const type: ScriptSectionType =
          idx === 0 ? 'hook' : idx === paragraphs.length - 1 ? 'outro' : 'content';
        return {
          id: makeId('blk'),
          type,
          heading: idx === 0 ? 'Gancho Inicial' : `Bloco ${idx + 1}`,
          speech: p.replace(/^#+\s*/, ''),
          visualNotes: 'Corte dinâmico acompanhando a fala',
          estimatedSeconds: estimateSpeechSeconds(p),
        };
      });
      return {
        title: params.topic,
        thumbnailIdea: `Destaque visual sobre ${params.topic}`,
        suggestedTitles: [params.topic],
        blocks,
        providerUsed: settings.aiProvider.toUpperCase(),
      };
    }

    return buildOfflineStructuredScript(params);
  }

  const validTypes: ScriptSectionType[] = ['hook', 'intro', 'content', 'broll', 'cta', 'outro'];
  const blocks: ScriptBlock[] = (parsed.blocks as Array<Record<string, unknown>>).map((b, i) => {
    const rawType = String(b.type || 'content').toLowerCase() as ScriptSectionType;
    const speech = String(b.speech || '').trim();
    return {
      id: makeId('blk'),
      type: validTypes.includes(rawType) ? rawType : i === 0 ? 'hook' : 'content',
      heading: String(b.heading || `Bloco ${i + 1}`),
      speech,
      visualNotes: String(b.visualNotes || 'Mostrar apoio visual relacionado ao tópico'),
      estimatedSeconds: estimateSpeechSeconds(speech),
    };
  });

  return {
    title: String(parsed.title || params.topic),
    thumbnailIdea: String(parsed.thumbnailIdea || ''),
    suggestedTitles: Array.isArray(parsed.suggestedTitles)
      ? parsed.suggestedTitles.map(String)
      : [String(parsed.title || params.topic)],
    blocks,
    providerUsed: settings.aiProvider.toUpperCase(),
  };
}

export async function improveHookWithAI(
  settings: StudioSettings,
  script: ScriptDocument
): Promise<{ speech: string; visualNotes: string }> {
  const currentHook = script.blocks[0]?.speech || script.title;

  if (settings.aiProvider === 'offline') {
    return {
      speech: `Antes de tentar qualquer outra coisa sobre ${script.topic || script.title}, presta atenção neste detalhe: 90% das pessoas travam logo no início por um erro simples — e nos próximos minutos você vai ver exatamente como virar esse jogo.`,
      visualNotes: 'Zoom rápido nos primeiros 3 segundos + legenda central de impacto com efeito sonoro sutil.',
    };
  }

  const systemPrompt =
    'Você é especialista em retenção nos primeiros 15 segundos do YouTube. Responda APENAS em JSON: {"speech": "...", "visualNotes": "..."}';
  const userPrompt = `Reescreva este gancho inicial para prender muito mais a atenção nos primeiros 15 segundos, gerando curiosidade imediata sem clickbait falso.
Título do vídeo: ${script.title}
Gancho atual: ${currentHook}`;

  const raw = await invokeLLM(settings, systemPrompt, userPrompt);
  const parsed = extractJsonObject(raw);
  if (parsed && parsed.speech) {
    return {
      speech: String(parsed.speech),
      visualNotes: String(parsed.visualNotes || script.blocks[0]?.visualNotes || 'Corte rápido com legenda em destaque'),
    };
  }
  return {
    speech: raw.trim() || currentHook,
    visualNotes: script.blocks[0]?.visualNotes || 'Corte dinâmico com destaque visual',
  };
}

export async function suggestTitlesAndThumbWithAI(
  settings: StudioSettings,
  script: ScriptDocument
): Promise<{ suggestedTitles: string[]; thumbnailIdea: string }> {
  const topic = script.topic || script.title;

  if (settings.aiProvider === 'offline') {
    return {
      suggestedTitles: [
        `${topic}: O Passo a Passo Completo para Iniciantes`,
        `O Jeito Mais Simples de Resolver ${topic} (Na Prática)`,
        `5 Erros que Estão Sabotando Seu Resultado em ${topic}`,
        `Testei Esse Método de ${topic} e Mudou Tudo!`,
        `Guia Direto ao Ponto: ${topic} Sem Complicação`,
      ],
      thumbnailIdea: `Fundo escuro limpo, expressão de descoberta à esquerda e um elemento visual grande representando "${topic}" com texto curto de 3 palavras em amarelo vibrante.`,
    };
  }

  const systemPrompt =
    'Você é estrategista de CTR (taxa de cliques) para YouTube Brasil. Responda APENAS em JSON: {"suggestedTitles": ["...", "...", "...", "...", "..."], "thumbnailIdea": "..."}';
  const userPrompt = `Crie 5 títulos magnéticos com alto CTR e 1 ideia visual clara de thumbnail para o vídeo:
Título atual: ${script.title}
Tema: ${topic}
Resumo da fala: ${script.blocks.map((b) => b.speech).join(' ').slice(0, 500)}`;

  const raw = await invokeLLM(settings, systemPrompt, userPrompt);
  const parsed = extractJsonObject(raw);
  if (parsed && Array.isArray(parsed.suggestedTitles)) {
    return {
      suggestedTitles: parsed.suggestedTitles.map(String),
      thumbnailIdea: String(parsed.thumbnailIdea || script.thumbnailIdea),
    };
  }
  return {
    suggestedTitles: [script.title],
    thumbnailIdea: script.thumbnailIdea,
  };
}
