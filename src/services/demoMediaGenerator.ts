import type { MediaAsset, ScriptDocument, StudioSettings, VideoProject } from '../types/studio';
import { arrayBufferToBase64 } from './portableBridge';

export const DEFAULT_SETTINGS: StudioSettings = {
  channelName: 'Canal do Criador',
  channelNiche: 'Tecnologia, Dicas Práticas e Curiosidades',
  defaultTone: 'Conversacional, dinâmico e direto ao ponto',
  copyMediaToPortableFolder: true,
  aiProvider: 'offline',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  groqApiKey: '',
  groqModel: 'llama-3.3-70b-versatile',
  openaiApiKey: '',
  openaiModel: 'gpt-4o-mini',
  ollamaUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.2',
};

export const INITIAL_SCRIPTS: ScriptDocument[] = [
  {
    id: 'script-boas-vindas',
    title: '5 Hábitos Simples que Dobram sua Produtividade no PC',
    topic: 'Atalhos e organização prática para produzir vídeos e trabalhar mais rápido',
    targetAudience: 'Iniciantes e criadores que querem ganhar tempo no computador',
    tone: 'Dinâmico, amigável e prático',
    format: 'longo',
    status: 'roteiro-pronto',
    favorite: true,
    tags: ['Produtividade', 'YouTube', 'Dicas PC'],
    thumbnailIdea: 'Close expressivo apontando para um cronômetro dividido ao meio ("2x MAIS RÁPIDO") em fundo escuro contrastante',
    suggestedTitles: [
      '5 Hábitos Simples que Dobram sua Produtividade no PC',
      'Pare de Perder Tempo no Computador: 5 Ajustes Essenciais',
      'Como Produzir 2x Mais Rápido com Esses 5 Truques Práticos',
    ],
    notes: 'Lembrar de gravar a tela mostrando os exemplos práticos no bloco 3.',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    blocks: [
      {
        id: 'blk-1',
        type: 'hook',
        heading: 'Gancho Inicial (0s - 15s)',
        speech: 'Você já sentiu que passa horas na frente do computador, mas no fim do dia parece que quase nada saiu do papel? Nos próximos minutos eu vou te mostrar 5 ajustes simples que mudaram completamente o meu ritmo.',
        visualNotes: 'Corte rápido com zoom leve + legenda destacada na tela: "5 AJUSTES NA PRÁTICA"',
        estimatedSeconds: 14,
      },
      {
        id: 'blk-2',
        type: 'intro',
        heading: 'Contexto Rápido',
        speech: 'O segredo não é instalar vinte programas complicados. É eliminar as pequenas travas que quebram a sua concentração toda vez que você senta para criar.',
        visualNotes: 'Mostrar mesa limpa / tela organizada em B-Roll suave',
        estimatedSeconds: 11,
      },
      {
        id: 'blk-3',
        type: 'content',
        heading: 'Passo 1: Blocos Visuais em vez de Texto Solto',
        speech: 'Primeiro hábito: nunca comece a gravar no improviso total. Divida sua ideia em blocos curtos — o gancho, os pontos principais e o fechamento. Assim você fala com segurança e edita na metade do tempo.',
        visualNotes: 'Captura de tela mostrando os blocos coloridos do roteiro',
        estimatedSeconds: 16,
      },
      {
        id: 'blk-4',
        type: 'cta',
        heading: 'Chamada para Inscrição',
        speech: 'Se essa dica já abriu uma ideia aí, deixa o curtir aqui embaixo e se inscreve no canal para acompanhar os próximos vídeos toda semana!',
        visualNotes: 'Animação discreta do botão Inscrever-se no canto inferior',
        estimatedSeconds: 9,
      },
      {
        id: 'blk-5',
        type: 'outro',
        heading: 'Encerramento & Próximo Vídeo',
        speech: 'Agora escolhe um desses hábitos para testar hoje mesmo. Eu deixei aqui na tela outro vídeo complementar que vai te ajudar no próximo passo. Até logo!',
        visualNotes: 'Tela final com espaço para card sugerido do YouTube',
        estimatedSeconds: 11,
      },
    ],
  },
];

/**
 * Generates a warm stereo ambient Lo-Fi chord progression WAV in memory (16-bit PCM, 22050Hz)
 * so the creator immediately has a royalty-free background track ready on the timeline.
 */
