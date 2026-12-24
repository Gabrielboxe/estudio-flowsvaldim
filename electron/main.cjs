const { app, BrowserWindow, ipcMain, dialog, protocol, shell, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { probeMedia, convertBufferToWav, renderTimelineToMp4 } = require('./ffmpegExporter.cjs');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'studio-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

function isDirWritable(dirPath) {
  try {
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function resolvePortableBaseDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (app.isPackaged) {
    const exeDir = path.dirname(app.getPath('exe'));
    if (isDirWritable(exeDir)) {
      return exeDir;
    }
    // Fallback when installed in a read-only system folder (e.g. Program Files)
    return app.getPath('documents');
  }
  return process.cwd();
}

const portableBaseDir = resolvePortableBaseDir();
const portableDataDir = path.join(portableBaseDir, 'Estudio-Flowsvaldim-Dados');
const mediaDir = path.join(portableDataDir, 'midia');
const recordingsDir = path.join(portableDataDir, 'gravacoes');
const exportsDir = path.join(portableDataDir, 'exportados');

fs.mkdirSync(mediaDir, { recursive: true });
fs.mkdirSync(recordingsDir, { recursive: true });
fs.mkdirSync(exportsDir, { recursive: true });

// Keep Chromium userData inside the portable folder so zero trace is left on host PCs
app.setPath('userData', path.join(portableDataDir, '.cache-sistema'));

const MIME_BY_EXT = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function toMediaUrl(filePath) {
  return `studio-media://local/file?path=${encodeURIComponent(filePath)}`;
}

let mainWindow = null;

function createMainWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#12151b',
    title: 'Estúdio Flowsvaldim — Criador Portátil para YouTube',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  // Ensure microphone permissions work smoothly in portable desktop mode
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'clipboard-read' || permission === 'clipboard-sanitized-write') {
      callback(true);
      return;
    }
    callback(false);
  });

  // Stream local video/audio files with full HTTP Range support for smooth timeline scrubbing
  protocol.handle('studio-media', async (request) => {
    try {
      const reqUrl = new URL(request.url);
      const filePath = reqUrl.searchParams.get('path');
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('Arquivo não encontrado', { status: 404 });
      }

      const stat = fs.statSync(filePath);
      const totalSize = stat.size;
      const ext = path.extname(filePath).toLowerCase();
      const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
      const rangeHeader = request.headers.get('range') || request.headers.get('Range');

      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(totalSize - 1, parseInt(match[2], 10)) : totalSize - 1;
          const chunkSize = Math.max(0, end - start + 1);
          const nodeStream = fs.createReadStream(filePath, { start, end });

          return new Response(Readable.toWeb(nodeStream), {
            status: 206,
            headers: {
              'Content-Type': mimeType,
              'Content-Length': String(chunkSize),
              'Content-Range': `bytes ${start}-${end}/${totalSize}`,
              'Accept-Ranges': 'bytes',
            },
          });
        }
      }

      const fullStream = fs.createReadStream(filePath);
      return new Response(Readable.toWeb(fullStream), {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Content-Length': String(totalSize),
          'Accept-Ranges': 'bytes',
        },
      });
    } catch (err) {
      return new Response(String(err), { status: 500 });
    }
  });

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// ==================== IPC HANDLERS ====================

ipcMain.handle('portable:getInfo', () => ({
  isDesktop: true,
  platform: process.platform,
  portableBaseDir,
  dataDir: portableDataDir,
  mediaDir,
  recordingsDir,
  exportsDir,
}));

ipcMain.handle('portable:openFolder', async (_event, target) => {
  let folderPath = portableDataDir;
  if (target === 'exports') folderPath = exportsDir;
  else if (target === 'media') folderPath = mediaDir;
  else if (target === 'recordings') folderPath = recordingsDir;
  else if (typeof target === 'string' && fs.existsSync(target)) {
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) {
      shell.showItemInFolder(target);
      return { ok: true };
    }
    folderPath = target;
  }
  await shell.openPath(folderPath);
  return { ok: true };
});

