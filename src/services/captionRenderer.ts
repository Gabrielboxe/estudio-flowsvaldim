import type { CaptionItem } from '../types/studio';

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let currentLine = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${currentLine} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = words[i];
      }
    }
    lines.push(currentLine);
  }

  return lines.length > 0 ? lines : [''];
}

/**
 * Renders a styled CaptionItem onto a 2D Canvas context scaled proportionally to canvas height.
 * Used identically for live 60fps monitor preview and PNG overlay generation for FFmpeg MP4 export.
 */
export function drawCaptionOnCanvas(
  ctx: CanvasRenderingContext2D,
  caption: CaptionItem,
  canvasWidth: number,
  canvasHeight: number
): void {
  if (!caption.text.trim()) return;

  ctx.save();
  // Base fontSize is calibrated for 1080p height (or width on 9:16)
  const refDim = Math.min(canvasWidth, canvasHeight);
  const scale = refDim / 1080;
  const px = Math.max(16, Math.round((caption.fontSize || 48) * scale));
  const lineHeight = Math.round(px * 1.28);

  ctx.font = `700 ${px}px "Plus Jakarta Sans", -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxTextWidth = canvasWidth * 0.82;
  const lines = wrapLines(ctx, caption.text, maxTextWidth);

  let widestLine = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > widestLine) widestLine = w;
  }

  const totalTextHeight = lines.length * lineHeight;
  let centerY = canvasHeight * 0.84;
  if (caption.positionY === 'center') centerY = canvasHeight * 0.5;
  else if (caption.positionY === 'top') centerY = canvasHeight * 0.15;

  const boxPadX = Math.round(28 * scale);
  const boxPadY = Math.round(16 * scale);
  const boxW = widestLine + boxPadX * 2;
  const boxH = totalTextHeight + boxPadY * 2;
  const boxX = (canvasWidth - boxW) / 2;
  const boxY = centerY - boxH / 2;

  if (caption.preset === 'cinema-box') {
    ctx.fillStyle = 'rgba(10, 13, 19, 0.84)';
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, Math.round(14 * scale));
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.stroke();
  } else if (caption.preset === 'tarja-editorial') {
    ctx.fillStyle = 'rgba(13, 17, 24, 0.9)';
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, Math.round(10 * scale));
    ctx.fill();

    ctx.fillStyle = caption.accentColor || '#f05a30';
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, Math.max(6, Math.round(9 * scale)), boxH, Math.round(6 * scale));
    ctx.fill();
  } else if (caption.preset === 'destaque-shorts') {
    // High-contrast subtle pill glow + strong outline on text
    ctx.fillStyle = `${caption.accentColor || '#f05a30'}dd`;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, Math.round(16 * scale));
    ctx.fill();
  }

  // Draw text lines
  const firstLineY = centerY - ((lines.length - 1) * lineHeight) / 2;

  for (let i = 0; i < lines.length; i++) {
    const y = firstLineY + i * lineHeight;
    const line = lines[i];

    if (caption.preset === 'minimal-clean' || caption.preset === 'destaque-shorts') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = Math.round(12 * scale);
      ctx.shadowOffsetY = Math.round(3 * scale);
      ctx.lineWidth = Math.max(2, Math.round(6 * scale));
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.82)';
      ctx.lineJoin = 'round';
      ctx.strokeText(line, canvasWidth / 2, y);
    }

    ctx.fillStyle = caption.textColor || '#ffffff';
    ctx.fillText(line, canvasWidth / 2, y);
  }

  ctx.restore();
}

/**
 * Generates a full-frame transparent PNG Data URL for a single CaptionItem at exact export resolution.
 */
export function renderCaptionOverlayPng(
  caption: CaptionItem,
  width: number,
  height: number
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, width, height);
  drawCaptionOnCanvas(ctx, caption, width, height);
  return canvas.toDataURL('image/png');
}