export function synthesizeAmbientMusicWav(durationSec = 16): {
  blobUrl: string;
  base64: string;
  peaks: number[];
} {
  const sampleRate = 22050;
  const numChannels = 2;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * numChannels * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // Warm progression: Fmaj7 -> Em7 -> Dm7 -> Cmaj7
  const chords = [
    [174.61, 220.0, 261.63, 329.63],
    [164.81, 196.0, 246.94, 293.66],
    [146.83, 174.61, 220.0, 261.63],
    [130.81, 164.81, 196.0, 246.94],
  ];

  const peaks: number[] = [];
  const peakBuckets = 48;
  const samplesPerBucket = Math.max(1, Math.floor(numSamples / peakBuckets));
  let bucketMax = 0;

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor((t / 4) % chords.length);
    const chord = chords[chordIdx];
    const localT = t % 4;

    // Smooth envelope per 4-second chord bar
    const barEnv = Math.min(1, localT / 0.35) * Math.min(1, (4 - localT) / 0.4);
    // Gentle rhythmic pulse every 0.5s
    const beatT = t % 0.5;
    const pulse = 0.78 + 0.22 * Math.exp(-beatT * 7);

    let sigL = 0;
    let sigR = 0;
    for (let n = 0; n < chord.length; n++) {
      const freq = chord[n];
      const detune = n % 2 === 0 ? 1.0015 : 0.9985;
      sigL += Math.sin(2 * Math.PI * freq * t) * 0.14;
      sigR += Math.sin(2 * Math.PI * freq * detune * t + 0.3) * 0.14;
    }

    // Soft sub bass
    const bass = Math.sin(2 * Math.PI * (chord[0] * 0.5) * t) * 0.18;
    const left = Math.max(-0.95, Math.min(0.95, (sigL + bass) * barEnv * pulse));
    const right = Math.max(-0.95, Math.min(0.95, (sigR + bass) * barEnv * pulse));

    const absVal = Math.max(Math.abs(left), Math.abs(right));
    if (absVal > bucketMax) bucketMax = absVal;
    if ((i + 1) % samplesPerBucket === 0 && peaks.length < peakBuckets) {
      peaks.push(Math.min(1, Math.max(0.15, bucketMax * 1.4)));
      bucketMax = 0;
    }

    view.setInt16(offset, Math.round(left * 32767), true);
    view.setInt16(offset + 2, Math.round(right * 32767), true);
    offset += 4;
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return {
    blobUrl: URL.createObjectURL(blob),
    base64: arrayBufferToBase64(buffer),
    peaks,
  };
}

/**
 * Generates high-resolution studio scene cards (PNG Data URLs) so a starter project
 * has crisp visual scenes on the timeline out of the box.
 */
export function createDemoSceneCardPng(
  title: string,
  subtitle: string,
  accentHex: string,
  badgeText: string
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Deep warm slate background
  const grad = ctx.createLinearGradient(0, 0, 1280, 720);
  grad.addColorStop(0, '#11151d');
  grad.addColorStop(1, '#1b2230');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1280, 720);

  // Subtle ambient spotlight
  const radial = ctx.createRadialGradient(320, 220, 40, 320, 220, 560);
  radial.addColorStop(0, `${accentHex}33`);
  radial.addColorStop(1, 'transparent');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, 1280, 720);

  // Accent bar
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.roundRect(110, 195, 10, 155, 5);
  ctx.fill();

  // Badge
  ctx.fillStyle = `${accentHex}28`;
  ctx.beginPath();
  ctx.roundRect(142, 195, 230, 38, 8);
  ctx.fill();

  ctx.fillStyle = accentHex;
  ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(badgeText.toUpperCase(), 160, 220);

  // Main Headline
  ctx.fillStyle = '#f6f4ef';
  ctx.font = '700 54px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(title, 142, 295);

  // Subtitle
  ctx.fillStyle = '#a6b0c3';
  ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(subtitle, 142, 346);

  return canvas.toDataURL('image/png');
}

