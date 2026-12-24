import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * Resolve the active Estúdio Flowsvaldim portable data directory.
 * Priority:
 * 1. CLI flag --data-dir <path>
 * 2. Environment variable FLOWSVALDIM_DATA_DIR
 * 3. Existing Estudio-Flowsvaldim-Dados in Documents or next to repository
 * 4. Default ./Estudio-Flowsvaldim-Dados inside repository root
 */
export function resolveDataDir(argv = process.argv.slice(2)) {
  const flagIdx = argv.indexOf('--data-dir');
  if (flagIdx !== -1 && argv[flagIdx + 1]) {
    return path.resolve(argv[flagIdx + 1]);
  }

  if (process.env.FLOWSVALDIM_DATA_DIR && process.env.FLOWSVALDIM_DATA_DIR.trim()) {
    return path.resolve(process.env.FLOWSVALDIM_DATA_DIR.trim());
  }

  const candidates = [
    path.join(REPO_ROOT, 'Estudio-Flowsvaldim-Dados'),
    path.join(REPO_ROOT, 'release', 'Estudio-Flowsvaldim-Dados'),
    path.join(os.homedir(), 'Documents', 'Estudio-Flowsvaldim-Dados'),
    path.join(os.homedir(), 'Documentos', 'Estudio-Flowsvaldim-Dados'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

export function ensureDataDirs(dataDir) {
  const dirs = {
    dataDir,
    mediaDir: path.join(dataDir, 'midia'),
    recordingsDir: path.join(dataDir, 'gravacoes'),
    exportsDir: path.join(dataDir, 'exportados'),
  };
  fs.mkdirSync(dirs.mediaDir, { recursive: true });
  fs.mkdirSync(dirs.recordingsDir, { recursive: true });
  fs.mkdirSync(dirs.exportsDir, { recursive: true });
  return dirs;
}

export function readJsonKey(dataDir, key, fallback) {
  const safeName = String(key).replace(/[^a-zA-Z0-9_-]/g, '');
  const jsonPath = path.join(dataDir, `${safeName}.json`);
  if (!fs.existsSync(jsonPath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJsonKey(dataDir, key, data) {
  ensureDataDirs(dataDir);
  const safeName = String(key).replace(/[^a-zA-Z0-9_-]/g, '');
  const jsonPath = path.join(dataDir, `${safeName}.json`);
  const tmpPath = `${jsonPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, jsonPath);
  return jsonPath;
}

export function estimateSpeechSeconds(text) {
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (words === 0) return 0;
  return Math.max(3, Math.round(words / 2.33));
}

export function countScriptWords(script) {
  const fullSpeech = (script.blocks || []).map((b) => b.speech || '').join(' ');
  return fullSpeech.trim().split(/\s+/).filter(Boolean).length;
}

export function estimateScriptDurationSeconds(script) {
  return (script.blocks || []).reduce(
    (acc, b) => acc + estimateSpeechSeconds(b.speech || ''),
    0
  );
}

/**
 * Safely read channel profile without ever leaking cloud API keys to external MCP prompts/logs.
 */
export function getSafeChannelProfile(dataDir) {
  const raw = readJsonKey(dataDir, 'configuracoes', {});
  return {
    channelName: raw.channelName || 'Canal do Criador',
    channelNiche: raw.channelNiche || 'Tecnologia, Dicas Práticas e Curiosidades',
    defaultTone: raw.defaultTone || 'Conversacional, dinâmico e direto ao ponto',
    aiProvider: raw.aiProvider || 'offline',
    copyMediaToPortableFolder: raw.copyMediaToPortableFolder !== false,
    dataDir,
  };
}

/**
 * Generates synchronized CaptionItem entries from a ScriptDocument,
 * mirroring the exact chunking and timing logic used by src/App.tsx.
 */
export function buildCaptionsFromScript(script, targetDurationSec) {
  const phrases = [];

  for (const block of script.blocks || []) {
    const speech = String(block.speech || '').trim();
    if (!speech) continue;

    const sentences = speech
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
  const now = Date.now();
  return phrases.map((text, idx) => {
    const share = wordCounts[idx] / totalWords;
    const dur = Math.max(1.4, Number((totalTime * share).toFixed(2)));
    const item = {
      id: `cap-mcp-${now}-${idx}`,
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

export function listLocalMediaFolder(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const fullPath = path.join(dirPath, entry.name);
      const stat = fs.statSync(fullPath);
      return {
        name: entry.name,
        filePath: fullPath,
        sizeBytes: stat.size,
        sizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)),
        updatedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getOrCreateActiveProject(dataDir) {
  const existing = readJsonKey(dataDir, 'projeto_ativo', null);
  if (existing && typeof existing === 'object') {
    return existing;
  }
  return {
    id: 'proj-padrao',
    name: 'Projeto — Estúdio Flowsvaldim',
    aspectRatio: '16:9',
    assets: [],
    clips: [],
    captions: [],
    updatedAt: new Date().toISOString(),
  };
}
