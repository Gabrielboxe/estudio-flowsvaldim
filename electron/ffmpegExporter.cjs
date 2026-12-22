const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Resolve bundled or system ffmpeg / ffprobe binaries.
 * On packaged Windows app, binaries live in resources/bin/ffmpeg.exe.
 */
function resolveBinary(binName, resourcesPath) {
  const isWin = process.platform === 'win32';
  const exe = isWin ? `${binName}.exe` : binName;

  const candidates = [];
  if (resourcesPath) {
    candidates.push(path.join(resourcesPath, 'bin', exe));
  }
  candidates.push(
    path.join(__dirname, '..', 'bin', isWin ? 'win32' : process.platform, exe),
    path.join(__dirname, '..', 'bin', exe)
  );

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return exe; // fallback to system PATH
}

/**
 * Probe a media file with ffprobe to extract duration, dimensions, and stream presence.
 */
function probeMedia(filePath, resourcesPath) {
  const ffprobeBin = resolveBinary('ffprobe', resourcesPath);
  return new Promise((resolve) => {
    const ext = path.extname(filePath).toLowerCase();
    const isImage = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext);

    const proc = spawn(ffprobeBin, [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath,
    ]);

    let stdout = '';
    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    proc.on('error', () => {
      resolve({
        duration: isImage ? 5 : 10,
        hasVideo: isImage || ['.mp4', '.mov', '.mkv', '.webm', '.avi'].includes(ext),
        hasAudio: !isImage,
        width: 1920,
        height: 1080,
      });
    });

    proc.on('close', () => {
      try {
        const parsed = JSON.parse(stdout || '{}');
        const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
        const videoStream = streams.find((s) => s.codec_type === 'video');
        const audioStream = streams.find((s) => s.codec_type === 'audio');
        const rawDur = parseFloat(
          (parsed.format && parsed.format.duration) ||
          (videoStream && videoStream.duration) ||
          (audioStream && audioStream.duration) ||
          '0'
        );

        resolve({
          duration: isImage ? 5 : (Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 5),
          hasVideo: Boolean(videoStream) || isImage,
          hasAudio: Boolean(audioStream) && !isImage,
          width: (videoStream && videoStream.width) || 1920,
          height: (videoStream && videoStream.height) || 1080,
        });
      } catch {
        resolve({
          duration: isImage ? 5 : 10,
          hasVideo: true,
          hasAudio: !isImage,
          width: 1920,
          height: 1080,
        });
      }
    });
  });
}

/**
 * Convert recorded WebM/Opus audio blob buffer to standard PCM WAV for instant scrubbing.
 */
function convertBufferToWav(inputBuffer, targetWavPath, resourcesPath) {
  const ffmpegBin = resolveBinary('ffmpeg', resourcesPath);
  const tempInput = path.join(
    os.tmpdir(),
    `flowsvaldim-rec-${Date.now()}-${Math.random().toString(36).slice(2)}.webm`
  );
  fs.writeFileSync(tempInput, inputBuffer);

  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBin, [
      '-y',
      '-i', tempInput,
      '-vn',
      '-acodec', 'pcm_s16le',
      '-ar', '44100',
      '-ac', '2',
      targetWavPath,
    ]);

    let stderr = '';
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
    });

    proc.on('error', (err) => {
      try { fs.unlinkSync(tempInput); } catch {}
      reject(err);
    });

    proc.on('close', (code) => {
      try { fs.unlinkSync(tempInput); } catch {}
      if (code === 0 && fs.existsSync(targetWavPath)) {
        resolve(targetWavPath);
      } else {
        reject(new Error(`Falha ao converter gravação WAV (código ${code}): ${stderr.slice(-300)}`));
      }
    });
  });
}

/**
 * Render multi-track timeline (video/image clips + multiple audio tracks + PNG caption overlays)
 * into an H.264 + AAC MP4 ready for YouTube upload.
 */
