import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { VaultLanguage } from '../types/vault';
import { pickLang } from './i18n';

/**
 * Generates a cryptographically random personal access code formatted as MDV-XXXX-XXXX-XXXX.
 */
export function generateUserBarcodeToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `MDV-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

export function normalizeBarcodeInput(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export async function hashBarcodeToken(token: string): Promise<string> {
  const normalized = normalizeBarcodeInput(token);
  const data = new TextEncoder().encode(`mydoc-barcode:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generateQrDataUrl(token: string): Promise<string> {
  return QRCode.toDataURL(token, {
    width: 240,
    margin: 2,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });
}

/**
 * Builds deterministic 1D barcode bar widths from the token characters for visual clarity.
 */
export function buildBarcodeBars(token: string): Array<{ x: number; w: number }> {
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 4;
  for (let i = 0; i < token.length; i++) {
    const code = token.charCodeAt(i);
    const w1 = (code % 3) + 1;
    const gap1 = ((code >> 2) % 2) + 1;
    const w2 = ((code >> 4) % 2) + 1;
    const gap2 = ((code >> 5) % 2) + 2;
    bars.push({ x: cursor, w: w1 });
    cursor += w1 + gap1;
    bars.push({ x: cursor, w: w2 });
    cursor += w2 + gap2;
  }
  return bars;
}

/**
 * Exports a clean printable PNG access pass containing QR code, 1D barcode graphic, and text token.
 */
export async function renderBarcodeCardPng(token: string, lang: VaultLanguage): Promise<Blob> {
  const qrUrl = await generateQrDataUrl(token);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to load QR image'));
    el.src = qrUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Top Header Strip
  ctx.fillStyle = '#0F766E';
  ctx.fillRect(0, 0, canvas.width, 72);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    pickLang(
      lang,
      'خزنة وثائقي · بطاقة الدخول الشخصية',
      'MyDoc Vault · Pass d’accès',
      'MyDoc Vault · Access Pass'
    ),
    canvas.width / 2,
    45
  );

  // QR Image
  ctx.drawImage(img, 200, 92, 240, 240);

  // Token string
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(token, canvas.width / 2, 362);

  ctx.fillStyle = '#475569';
  ctx.font = '14px sans-serif';
  ctx.fillText(
    pickLang(
      lang,
      'امسح هذا الكود بار أو انسخ الرمز لفتح الخزنة',
      'Scannez ce code ou copiez-le pour ouvrir le coffre',
      'Scan this code or copy the token to unlock your vault'
    ),
    canvas.width / 2,
    392
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to export PNG'));
    }, 'image/png');
  });
}

/**
 * Decodes a QR code from a user-selected image file on the device.
 */
export async function decodeBarcodeFromImageFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image'));
      el.src = url;
    });

    const maxDim = 1000;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const decoded = jsQR(imageData.data, width, height, {
      inversionAttempts: 'attemptBoth',
    });
    return decoded?.data ? decoded.data.trim() : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function decodeBarcodeFromVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): string | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const decoded = jsQR(imageData.data, canvas.width, canvas.height, {
    inversionAttempts: 'dontInvert',
  });
  return decoded?.data ? decoded.data.trim() : null;
}
