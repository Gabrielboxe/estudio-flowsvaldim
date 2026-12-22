export type ScriptSectionType =
  | 'hook'
  | 'intro'
  | 'content'
  | 'broll'
  | 'cta'
  | 'outro';

export interface ScriptBlock {
  id: string;
  type: ScriptSectionType;
  heading: string;
  speech: string;       // O que será falado na narração / teleprompter
  visualNotes: string;  // O que mostrar na tela (B-Roll, corte, texto)
  estimatedSeconds: number;
}

export type ScriptStatus = 'ideia' | 'roteiro-pronto' | 'gravado' | 'editando' | 'publicado';

export interface ScriptDocument {
  id: string;
  title: string;
  topic: string;
  targetAudience: string;
  tone: string;
  format: 'longo' | 'shorts';
  status: ScriptStatus;
  favorite: boolean;
  tags: string[];
  thumbnailIdea: string;
  suggestedTitles: string[];
  blocks: ScriptBlock[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type AIProviderId = 'gemini' | 'groq' | 'openai' | 'ollama' | 'offline';

export interface StudioSettings {
  channelName: string;
  channelNiche: string;
  defaultTone: string;
  copyMediaToPortableFolder: boolean;
  aiProvider: AIProviderId;
  geminiApiKey: string;
  geminiModel: string;
  groqApiKey: string;
  groqModel: string;
  openaiApiKey: string;
  openaiModel: string;
  ollamaUrl: string;
  ollamaModel: string;
}

export type MediaAssetKind = 'video' | 'audio' | 'image';

export interface MediaAsset {
  id: string;
  name: string;
  filePath?: string; // Real filesystem path on Windows portable desktop
  mediaUrl: string;  // studio-media:// or blob:/data: URL
  kind: MediaAssetKind;
  duration: number;  // Total source duration in seconds
  hasAudio: boolean;
  width?: number;
  height?: number;
  sourceTag?: 'importado' | 'gravacao' | 'demo';
  peaks?: number[];  // Normalized audio waveform peaks [0..1]
}

export type TrackType = 'caption' | 'video' | 'voice' | 'music';

export interface TimelineClip {
  id: string;
  assetId: string;
  trackType: 'video' | 'voice' | 'music';
  name: string;
  kind: MediaAssetKind;
  startTime: number; // Position on timeline (seconds)
  duration: number;  // Visible duration on timeline (seconds)
  trimStart: number; // Offset inside source media (seconds)
  sourceDuration: number;
  volume: number;    // 0.0 to 1.5
  muted: boolean;
  fadeIn: number;    // seconds
  fadeOut: number;   // seconds
  speed: number;     // 0.5 to 2.0
  colorAccent?: string;
}

export type CaptionStylePreset = 'cinema-box' | 'destaque-shorts' | 'minimal-clean' | 'tarja-editorial';

export interface CaptionItem {
  id: string;
  text: string;
  startTime: number;
  duration: number;
  preset: CaptionStylePreset;
  positionY: 'bottom' | 'center' | 'top';
  fontSize: number;      // Base px at 1080p (e.g. 52)
  textColor: string;
  accentColor: string;
}

export interface VideoProject {
  id: string;
  name: string;
  linkedScriptId?: string;
  aspectRatio: '16:9' | '9:16';
  assets: MediaAsset[];
  clips: TimelineClip[];
  captions: CaptionItem[];
  updatedAt: string;
}

export interface PortableEnvironmentInfo {
  isDesktop: boolean;
  platform: string;
  portableBaseDir: string;
  dataDir: string;
  mediaDir: string;
  recordingsDir: string;
  exportsDir: string;
}

export type StudioTab = 'roteiros' | 'teleprompter' | 'editor' | 'configuracoes';
