import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ScanPageSpec {
  id: string;
  sourceUrl: string;
  rotation: 0 | 90 | 180 | 270;
  filter: 'color' | 'bw' | 'grayscale';
  contrast: number; // -50 to 50
  brightness: number; // -50 to 50
  crop: {
    top: number; // 0 to 40 (%)
    right: number; // 0 to 40 (%)
    bottom: number; // 0 to 40 (%)
    left: number; // 0 to 40 (%)
  };
  extractedText: string;
}

export interface RenderedPageBlock {
  text: string;
  kind?: 'h1' | 'h2' | 'h3' | 'bullet' | 'numbered' | 'body';
  align?: 'right' | 'center' | 'left';
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  indexNumber?: number;
}

export interface DigitalSignatureSpec {
  dataUrl: string | null;
  signerName?: string;
  signedAtLabel?: string;
  deviceFingerprint?: string | null;
}

export async function extractPagesTextFromPdf(
  blob: Blob
): Promise<Array<{ pageNumber: number; text: string }>> {
  const buf = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
  const pdf = await loadingTask.promise;
  const pages: Array<{ pageNumber: number; text: string }> = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines: Array<{ y: number; parts: Array<{ x: number; str: string }> }> = [];

    for (const rawItem of content.items) {
      if (!('str' in rawItem) || !rawItem.str) continue;
      const item = rawItem as { str: string; transform: number[] };
      const x = item.transform?.[4] ?? 0;
      const y = Math.round((item.transform?.[5] ?? 0) / 4) * 4;
      let line = lines.find((l) => Math.abs(l.y - y) <= 4);
      if (!line) {
        line = { y, parts: [] };
        lines.push(line);
      }
      line.parts.push({ x, str: item.str });
    }

    lines.sort((a, b) => b.y - a.y);
    const text = lines
      .map((l) => l.parts.map((pt) => pt.str).join(' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');

    pages.push({ pageNumber: p, text });
  }

  return pages;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

export async function renderScannedPageToCanvas(
  spec: ScanPageSpec,
  maxDimension = 1800
): Promise<HTMLCanvasElement> {
  const img = await loadImageElement(spec.sourceUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const cropLeft = Math.floor((Math.min(spec.crop.left, 45) / 100) * srcW);
  const cropRight = Math.floor((Math.min(spec.crop.right, 45) / 100) * srcW);
  const cropTop = Math.floor((Math.min(spec.crop.top, 45) / 100) * srcH);
  const cropBottom = Math.floor((Math.min(spec.crop.bottom, 45) / 100) * srcH);

  const cw = Math.max(20, srcW - cropLeft - cropRight);
  const ch = Math.max(20, srcH - cropTop - cropBottom);

  const scale = Math.min(1, maxDimension / Math.max(cw, ch));
  const dw = Math.max(20, Math.round(cw * scale));
  const dh = Math.max(20, Math.round(ch * scale));

  const rotated = spec.rotation === 90 || spec.rotation === 270;
  const canvas = document.createElement('canvas');
  canvas.width = rotated ? dh : dw;
  canvas.height = rotated ? dw : dh;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((spec.rotation * Math.PI) / 180);
  ctx.drawImage(img, cropLeft, cropTop, cw, ch, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();

  if (
    spec.filter !== 'color' ||
    spec.contrast !== 0 ||
    spec.brightness !== 0
  ) {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;
    const contrastVal = spec.contrast + (spec.filter === 'bw' ? 28 : 0);
    const factor = (259 * (contrastVal + 255)) / (255 * (259 - contrastVal));
    const brightOffset = spec.brightness * 2.2;

    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      r = Math.min(255, Math.max(0, factor * (r - 128) + 128 + brightOffset));
      g = Math.min(255, Math.max(0, factor * (g - 128) + 128 + brightOffset));
      b = Math.min(255, Math.max(0, factor * (b - 128) + 128 + brightOffset));

      if (spec.filter === 'grayscale') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = lum;
        g = lum;
        b = lum;
      } else if (spec.filter === 'bw') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const bw = lum > 142 ? 255 : lum < 92 ? 12 : Math.min(255, Math.max(0, (lum - 92) * 5));
        r = bw;
        g = bw;
        b = bw;
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }

    ctx.putImageData(imgData, 0, 0);
  }

  return canvas;
}

export async function tryOnDeviceTextDetect(
  canvas: HTMLCanvasElement
): Promise<string | null> {
  const WinTextDetector = (
    window as unknown as {
      TextDetector?: new () => {
        detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>>;
      };
    }
  ).TextDetector;
  if (!WinTextDetector) return null;
  try {
    const detector = new WinTextDetector();
    const blocks = await detector.detect(canvas);
    const text = blocks
      .map((b) => b.rawValue?.trim())
      .filter(Boolean)
      .join('\n');
    return text || '';
  } catch {
    return null;
  }
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.9): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Canvas encode failed'))),
      'image/jpeg',
      quality
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function buildMultiPagePdfFromScannedPages(
  pages: ScanPageSpec[],
  options?: {
    title?: string;
    includeTextNotesPages?: boolean;
    dir?: 'rtl' | 'ltr';
  }
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  if (options?.title) {
    pdfDoc.setTitle(options.title);
  }
  pdfDoc.setCreator('MyDoc Vault Offline Studio');

  const A4_W = 595.28;
  const A4_H = 841.89;
  const margin = 20;

  for (const pageSpec of pages) {
    const canvas = await renderScannedPageToCanvas(pageSpec, 1900);
    const jpgBytes = await canvasToJpegBytes(canvas, 0.9);
    const embedded = await pdfDoc.embedJpg(jpgBytes);

    const landscape = canvas.width > canvas.height * 1.15;
    const pageW = landscape ? A4_H : A4_W;
    const pageH = landscape ? A4_W : A4_H;
    const page = pdfDoc.addPage([pageW, pageH]);

    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;
    const ratio = Math.min(availW / embedded.width, availH / embedded.height);
    const drawW = embedded.width * ratio;
    const drawH = embedded.height * ratio;

    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  if (options?.includeTextNotesPages) {
    const notesBlocks: RenderedPageBlock[] = [];
    pages.forEach((p, idx) => {
      if (!p.extractedText.trim()) return;
      notesBlocks.push({
        kind: 'h2',
        text:
          options.dir === 'ltr'
            ? `Page ${idx + 1} — Extracted / Written Text`
            : `الصفحة ${idx + 1} — النص المستخرج / المضاف`,
      });
      for (const line of p.extractedText.split('\n')) {
        notesBlocks.push({ kind: 'body', text: line });
      }
    });

    if (notesBlocks.length > 0) {
      const textCanvases = await renderBlocksToA4Canvases(notesBlocks, {
        dir: options.dir ?? 'rtl',
        title: options.title,
      });
      for (const c of textCanvases) {
        const bytes = await canvasToJpegBytes(c, 0.92);
        const emb = await pdfDoc.embedJpg(bytes);
        const page = pdfDoc.addPage([A4_W, A4_H]);
        page.drawImage(emb, { x: 0, y: 0, width: A4_W, height: A4_H });
      }
    }
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text.trim()) return [''];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function renderBlocksToA4Canvases(
  blocks: RenderedPageBlock[],
  options: {
    dir: 'rtl' | 'ltr';
    title?: string;
    signature?: DigitalSignatureSpec;
  }
): Promise<HTMLCanvasElement[]> {
  // High-DPI A4 canvas (1240 x 1754 at ~150 DPI)
  const W = 1240;
  const H = 1754;
  const padX = 92;
  const padTop = 96;
  const padBottom = 110;
  const maxW = W - padX * 2;

  const canvases: HTMLCanvasElement[] = [];

  const createPageCanvas = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.direction = options.dir;
    return { c, ctx };
  };

  let { c, ctx } = createPageCanvas();
  let y = padTop;

  if (options.title?.trim()) {
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 34px "IBM Plex Sans Arabic", "Cairo", sans-serif';
    ctx.textAlign = options.dir === 'rtl' ? 'right' : 'left';
    const anchorX = options.dir === 'rtl' ? W - padX : padX;
    for (const line of wrapTextLines(ctx, options.title.trim(), maxW)) {
      ctx.fillText(line, anchorX, y);
      y += 46;
    }
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX, y - 16);
    ctx.lineTo(W - padX, y - 16);
    ctx.stroke();
    y += 28;
  }

  for (const block of blocks) {
    const fontSize =
      block.kind === 'h1' ? 32 : block.kind === 'h2' ? 26 : block.kind === 'h3' ? 22 : 19;
    const lineHeight = Math.round(fontSize * 1.58);
    const weight =
      block.kind === 'h1' || block.kind === 'h2' || block.kind === 'h3' || block.bold
        ? '700'
        : '400';
    const style = block.italic ? 'italic' : 'normal';
    ctx.font = `${style} ${weight} ${fontSize}px "IBM Plex Sans Arabic", "Cairo", sans-serif`;
    ctx.fillStyle =
      block.kind === 'h1' || block.kind === 'h2' ? '#0F172A' : '#1E293B';

    const prefix =
      block.kind === 'bullet'
        ? '• '
        : block.kind === 'numbered'
          ? `${block.indexNumber ?? 1}. `
          : '';
    const fullText = `${prefix}${block.text}`;

    const align =
      block.align ?? (options.dir === 'rtl' ? 'right' : 'left');
    ctx.textAlign = align;
    const xPos =
      align === 'center' ? W / 2 : align === 'right' ? W - padX : padX;

    const wrapped = wrapTextLines(ctx, fullText, maxW);
    for (const line of wrapped) {
      if (y + lineHeight > H - padBottom) {
        canvases.push(c);
        const next = createPageCanvas();
        c = next.c;
        ctx = next.ctx;
        ctx.font = `${style} ${weight} ${fontSize}px "IBM Plex Sans Arabic", "Cairo", sans-serif`;
        ctx.fillStyle = '#1E293B';
        ctx.textAlign = align;
        y = padTop;
      }
      ctx.fillText(line, xPos, y);
      if (block.underline && line.trim()) {
        const metrics = ctx.measureText(line);
        const startX =
          align === 'center'
            ? xPos - metrics.width / 2
            : align === 'right'
              ? xPos - metrics.width
              : xPos;
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(startX, y + 4);
        ctx.lineTo(startX + metrics.width, y + 4);
        ctx.stroke();
      }
      y += lineHeight;
    }

    y += block.kind === 'h1' || block.kind === 'h2' ? 14 : 8;
  }

  // Digital Signature Box on final page
  if (options.signature?.dataUrl) {
    const sigBoxHeight = 200;
    if (y + sigBoxHeight > H - padBottom) {
      canvases.push(c);
      const next = createPageCanvas();
      c = next.c;
      ctx = next.ctx;
      y = padTop;
    }

    y = Math.max(y + 24, H - padBottom - sigBoxHeight);
    const sigW = 420;
    const sigX = options.dir === 'rtl' ? padX : W - padX - sigW;

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sigX, y, sigW, 175);

    try {
      const sigImg = await loadImageElement(options.signature.dataUrl);
      const ratio = Math.min((sigW - 32) / sigImg.width, 92 / sigImg.height);
      const dw = sigImg.width * ratio;
      const dh = sigImg.height * ratio;
      ctx.drawImage(sigImg, sigX + (sigW - dw) / 2, y + 12, dw, dh);
    } catch {
      // Ignore invalid signature URL
    }

    ctx.direction = options.dir;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F766E';
    ctx.font = '600 14px "IBM Plex Sans Arabic", sans-serif';
    const metaParts = [
      options.signature.signerName,
      options.signature.signedAtLabel,
      options.signature.deviceFingerprint
        ? `ID: ${options.signature.deviceFingerprint.slice(0, 11)}`
        : '',
    ].filter(Boolean);
    ctx.fillText(metaParts.join(' · '), sigX + sigW / 2, y + 145);
  }

  canvases.push(c);
  return canvases;
}