ipcMain.handle('storage:read', (_event, key) => {
  const safeName = String(key).replace(/[^a-zA-Z0-9_-]/g, '');
  const jsonPath = path.join(portableDataDir, `${safeName}.json`);
  if (!fs.existsSync(jsonPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  } catch {
    return null;
  }
});

ipcMain.handle('storage:write', (_event, key, data) => {
  const safeName = String(key).replace(/[^a-zA-Z0-9_-]/g, '');
  const jsonPath = path.join(portableDataDir, `${safeName}.json`);
  const tempPath = `${jsonPath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, jsonPath);
  return { ok: true };
});

ipcMain.handle('media:pickFiles', async (_event, options = {}) => {
  const copyToPortable = options.copyToPortable !== false;
  const filterKind = options.kind || 'all';

  const filters = [];
  if (filterKind === 'video') {
    filters.push({ name: 'Vídeos e Imagens', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'png', 'jpg', 'jpeg', 'webp'] });
  } else if (filterKind === 'audio') {
    filters.push({ name: 'Áudios', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'webm'] });
  } else {
    filters.push(
      { name: 'Mídias Suportadas', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'png', 'jpg', 'jpeg', 'webp'] },
      { name: 'Vídeos', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] },
      { name: 'Áudios', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg'] },
      { name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp'] }
    );
  }

  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Importar Mídia para o Estúdio',
    properties: ['openFile', 'multiSelections'],
    filters,
  });

  if (result.canceled || !result.filePaths.length) {
    return [];
  }

  const resourcesPath = app.isPackaged ? process.resourcesPath : null;
  const items = [];

  for (const srcPath of result.filePaths) {
    let finalPath = srcPath;
    const baseName = path.basename(srcPath);
    const ext = path.extname(srcPath).toLowerCase();

    if (copyToPortable && !srcPath.startsWith(portableDataDir)) {
      const safeBase = `${Date.now()}-${baseName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      finalPath = path.join(mediaDir, safeBase);
      fs.copyFileSync(srcPath, finalPath);
    }

    const meta = await probeMedia(finalPath, resourcesPath);
    const isImage = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext);
    const isAudioOnly = ['.mp3', '.wav', '.m4a', '.aac', '.ogg'].includes(ext) || (!meta.hasVideo && meta.hasAudio);

    items.push({
      name: baseName,
      filePath: finalPath,
      mediaUrl: toMediaUrl(finalPath),
      kind: isImage ? 'image' : (isAudioOnly ? 'audio' : 'video'),
      duration: meta.duration,
      hasAudio: meta.hasAudio,
      width: meta.width,
      height: meta.height,
    });
  }

  return items;
});

ipcMain.handle('media:saveRecording', async (_event, payload) => {
  const { base64Audio, title } = payload;
  const buffer = Buffer.from(base64Audio, 'base64');
  const slug = String(title || 'narracao')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'narracao';
  const wavName = `${slug}-${Date.now()}.wav`;
  const targetWav = path.join(recordingsDir, wavName);
  const resourcesPath = app.isPackaged ? process.resourcesPath : null;

  try {
    await convertBufferToWav(buffer, targetWav, resourcesPath);
    const meta = await probeMedia(targetWav, resourcesPath);
    return {
      name: wavName,
      filePath: targetWav,
      mediaUrl: toMediaUrl(targetWav),
      kind: 'audio',
      duration: meta.duration,
      hasAudio: true,
    };
  } catch {
    // Fallback to saving raw WebM if conversion fails
    const webmName = `${slug}-${Date.now()}.webm`;
    const targetWebm = path.join(recordingsDir, webmName);
    fs.writeFileSync(targetWebm, buffer);
    const meta = await probeMedia(targetWebm, resourcesPath);
    return {
      name: webmName,
      filePath: targetWebm,
      mediaUrl: toMediaUrl(targetWebm),
      kind: 'audio',
      duration: meta.duration || payload.fallbackDuration || 5,
      hasAudio: true,
    };
  }
});

