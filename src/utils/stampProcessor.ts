import { StampBlendMode } from '../types/itinerary';

export type StampCropShape = 'square' | 'circle' | 'rect';

export interface StampProcessOptions {
  mode: StampBlendMode; // 'ink' (transparent alpha paper-cleaned) | 'original' (preserve full colors/paper)
  cropShape: StampCropShape;
  rotationDeg: number; // -180..180
  zoom: number; // 1.0..3.0
  panX: number; // -0.5..0.5 (fraction of output width)
  panY: number; // -0.5..0.5 (fraction of output height)
  paperClean: number; // 0..100 (higher = lifts yellow/grey paper more aggressively to transparent)
  inkBoost: number; // 0..100 (higher = deepens ink contrast & richness)
}

export const DEFAULT_INK_STAMP_OPTIONS: StampProcessOptions = {
  mode: 'ink',
  cropShape: 'square',
  rotationDeg: 0,
  zoom: 1.08,
  panX: 0,
  panY: 0,
  paperClean: 62,
  inkBoost: 45,
};

export const DEFAULT_ORIGINAL_STAMP_OPTIONS: StampProcessOptions = {
  mode: 'original',
  cropShape: 'rect',
  rotationDeg: 0,
  zoom: 1.0,
  panX: 0,
  panY: 0,
  paperClean: 0,
  inkBoost: 15,
};

export interface ProcessedStampResult {
  dataUrl: string;
  file: File;
  width: number;
  height: number;
  bytes: number;
}

/**
 * Pure pixel-level paper normalization, true alpha transparency knockout, & ink enhancement
 * (zero external deps, 100% offline).
 *
 * Uses per-channel 88th-percentile white-point estimation so warm/yellowish notebook paper
 * under station lighting normalizes cleanly to pure transparent alpha (`alpha = 0`), while
 * preserving true vermilion/indigo/green/black ink hues and organic hand-stamped edges.
 * True alpha transparency works across all CSS stacking contexts, 3D book page flips, and
 * html2canvas PNG exports without leaving white squares on archival cream passport paper.
 */
export function applyStampPixelFilter(
  data: Uint8ClampedArray,
  mode: StampBlendMode,
  paperClean: number,
  inkBoost: number
): void {
  const clean = Math.max(0, Math.min(100, paperClean)) / 100;
  const boost = Math.max(0, Math.min(100, inkBoost)) / 100;

  if (mode === 'original' && clean <= 0.01 && boost <= 0.01) {
    return;
  }

  // Build 256-bin histograms per channel (sampling every 2nd opaque pixel for speed)
  const histR = new Uint32Array(256);
  const histG = new Uint32Array(256);
  const histB = new Uint32Array(256);
  let sampleCount = 0;

  for (let i = 0; i < data.length; i += 8) {
    if (data[i + 3] < 200) continue;
    histR[data[i]]++;
    histG[data[i + 1]]++;
    histB[data[i + 2]]++;
    sampleCount++;
  }

  if (sampleCount === 0) return;

  const findPercentile = (hist: Uint32Array, pct: number): number => {
    const target = sampleCount * pct;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };

  // Estimate paper background color from 88th percentile (clamped so dense dark stamps don't blow out)
  const rawWhiteR = Math.max(115, findPercentile(histR, 0.88));
  const rawWhiteG = Math.max(115, findPercentile(histG, 0.88));
  const rawWhiteB = Math.max(115, findPercentile(histB, 0.88));

  // Blend toward true white-point based on `clean` strength
  const wbStrength = mode === 'ink' ? Math.min(1, 0.48 + clean * 0.52) : clean * 0.45;
  const wpR = 255 - (255 - rawWhiteR) * wbStrength;
  const wpG = 255 - (255 - rawWhiteG) * wbStrength;
  const wpB = 255 - (255 - rawWhiteB) * wbStrength;

  // White-clip ceiling: lifts faint paper fibers & reverse-page bleed-through cleanly to transparent
  const whiteCutoff = mode === 'ink' ? 0.99 - clean * 0.24 : 1.0 - clean * 0.08;
  // Soft feather width prevents jagged 1-bit aliasing around rubber stamp edges
  const feather = mode === 'ink' ? 0.16 : 0.1;
  // Gamma > 1 deepens ink strokes without crushing hand-stamped texture
  const gamma = mode === 'ink' ? 1.0 + boost * 0.85 : 1.0 + boost * 0.28;
  // Saturation lift keeps red/blue/green/purple stamp inks vivid on warm archival paper
  const satBoost = mode === 'ink' ? 1.0 + boost * 0.45 : 1.0 + boost * 0.16;

  for (let i = 0; i < data.length; i += 4) {
    const srcAlpha = data[i + 3];
    if (srcAlpha === 0) continue;

    // 1. Per-channel white-point normalization
    let r = Math.min(1, data[i] / wpR);
    let g = Math.min(1, data[i + 1] / wpG);
    let b = Math.min(1, data[i + 2] / wpB);

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const minCh = Math.min(r, g, b);
    // Combine luminance and min-channel so vivid bright inks (vermilion, sky indigo) stay opaque
    const paperScore = lum * 0.65 + minCh * 0.35;

    if (mode === 'ink') {
      if (paperScore >= whiteCutoff) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = 0;
        continue;
      }

      let outAlpha = srcAlpha / 255;
      if (paperScore > whiteCutoff - feather) {
        const t = (paperScore - (whiteCutoff - feather)) / feather;
        const smooth = t * t * (3 - 2 * t);
        outAlpha *= 1 - smooth;
      }

      // Deepen & saturate real ink pixels
      r = Math.pow(Math.max(0, r), gamma);
      g = Math.pow(Math.max(0, g), gamma);
      b = Math.pow(Math.max(0, b), gamma);

      if (satBoost > 1.001) {
        const l2 = 0.299 * r + 0.587 * g + 0.114 * b;
        r = Math.max(0, Math.min(1, l2 + (r - l2) * satBoost));
        g = Math.max(0, Math.min(1, l2 + (g - l2) * satBoost));
        b = Math.max(0, Math.min(1, l2 + (b - l2) * satBoost));
      }

      data[i] = Math.round(r * 255);
      data[i + 1] = Math.round(g * 255);
      data[i + 2] = Math.round(b * 255);
      data[i + 3] = Math.round(Math.max(0, Math.min(1, outAlpha)) * 255);
      continue;
    }

    // Original mode (Goshuin / illustrated stamps): keep opaque with subtle lift/contrast if requested
    if (paperScore >= whiteCutoff) {
      r = 1;
      g = 1;
      b = 1;
    } else if (paperScore > whiteCutoff - feather) {
      const t = (paperScore - (whiteCutoff - feather)) / feather;
      const smooth = t * t * (3 - 2 * t);
      r = r + (1 - r) * smooth;
      g = g + (1 - g) * smooth;
      b = b + (1 - b) * smooth;
    }

    r = Math.pow(Math.max(0, r), gamma);
    g = Math.pow(Math.max(0, g), gamma);
    b = Math.pow(Math.max(0, b), gamma);

    if (satBoost > 1.001) {
      const l2 = 0.299 * r + 0.587 * g + 0.114 * b;
      r = Math.max(0, Math.min(1, l2 + (r - l2) * satBoost));
      g = Math.max(0, Math.min(1, l2 + (g - l2) * satBoost));
      b = Math.max(0, Math.min(1, l2 + (b - l2) * satBoost));
    }

    data[i] = Math.round(r * 255);
    data[i + 1] = Math.round(g * 255);
    data[i + 2] = Math.round(b * 255);
  }
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load stamp image'));
    img.src = src;
  });
}

