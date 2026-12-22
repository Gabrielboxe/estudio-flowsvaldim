import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const targetDir = path.join(__dirname, '..', 'bin', 'win32');

const BINARIES = [
  {
    name: 'ffmpeg.exe',
    url: 'https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-win32-x64.gz',
  },
  {
    name: 'ffprobe.exe',
    url: 'https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffprobe-win32-x64.gz',
  },
];

async function ensureBinary({ name, url }) {
  const destPath = path.join(targetDir, name);
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1_000_000) {
    console.log(`[setup-ffmpeg] ${name} já presente.`);
    return;
  }

  console.log(`[setup-ffmpeg] Baixando ${name} para empacotamento Windows...`);
  fs.mkdirSync(targetDir, { recursive: true });

  const resp = await fetch(url);
  if (!resp.ok || !resp.body) {
    throw new Error(`Falha ao baixar ${url}: HTTP ${resp.status}`);
  }

  const gunzip = zlib.createGunzip();
  const out = fs.createWriteStream(destPath);
  await pipeline(Readable.fromWeb(resp.body), gunzip, out);
  console.log(`[setup-ffmpeg] ${name} pronto em ${destPath}`);
}

for (const bin of BINARIES) {
  await ensureBinary(bin);
}