async function renderTimelineToMp4(job, resourcesPath, onProgress) {
  const ffmpegBin = resolveBinary('ffmpeg', resourcesPath);
  const W = job.width || 1920;
  const H = job.height || 1080;
  const fps = job.fps || 30;
  const totalDuration = Math.max(1, Number(job.totalDuration) || 5);
  const outputPath = job.outputPath;

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowsvaldim-export-'));

  try {
    const args = ['-y'];
    // Input 0: Solid studio dark canvas
    args.push(
      '-f', 'lavfi',
      '-i', `color=c=#0d0f13:s=${W}x${H}:r=${fps}:d=${totalDuration.toFixed(3)}`
    );
    // Input 1: Base stereo silence
    args.push(
      '-f', 'lavfi',
      '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'
    );

    let nextInputIndex = 2;
    const videoEntries = [];
    const audioEntries = [];
    const captionEntries = [];

    const sortedVideos = [...(job.videoClips || [])]
      .filter((c) => c && c.filePath && fs.existsSync(c.filePath) && c.duration > 0.04)
      .sort((a, b) => a.startTime - b.startTime);

    for (const clip of sortedVideos) {
      const probe = await probeMedia(clip.filePath, resourcesPath);
      const idx = nextInputIndex++;
      if (clip.kind === 'image') {
        args.push('-loop', '1', '-t', (clip.duration + 0.25).toFixed(3), '-i', clip.filePath);
      } else {
        args.push('-i', clip.filePath);
      }
      videoEntries.push({ clip, idx, probe });

      if (clip.kind !== 'image' && probe.hasAudio && !clip.muted && (clip.volume ?? 1) > 0.005) {
        audioEntries.push({
          idx,
          startTime: Math.max(0, Number(clip.startTime) || 0),
          duration: Math.max(0.05, Number(clip.duration) || 1),
          trimStart: Math.max(0, Number(clip.trimStart) || 0),
          volume: Number(clip.volume ?? 1),
          fadeIn: Math.max(0, Number(clip.fadeIn) || 0),
          fadeOut: Math.max(0, Number(clip.fadeOut) || 0),
          speed: Number(clip.speed) || 1,
        });
      }
    }

    const rawAudioClips = [...(job.audioClips || [])].filter(
      (c) => c && c.filePath && fs.existsSync(c.filePath) && !c.muted && (c.volume ?? 1) > 0.005 && c.duration > 0.04
    );

    for (const aClip of rawAudioClips) {
      const probe = await probeMedia(aClip.filePath, resourcesPath);
      if (!probe.hasAudio) continue;
      const idx = nextInputIndex++;
      args.push('-i', aClip.filePath);
      audioEntries.push({
        idx,
        startTime: Math.max(0, Number(aClip.startTime) || 0),
        duration: Math.max(0.05, Number(aClip.duration) || 1),
        trimStart: Math.max(0, Number(aClip.trimStart) || 0),
        volume: Number(aClip.volume ?? 1),
        fadeIn: Math.max(0, Number(aClip.fadeIn) || 0),
        fadeOut: Math.max(0, Number(aClip.fadeOut) || 0),
        speed: Number(aClip.speed) || 1,
      });
    }

    const rawCaptions = [...(job.captionOverlays || [])].filter(
      (c) => c && c.pngDataUrl && c.duration > 0.04
    );

    for (let i = 0; i < rawCaptions.length; i++) {
      const cap = rawCaptions[i];
      const base64 = cap.pngDataUrl.replace(/^data:image\/png;base64,/, '');
      const pngPath = path.join(tempDir, `caption_${i}.png`);
      fs.writeFileSync(pngPath, Buffer.from(base64, 'base64'));
      const idx = nextInputIndex++;
      args.push('-loop', '1', '-t', (cap.duration + 0.25).toFixed(3), '-i', pngPath);
      captionEntries.push({ cap, idx });
    }

    // Build filter_complex script
    const filters = [];
    filters.push(`[0:v]format=yuv420p[vstep0]`);
    let vStep = 0;

    for (let i = 0; i < videoEntries.length; i++) {
      const { clip, idx } = videoEntries[i];
      const start = Math.max(0, Number(clip.startTime) || 0);
      const dur = Math.max(0.05, Number(clip.duration) || 1);
      const end = start + dur;
      const trimStart = Math.max(0, Number(clip.trimStart) || 0);
      const speed = Math.min(2, Math.max(0.5, Number(clip.speed) || 1));

      if (clip.kind === 'image') {
        filters.push(
          `[${idx}:v]trim=start=0:duration=${dur.toFixed(3)},setpts=PTS-STARTPTS+${start.toFixed(3)}/TB,` +
          `scale=${W}:${H}:force_original_aspect_ratio=decrease,` +
          `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=#0d0f13,setsar=1,format=rgba[vclip${i}]`
        );
      } else {
        const srcDur = dur * speed;
        filters.push(
          `[${idx}:v]trim=start=${trimStart.toFixed(3)}:duration=${srcDur.toFixed(3)},` +
          `setpts=(PTS-STARTPTS)/${speed.toFixed(3)}+${start.toFixed(3)}/TB,` +
          `scale=${W}:${H}:force_original_aspect_ratio=decrease,` +
          `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=#0d0f13,setsar=1,format=rgba[vclip${i}]`
        );
      }

      filters.push(
        `[vstep${vStep}][vclip${i}]overlay=0:0:eof_action=pass:` +
        `enable='between(t,${start.toFixed(3)},${end.toFixed(3)})'[vstep${vStep + 1}]`
      );
      vStep++;
    }

    for (let j = 0; j < captionEntries.length; j++) {
      const { cap, idx } = captionEntries[j];
      const start = Math.max(0, Number(cap.startTime) || 0);
      const dur = Math.max(0.05, Number(cap.duration) || 1);
      const end = start + dur;

      filters.push(
        `[${idx}:v]trim=start=0:duration=${dur.toFixed(3)},` +
        `setpts=PTS-STARTPTS+${start.toFixed(3)}/TB,scale=${W}:${H},format=rgba[vcap${j}]`
      );
      filters.push(
        `[vstep${vStep}][vcap${j}]overlay=0:0:eof_action=pass:` +
        `enable='between(t,${start.toFixed(3)},${end.toFixed(3)})'[vstep${vStep + 1}]`
      );
      vStep++;
    }

    filters.push(`[vstep${vStep}]format=yuv420p[vout]`);

    // Audio chain
    filters.push(
      `[1:a]atrim=0:${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS,` +
      `aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[abase]`
    );
    const mixInputs = ['[abase]'];

    for (let k = 0; k < audioEntries.length; k++) {
      const a = audioEntries[k];
      const speed = Math.min(2, Math.max(0.5, a.speed || 1));
      const srcDur = a.duration * speed;
      const parts = [
        `atrim=start=${a.trimStart.toFixed(3)}:duration=${srcDur.toFixed(3)}`,
        `asetpts=PTS-STARTPTS`,
      ];
      if (Math.abs(speed - 1) > 0.01) {
        parts.push(`atempo=${speed.toFixed(3)}`);
      }
      parts.push(`volume=${a.volume.toFixed(3)}`);
      if (a.fadeIn > 0.01) {
        const fi = Math.min(a.fadeIn, a.duration);
        parts.push(`afade=t=in:st=0:d=${fi.toFixed(3)}`);
      }
      if (a.fadeOut > 0.01) {
        const fo = Math.min(a.fadeOut, a.duration);
        const st = Math.max(0, a.duration - fo);
        parts.push(`afade=t=out:st=${st.toFixed(3)}:d=${fo.toFixed(3)}`);
      }
      parts.push(`aresample=44100`, `aformat=sample_fmts=fltp:channel_layouts=stereo`);
      if (a.startTime > 0.005) {
        const delayMs = Math.round(a.startTime * 1000);
        parts.push(`adelay=${delayMs}:all=1`);
      }

      const label = `abranch${k}`;
      filters.push(`[${a.idx}:a]${parts.join(',')}[${label}]`);
      mixInputs.push(`[${label}]`);
    }

    if (mixInputs.length === 1) {
      filters.push(`[abase]acopy[aout]`);
    } else {
      filters.push(
        `${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0[aout]`
      );
    }

    const filterScriptPath = path.join(tempDir, 'filter_complex.txt');
    fs.writeFileSync(filterScriptPath, filters.join(';\n'), 'utf8');

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    args.push(
      '-filter_complex_script', filterScriptPath,
      '-map', '[vout]',
      '-map', '[aout]',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '21',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-movflags', '+faststart',
      '-t', totalDuration.toFixed(3),
      outputPath
    );

    await new Promise((resolve, reject) => {
      const proc = spawn(ffmpegBin, args);
      let stderrLog = '';

      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        stderrLog += text;
        const match = text.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
        if (match && typeof onProgress === 'function') {
          const secs =
            parseInt(match[1], 10) * 3600 +
            parseInt(match[2], 10) * 60 +
            parseFloat(match[3]);
          const pct = Math.min(99, Math.max(1, Math.round((secs / totalDuration) * 100)));
          onProgress(pct);
        }
      });

      proc.on('error', (err) => reject(err));
      proc.on('close', (code) => {
        if (code === 0 && fs.existsSync(outputPath)) {
          if (typeof onProgress === 'function') onProgress(100);
          resolve();
        } else {
          reject(
            new Error(`Erro ao exportar MP4 com FFmpeg (código ${code}):\n${stderrLog.slice(-600)}`)
          );
        }
      });
    });

    return { ok: true, outputPath };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

module.exports = {
  resolveBinary,
  probeMedia,
  convertBufferToWav,
  renderTimelineToMp4,
};