/**
 * Renders the cropped, rotated, paper-cleaned commemorative stamp onto a target canvas.
 */
export function renderStampToCanvas(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  options: StampProcessOptions,
  outputBaseSize = 840
): { width: number; height: number } {
  const width = outputBaseSize;
  const height = options.cropShape === 'rect' ? Math.round(outputBaseSize * 1.28) : outputBaseSize;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { width, height };

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (options.mode === 'original') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
  }

  if (options.cropShape === 'circle') {
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.485, 0, Math.PI * 2);
    ctx.clip();
  }

  // Cover-fit source image inside target viewport, then apply zoom, pan, and rotation
  const imgW = img.naturalWidth || img.width || 1;
  const imgH = img.naturalHeight || img.height || 1;
  const coverScale = Math.max(width / imgW, height / imgH);
  const scale = coverScale * Math.max(0.6, Math.min(3.5, options.zoom));

  ctx.translate(width / 2 + options.panX * width, height / 2 + options.panY * height);
  ctx.rotate((options.rotationDeg * Math.PI) / 180);
  ctx.drawImage(img, (-imgW * scale) / 2, (-imgH * scale) / 2, imgW * scale, imgH * scale);
  ctx.restore();

  // Apply pixel-level paper cleaning & alpha knockout
  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    applyStampPixelFilter(imgData.data, options.mode, options.paperClean, options.inkBoost);
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Tainted cross-origin canvas fallback: returns cleanly cropped/rotated canvas
  }

  // Ensure area outside circular crop stays cleanly masked
  if (options.cropShape === 'circle') {
    ctx.save();
    ctx.globalCompositeOperation = options.mode === 'ink' ? 'destination-in' : 'source-over';
    if (options.mode === 'ink') {
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.485, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.485, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
    }
    ctx.restore();
  }

  return { width, height };
}

/**
 * Exports a processed stamp image preserving full 8-bit alpha transparency in `'ink'` mode
 * (WebP with automatic PNG fallback) and compact JPEG in `'original'` mode.
 */
export async function processStampImage(
  sourceUrl: string,
  options: StampProcessOptions,
  fileBaseName = 'hiyori-stamp'
): Promise<ProcessedStampResult> {
  const img = await loadImageElement(sourceUrl);
  const canvas = document.createElement('canvas');
  const { width, height } = renderStampToCanvas(img, canvas, options, 900);

  const wantAlpha = options.mode === 'ink';
  let dataUrl = '';
  let mime = 'image/jpeg';
  let ext = 'jpg';

  if (wantAlpha) {
    const webpUrl = canvas.toDataURL('image/webp', 0.9);
    if (webpUrl.startsWith('data:image/webp')) {
      dataUrl = webpUrl;
      mime = 'image/webp';
      ext = 'webp';
    } else {
      dataUrl = canvas.toDataURL('image/png');
      mime = 'image/png';
      ext = 'png';
    }
  } else {
    dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    mime = 'image/jpeg';
    ext = 'jpg';
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to encode stamp image'));
      },
      mime,
      mime === 'image/png' ? undefined : 0.9
    );
  });

  const safeBase = fileBaseName.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'hiyori-stamp';
  const file = new File([blob], `${safeBase}-${Date.now()}.${ext}`, {
    type: blob.type || mime,
    lastModified: Date.now(),
  });

  return {
    dataUrl,
    file,
    width,
    height,
    bytes: blob.size,
  };
}