export async function buildMultiPagePdfFromBlocks(
  blocks: RenderedPageBlock[],
  options: {
    dir: 'rtl' | 'ltr';
    title?: string;
    signature?: DigitalSignatureSpec;
  }
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  if (options.title) pdfDoc.setTitle(options.title);
  pdfDoc.setCreator('MyDoc Vault Offline Studio');

  const canvases = await renderBlocksToA4Canvases(blocks, options);
  const A4_W = 595.28;
  const A4_H = 841.89;

  for (const canvas of canvases) {
    const jpgBytes = await canvasToJpegBytes(canvas, 0.92);
    const embedded = await pdfDoc.embedJpg(jpgBytes);
    const page = pdfDoc.addPage([A4_W, A4_H]);
    page.drawImage(embedded, { x: 0, y: 0, width: A4_W, height: A4_H });
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export async function buildMultiPagePdfFromPagesArray(
  pages: string[],
  options: {
    dir: 'rtl' | 'ltr';
    title?: string;
    signature?: DigitalSignatureSpec;
  }
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  if (options.title) pdfDoc.setTitle(options.title);
  pdfDoc.setCreator('MyDoc Vault Offline Studio');

  const A4_W = 595.28;
  const A4_H = 841.89;

  for (let i = 0; i < pages.length; i++) {
    const isLast = i === pages.length - 1;
    const blocks: RenderedPageBlock[] = pages[i]
      .split('\n')
      .map((line) => ({ kind: 'body', text: line }));
    const canvases = await renderBlocksToA4Canvases(blocks, {
      dir: options.dir,
      title: i === 0 ? options.title : undefined,
      signature: isLast ? options.signature : undefined,
    });
    for (const canvas of canvases) {
      const jpgBytes = await canvasToJpegBytes(canvas, 0.92);
      const embedded = await pdfDoc.embedJpg(jpgBytes);
      const page = pdfDoc.addPage([A4_W, A4_H]);
      page.drawImage(embedded, { x: 0, y: 0, width: A4_W, height: A4_H });
    }
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export async function buildPdfFromSpreadsheetGrid(
  grid: string[][],
  evaluateCell: (raw: string) => string | number,
  options: {
    title?: string;
    dir: 'rtl' | 'ltr';
  }
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  if (options.title) pdfDoc.setTitle(options.title);
  const W = 1754;
  const H = 1240;
  const pad = 64;
  const rowHeight = 42;
  const cols = Math.max(1, grid[0]?.length ?? 1);
  const rowHeaderW = 56;
  const colW = Math.max(90, Math.floor((W - pad * 2 - rowHeaderW) / cols));

  const createSheetCanvas = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    return { c, ctx };
  };

  const rowsPerPage = Math.floor((H - pad * 2 - 90) / rowHeight);
  for (let startRow = 0; startRow < grid.length; startRow += rowsPerPage) {
    const { c, ctx } = createSheetCanvas();
    let y = pad + 28;

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 26px "IBM Plex Sans Arabic", sans-serif';
    ctx.textAlign = options.dir === 'rtl' ? 'right' : 'left';
    ctx.fillText(
      options.title || (options.dir === 'rtl' ? 'جدول بيانات' : 'Feuille de calcul'),
      options.dir === 'rtl' ? W - pad : pad,
      y
    );
    y += 28;

    // Column headers (A, B, C...)
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(pad, y, rowHeaderW + colW * cols, rowHeight);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad, y, rowHeaderW + colW * cols, rowHeight);

    ctx.fillStyle = '#334155';
    ctx.font = '700 16px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    for (let colIdx = 0; colIdx < cols; colIdx++) {
      const colLabel = String.fromCharCode(65 + (colIdx % 26));
      const x = pad + rowHeaderW + colIdx * colW;
      ctx.strokeRect(x, y, colW, rowHeight);
      ctx.fillText(colLabel, x + colW / 2, y + 27);
    }
    y += rowHeight;

    const slice = grid.slice(startRow, startRow + rowsPerPage);
    slice.forEach((row, rOffset) => {
      const rowNum = startRow + rOffset + 1;
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(pad, y, rowHeaderW, rowHeight);
      ctx.strokeStyle = '#CBD5E1';
      ctx.strokeRect(pad, y, rowHeaderW, rowHeight);
      ctx.fillStyle = '#64748B';
      ctx.font = '600 14px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(rowNum), pad + rowHeaderW / 2, y + 26);

      for (let colIdx = 0; colIdx < cols; colIdx++) {
        const x = pad + rowHeaderW + colIdx * colW;
        ctx.strokeStyle = '#CBD5E1';
        ctx.strokeRect(x, y, colW, rowHeight);
        const val = String(evaluateCell(row[colIdx] ?? '') ?? '');
        ctx.fillStyle = '#0F172A';
        ctx.font = '400 16px "IBM Plex Sans Arabic", sans-serif';
        ctx.textAlign = 'left';
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 6, y + 4, colW - 12, rowHeight - 8);
        ctx.clip();
        ctx.fillText(val, x + 10, y + 27);
        ctx.restore();
      }
      y += rowHeight;
    });

    const bytes = await canvasToJpegBytes(c, 0.92);
    const emb = await pdfDoc.embedJpg(bytes);
    const page = pdfDoc.addPage([841.89, 595.28]);
    page.drawImage(emb, { x: 0, y: 0, width: 841.89, height: 595.28 });
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