export async function createStarterProject(): Promise<VideoProject> {
  const card1Png = createDemoSceneCardPng(
    '5 Hábitos de Produtividade no PC',
    'Como produzir vídeos com o dobro de velocidade',
    '#f05a30',
    'Cena 01 • Abertura'
  );
  const card2Png = createDemoSceneCardPng(
    '1. Roteiro em Blocos Visuais',
    'Separe o que falar do que mostrar na tela',
    '#28b8a6',
    'Cena 02 • Passo Prático'
  );

  const music = synthesizeAmbientMusicWav(14);

  let card1Asset: MediaAsset = {
    id: 'asset-demo-scene-1',
    name: 'Cena-Abertura.png',
    mediaUrl: card1Png,
    kind: 'image',
    duration: 6,
    hasAudio: false,
    width: 1280,
    height: 720,
    sourceTag: 'demo',
  };

  let card2Asset: MediaAsset = {
    id: 'asset-demo-scene-2',
    name: 'Cena-Passo-01.png',
    mediaUrl: card2Png,
    kind: 'image',
    duration: 6,
    hasAudio: false,
    width: 1280,
    height: 720,
    sourceTag: 'demo',
  };

  let musicAsset: MediaAsset = {
    id: 'asset-demo-lofi',
    name: 'Trilha-LoFi-Estudio.wav',
    mediaUrl: music.blobUrl,
    kind: 'audio',
    duration: 14,
    hasAudio: true,
    sourceTag: 'demo',
    peaks: music.peaks,
  };

  // When running as desktop portable app, persist starter files into Flowsvaldim-Dados/midia so FFmpeg can export them immediately
  if (window.studioDesktop) {
    try {
      const savedCard1 = await window.studioDesktop.saveGeneratedFile({
        base64Data: card1Png.replace(/^data:image\/png;base64,/, ''),
        fileName: 'Cena-Abertura.png',
        kind: 'image',
      });
      card1Asset = { ...card1Asset, filePath: savedCard1.filePath, mediaUrl: savedCard1.mediaUrl };

      const savedCard2 = await window.studioDesktop.saveGeneratedFile({
        base64Data: card2Png.replace(/^data:image\/png;base64,/, ''),
        fileName: 'Cena-Passo-01.png',
        kind: 'image',
      });
      card2Asset = { ...card2Asset, filePath: savedCard2.filePath, mediaUrl: savedCard2.mediaUrl };

      const savedMusic = await window.studioDesktop.saveGeneratedFile({
        base64Data: music.base64,
        fileName: 'Trilha-LoFi-Estudio.wav',
        kind: 'audio',
      });
      musicAsset = {
        ...musicAsset,
        filePath: savedMusic.filePath,
        mediaUrl: savedMusic.mediaUrl,
        duration: savedMusic.duration || 14,
      };
    } catch {
      // Fallback to in-memory URLs
    }
  }

  return {
    id: 'proj-padrao',
    name: 'Projeto Inicial — 5 Hábitos no PC',
    linkedScriptId: 'script-boas-vindas',
    aspectRatio: '16:9',
    assets: [card1Asset, card2Asset, musicAsset],
    clips: [
      {
        id: 'clip-vid-1',
        assetId: card1Asset.id,
        trackType: 'video',
        name: 'Cena 01 • Abertura',
        kind: 'image',
        startTime: 0,
        duration: 5.5,
        trimStart: 0,
        sourceDuration: 30,
        volume: 1,
        muted: false,
        fadeIn: 0.3,
        fadeOut: 0.3,
        speed: 1,
      },
      {
        id: 'clip-vid-2',
        assetId: card2Asset.id,
        trackType: 'video',
        name: 'Cena 02 • Passo Prático',
        kind: 'image',
        startTime: 5.5,
        duration: 6.5,
        trimStart: 0,
        sourceDuration: 30,
        volume: 1,
        muted: false,
        fadeIn: 0.3,
        fadeOut: 0.3,
        speed: 1,
      },
      {
        id: 'clip-mus-1',
        assetId: musicAsset.id,
        trackType: 'music',
        name: 'Trilha Lo-Fi de Fundo',
        kind: 'audio',
        startTime: 0,
        duration: 12,
        trimStart: 0,
        sourceDuration: musicAsset.duration,
        volume: 0.25,
        muted: false,
        fadeIn: 0.8,
        fadeOut: 1.5,
        speed: 1,
      },
    ],
    captions: [
      {
        id: 'cap-1',
        text: '5 ajustes simples que dobram sua produtividade!',
        startTime: 0,
        duration: 5.2,
        preset: 'cinema-box',
        positionY: 'bottom',
        fontSize: 48,
        textColor: '#ffffff',
        accentColor: '#f05a30',
      },
      {
        id: 'cap-2',
        text: 'Passo 1: Organize seu roteiro em blocos visuais',
        startTime: 5.7,
        duration: 5.8,
        preset: 'destaque-shorts',
        positionY: 'bottom',
        fontSize: 48,
        textColor: '#ffffff',
        accentColor: '#28b8a6',
      },
    ],
    updatedAt: new Date().toISOString(),
  };
}
