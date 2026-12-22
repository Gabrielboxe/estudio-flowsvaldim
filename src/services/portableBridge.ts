export interface StudioDesktopAPI {
  isDesktop: boolean;
  getPortableInfo: () => Promise<{
    isDesktop: boolean;
    platform: string;
    portableBaseDir: string;
    dataDir: string;
    mediaDir: string;
    recordingsDir: string;
    exportsDir: string;
  }>;
  openFolder: (target: string) => Promise<{ ok: boolean }>;
  readStorage: <T>(key: string) => Promise<T | null>;
  writeStorage: (key: string, data: unknown) => Promise<{ ok: boolean }>;
  pickMediaFiles: (options?: {
    kind?: 'all' | 'video' | 'audio';
    copyToPortable?: boolean;
  }) => Promise<
    Array<{
      name: string;
      filePath: string;
      mediaUrl: string;
      kind: 'video' | 'audio' | 'image';
      duration: number;
      hasAudio: boolean;
      width?: number;
      height?: number;
    }>
  >;
  saveRecording: (payload: {
    base64Audio: string;
    title: string;
    fallbackDuration: number;
  }) => Promise<{
    name: string;
    filePath: string;
    mediaUrl: string;
    kind: 'audio';
    duration: number;
    hasAudio: boolean;
  }>;
  saveGeneratedFile: (payload: {
    base64Data: string;
    fileName: string;
    kind: 'video' | 'audio' | 'image';
  }) => Promise<{
    name: string;
    filePath: string;
    mediaUrl: string;
    kind: 'video' | 'audio' | 'image';
    duration: number;
    hasAudio: boolean;
    width?: number;
    height?: number;
  }>;
  listOllamaModels: (baseUrl: string) => Promise<{
    ok: boolean;
    models: string[];
    error?: string;
  }>;
  generateAI: (req: {
    provider: string;
    apiKey?: string;
    model?: string;
    ollamaUrl?: string;
    systemPrompt?: string;
    userPrompt: string;
  }) => Promise<{ text: string }>;
  pickExportPath: (defaultFileName: string) => Promise<string | null>;
  renderMp4: (job: unknown) => Promise<{ ok: boolean; outputPath: string }>;
  onExportProgress: (callback: (pct: number) => void) => () => void;
}

declare global {
  interface Window {
    studioDesktop?: StudioDesktopAPI;
  }
}

export function isDesktopApp(): boolean {
  return Boolean(typeof window !== 'undefined' && window.studioDesktop?.isDesktop);
}

export async function getPortableEnvInfo() {
  if (window.studioDesktop) {
    return window.studioDesktop.getPortableInfo();
  }
  return {
    isDesktop: false,
    platform: 'web-preview',
    portableBaseDir: './Estudio-Flowsvaldim',
    dataDir: './Estudio-Flowsvaldim-Dados',
    mediaDir: './Estudio-Flowsvaldim-Dados/midia',
    recordingsDir: './Estudio-Flowsvaldim-Dados/gravacoes',
    exportsDir: './Estudio-Flowsvaldim-Dados/exportados',
  };
}

export async function loadPortableData<T>(key: string, fallback: T): Promise<T> {
  try {
    if (window.studioDesktop) {
      const data = await window.studioDesktop.readStorage<T>(key);
      return data !== null && data !== undefined ? data : fallback;
    }
    const raw = localStorage.getItem(`flowsvaldim_${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function savePortableData<T>(key: string, value: T): Promise<void> {
  if (window.studioDesktop) {
    await window.studioDesktop.writeStorage(key, value);
    return;
  }
  try {
    localStorage.setItem(`flowsvaldim_${key}`, JSON.stringify(value));
  } catch {
    // Ignore quota errors in preview mode
  }
}

export async function openPortableFolder(target: string): Promise<void> {
  if (window.studioDesktop) {
    await window.studioDesktop.openFolder(target);
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}