ipcMain.handle('media:saveGeneratedFile', async (_event, payload) => {
  const { base64Data, fileName, kind } = payload;
  const safeName = `${Date.now()}-${String(fileName || 'midia.wav').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const targetPath = path.join(mediaDir, safeName);
  fs.writeFileSync(targetPath, Buffer.from(base64Data, 'base64'));
  const resourcesPath = app.isPackaged ? process.resourcesPath : null;
  const meta = await probeMedia(targetPath, resourcesPath);
  return {
    name: fileName || safeName,
    filePath: targetPath,
    mediaUrl: toMediaUrl(targetPath),
    kind: kind || 'audio',
    duration: meta.duration,
    hasAudio: meta.hasAudio,
    width: meta.width,
    height: meta.height,
  };
});

ipcMain.handle('ai:listOllamaModels', async (_event, baseUrl) => {
  const cleanUrl = String(baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  try {
    const resp = await fetch(`${cleanUrl}/api/tags`, { method: 'GET' });
    if (!resp.ok) return { ok: false, models: [], error: `HTTP ${resp.status}` };
    const json = await resp.json();
    const models = Array.isArray(json.models) ? json.models.map((m) => m.name) : [];
    return { ok: true, models };
  } catch (err) {
    return { ok: false, models: [], error: err.message };
  }
});

ipcMain.handle('ai:generate', async (_event, req) => {
  const { provider, apiKey, model, ollamaUrl, systemPrompt, userPrompt } = req;

  if (provider === 'gemini') {
    if (!apiKey) throw new Error('Informe sua chave de API do Google Gemini nas configurações.');
    const chosenModel = model || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(chosenModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.75 },
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error((data.error && data.error.message) || `Erro Gemini HTTP ${resp.status}`);
    }
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    return { text };
  }

  if (provider === 'openai' || provider === 'groq') {
    if (!apiKey) {
      throw new Error(`Informe sua chave de API (${provider === 'groq' ? 'Groq' : 'OpenAI'}) nas configurações.`);
    }
    const endpoint =
      provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
    const defaultModel = provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini';

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || defaultModel,
        temperature: 0.75,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error((data.error && data.error.message) || `Erro ${provider} HTTP ${resp.status}`);
    }
    const text = data?.choices?.[0]?.message?.content || '';
    return { text };
  }

  if (provider === 'ollama') {
    const cleanUrl = String(ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const resp = await fetch(`${cleanUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model || 'llama3.2',
        stream: false,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!resp.ok) {
      throw new Error(`Não foi possível conectar ao Ollama em ${cleanUrl} (HTTP ${resp.status}). Verifique se o Ollama está aberto.`);
    }
    const data = await resp.json();
    return { text: data?.message?.content || '' };
  }

  throw new Error(`Provedor de IA desconhecido: ${provider}`);
});

ipcMain.handle('export:pickSavePath', async (_event, defaultFileName) => {
  const safeDefault = path.join(exportsDir, defaultFileName || `video-youtube-${Date.now()}.mp4`);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar Vídeo MP4 para YouTube',
    defaultPath: safeDefault,
    filters: [{ name: 'Vídeo MP4 (H.264 + AAC)', extensions: ['mp4'] }],
  });
  if (result.canceled || !result.filePath) return null;
  return result.filePath.endsWith('.mp4') ? result.filePath : `${result.filePath}.mp4`;
});

ipcMain.handle('export:renderMp4', async (event, job) => {
  const resourcesPath = app.isPackaged ? process.resourcesPath : null;
  const res = await renderTimelineToMp4(job, resourcesPath, (pct) => {
    event.sender.send('export:progress', pct);
  });
  return res;
});
