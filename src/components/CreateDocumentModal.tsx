import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import {
  Camera,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  RotateCw,
  ScanLine,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AccountProfile,
  StorageLocationMode,
  VaultDocument,
  VaultFolder,
  VaultLanguage,
} from '../types/vault';
import { getLocalizedFolderName, pickLang } from '../lib/i18n';
import { exportHtmlToDocxBlob } from '../lib/offlineOfficeTools';
import {
  ScanPageSpec,
  buildMultiPagePdfFromScannedPages,
} from '../lib/offlinePdfTools';

export type CreateDocKind = 'word' | 'pdf' | 'image' | 'scanner';

interface CreateDocumentModalProps {
  isOpen: boolean;
  folders: VaultFolder[];
  defaultFolderId: string;
  storageMode: StorageLocationMode;
  accountProfile?: AccountProfile;
  businessName?: string;
  lang: VaultLanguage;
  onClose: () => void;
  onSaveToVault: (doc: VaultDocument) => Promise<void>;
  onOpenFullEditor?: (mode: 'word' | 'pdf', folderId: string) => void;
  onOpenFullScanner?: (folderId: string) => void;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
}

const DOC_TYPES: Array<{
  kind: CreateDocKind;
  labelAr: string;
  labelFr: string;
  labelEn: string;
  subAr: string;
  subFr: string;
  subEn: string;
  icon: typeof FileText;
}> = [
  {
    kind: 'word',
    labelAr: 'Word',
    labelFr: 'Word',
    labelEn: 'Word',
    subAr: 'ملف نصي (.docx)',
    subFr: 'Document (.docx)',
    subEn: 'Document (.docx)',
    icon: FileSpreadsheet,
  },
  {
    kind: 'pdf',
    labelAr: 'PDF',
    labelFr: 'PDF',
    labelEn: 'PDF',
    subAr: 'مستند PDF جاهز',
    subFr: 'Document (.pdf)',
    subEn: 'Document (.pdf)',
    icon: FileText,
  },
  {
    kind: 'image',
    labelAr: 'صورة',
    labelFr: 'Image',
    labelEn: 'Image',
    subAr: 'صورة أو كاميرا',
    subFr: 'Photo ou galerie',
    subEn: 'Photo or gallery',
    icon: ImageIcon,
  },
  {
    kind: 'scanner',
    labelAr: 'سكانير',
    labelFr: 'Scanner',
    labelEn: 'Scanner',
    subAr: 'مسح ضوئي PDF',
    subFr: 'Scan vers PDF',
    subEn: 'Scan to PDF',
    icon: ScanLine,
  },
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const result: string[] = [];
  for (const rawLine of text.split('\n')) {
    if (!rawLine.trim()) {
      result.push('');
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) result.push(current);
        current = w;
      }
    }
    if (current) result.push(current);
  }
  return result;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load error'));
    img.src = src;
  });
}

async function renderPdfPageCanvas(params: {
  title: string;
  body: string;
  authorLine: string;
  imageUrl?: string | null;
  dir: 'rtl' | 'ltr';
  dateLabel: string;
}): Promise<HTMLCanvasElement> {
  const W = 1240;
  const padX = 96;
  const maxW = W - padX * 2;

  const temp = document.createElement('canvas');
  const tctx = temp.getContext('2d')!;
  tctx.font = '400 28px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  const bodyLines = wrapCanvasText(tctx, params.body, maxW);

  let loadedImage: HTMLImageElement | null = null;
  let imgDrawW = 0;
  let imgDrawH = 0;
  if (params.imageUrl) {
    try {
      loadedImage = await loadImg(params.imageUrl);
      const ratio = Math.min(maxW / loadedImage.width, 540 / loadedImage.height);
      imgDrawW = Math.round(loadedImage.width * ratio);
      imgDrawH = Math.round(loadedImage.height * ratio);
    } catch {
      loadedImage = null;
    }
  }

  tctx.font = '700 42px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  const titleLines = wrapCanvasText(tctx, params.title, maxW);

  const headerH = 100;
  const titleH = titleLines.length * 56 + 24;
  const imageSectionH = loadedImage ? imgDrawH + 36 : 0;
  const bodyH = Math.max(120, bodyLines.length * 44 + 24);
  const footerH = 110;
  const H = Math.max(1400, headerH + titleH + imageSectionH + bodyH + footerH + 120);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#0F766E';
  ctx.fillRect(0, 0, W, 12);

  ctx.direction = params.dir;
  const anchorX = params.dir === 'rtl' ? W - padX : padX;
  ctx.textAlign = params.dir === 'rtl' ? 'right' : 'left';

  let y = 92;
  ctx.fillStyle = '#0F766E';
  ctx.font = '700 21px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillText(params.dateLabel, anchorX, y);
  y += 54;

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 42px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  for (const tl of titleLines) {
    ctx.fillText(tl, anchorX, y);
    y += 56;
  }

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, y - 16);
  ctx.lineTo(W - padX, y - 16);
  ctx.stroke();
  y += 28;

  if (loadedImage && imgDrawW > 0 && imgDrawH > 0) {
    const imgX = Math.round((W - imgDrawW) / 2);
    ctx.drawImage(loadedImage, imgX, y, imgDrawW, imgDrawH);
    y += imgDrawH + 38;
  }

  ctx.fillStyle = '#1E293B';
  ctx.font = '400 28px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  for (const bl of bodyLines) {
    if (!bl) {
      y += 22;
    } else {
      ctx.fillText(bl, anchorX, y);
      y += 44;
    }
  }

  if (params.authorLine.trim()) {
    const footerY = H - 72;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, footerY - 38);
    ctx.lineTo(W - padX, footerY - 38);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '600 22px "IBM Plex Sans Arabic", "Cairo", sans-serif';
    ctx.fillText(params.authorLine, anchorX, footerY);
  }

  return canvas;
}

function sanitizeSlug(raw: string, fallback: string): string {
  return (
    raw
      .trim()
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || fallback
  );
}

export const CreateDocumentModal: React.FC<CreateDocumentModalProps> = ({
  isOpen,
  folders,
  defaultFolderId,
  storageMode,
  accountProfile,
  businessName,
  lang,
  onClose,
  onSaveToVault,
  onOpenFullEditor,
  onOpenFullScanner,
  onNotify,
}) => {
  const [docKind, setDocKind] = useState<CreateDocKind>('word');
  const [folderId, setFolderId] = useState(defaultFolderId);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [wordDir, setWordDir] = useState<'rtl' | 'ltr'>(lang === 'ar' ? 'rtl' : 'ltr');
  const [includeAuthor, setIncludeAuthor] = useState(true);

  // Image attachment (for PDF or standalone Image mode)
  const [pickedImageFile, setPickedImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  // Scanner pages state
  const [scanPages, setScanPages] = useState<ScanPageSpec[]>([]);
  const [scanFilter, setScanFilter] = useState<'bw' | 'grayscale' | 'color'>('bw');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const imageFileRef = useRef<HTMLInputElement>(null);
  const imageCameraRef = useRef<HTMLInputElement>(null);
  const scanFileRef = useRef<HTMLInputElement>(null);
  const scanCameraRef = useRef<HTMLInputElement>(null);

  const personalFolders = useMemo(
    () => folders.filter((f) => (f.space ?? 'personal') !== 'pro'),
    [folders]
  );
  const proFolders = useMemo(
    () => folders.filter((f) => f.space === 'pro'),
    [folders]
  );

  useEffect(() => {
    if (isOpen) {
      setFolderId(defaultFolderId || folders[0]?.id || '');
      setWordDir(lang === 'ar' ? 'rtl' : 'ltr');
      setError('');
    }
  }, [isOpen, defaultFolderId, folders, lang]);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  useEffect(() => {
    return () => {
      scanPages.forEach((p) => {
        if (p.sourceUrl.startsWith('blob:')) URL.revokeObjectURL(p.sourceUrl);
      });
    };
  }, [scanPages]);

  if (!isOpen) return null;

  const targetFolder = folderId || folders[0]?.id || '';
  const selectedFolderObj = folders.find((f) => f.id === targetFolder);

  const getAuthorLine = () => {
    if (!includeAuthor) return '';
    return [
      accountProfile?.fullName?.trim() || businessName?.trim(),
      accountProfile?.phone?.trim(),
      accountProfile?.email?.trim(),
    ]
      .filter(Boolean)
      .join(' · ');
  };

  const resetAndClose = () => {
    setTitle('');
    setBody('');
    setPickedImageFile(null);
    if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setImagePreviewUrl(null);
    scanPages.forEach((p) => {
      if (p.sourceUrl.startsWith('blob:')) URL.revokeObjectURL(p.sourceUrl);
    });
    setScanPages([]);
    setError('');
    onClose();
  };

  const handleImagePick = (file: File | undefined) => {
    if (!file) return;
    if (imagePreviewUrl && imagePreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setPickedImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
    if (!title.trim()) {
      const stripped = file.name.replace(/\.[^.]+$/, '');
      if (stripped) setTitle(stripped);
    }
    setError('');
  };

  const handleScanFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: ScanPageSpec[] = [];
    Array.from(fileList).forEach((file) => {
      if (!file.type.startsWith('image/')) return;
      added.push({
        id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sourceUrl: URL.createObjectURL(file),
        rotation: 0,
        filter: scanFilter,
        contrast: scanFilter === 'bw' ? 20 : 6,
        brightness: scanFilter === 'bw' ? 8 : 0,
        crop: { top: 0, right: 0, bottom: 0, left: 0 },
        extractedText: '',
      });
    });
    if (added.length > 0) {
      setScanPages((prev) => [...prev, ...added]);
      setError('');
    }
  };

  const handleChangeScanFilter = (next: 'bw' | 'grayscale' | 'color') => {
    setScanFilter(next);
    setScanPages((prev) =>
      prev.map((p) => ({
        ...p,
        filter: next,
        contrast: next === 'bw' ? 20 : 6,
        brightness: next === 'bw' ? 8 : 0,
      }))
    );
  };

  const handleRotateScanPage = (id: string) => {
    setScanPages((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, rotation: ((p.rotation + 90) % 360) as 0 | 90 | 180 | 270 }
          : p
      )
    );
  };

  const handleRemoveScanPage = (id: string) => {
    setScanPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.sourceUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.sourceUrl);
      }
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleSave = async () => {
    if (!targetFolder) {
      setError(
        pickLang(
          lang,
          'اختر الملف في الخزنة أولاً.',
          'Choisissez un dossier dans le coffre.',
          'Choose a vault folder first.'
        )
      );
      return;
    }

    const now = Date.now();
    const authorLine = getAuthorLine();

    if (docKind === 'word') {
      if (!title.trim() && !body.trim()) {
        setError(
          pickLang(
            lang,
            'اكتب عنواناً أو نصاً لمستند Word أولاً.',
            'Ajoutez un titre ou du texte pour le document Word.',
            'Enter a title or text for the Word document first.'
          )
        );
        return;
      }

      setBusy(true);
      try {
        const finalTitle =
          title.trim() || pickLang(lang, 'مستند Word', 'Document Word', 'Word Document');
        const paragraphs = body
          .split('\n')
          .map((line) => `<p>${escapeHtml(line) || '&nbsp;'}</p>`)
          .join('');
        const footerHtml = authorLine
          ? `<p><strong>${escapeHtml(authorLine)}</strong></p>`
          : '';
        const blob = await exportHtmlToDocxBlob(
          `${paragraphs}${footerHtml}`,
          finalTitle,
          wordDir
        );
        const safeName = sanitizeSlug(finalTitle, 'document-word');

        await onSaveToVault({
          id: `doc-${now}-${Math.random().toString(36).slice(2, 8)}`,
          folderId: targetFolder,
          title: finalTitle,
          fileName: `${safeName}.docx`,
          mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          size: blob.size,
          blob,
          notes: body.trim().slice(0, 140) || undefined,
          storageLocation: storageMode,
          createdAt: now,
          updatedAt: now,
        });
        resetAndClose();
      } catch {
        onNotify?.(
          'err',
          pickLang(lang, 'تعذر إنشاء ملف Word', 'Erreur lors de la création du fichier Word', 'Could not create Word file')
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    if (docKind === 'pdf') {
      if (!title.trim() && !body.trim() && !imagePreviewUrl) {
        setError(
          pickLang(
            lang,
            'اكتب نصاً أو أرفق صورة لإنشاء ملف PDF.',
            'Ajoutez du texte ou une image pour créer le PDF.',
            'Add text or an image to create the PDF.'
          )
        );
        return;
      }

      setBusy(true);
      try {
        const finalTitle =
          title.trim() || pickLang(lang, 'مستند PDF', 'Document PDF', 'PDF Document');
        const dateLabel = new Intl.DateTimeFormat(
          lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-US' : 'fr-FR',
          { year: 'numeric', month: 'short', day: 'numeric' }
        ).format(new Date());

        const canvas = await renderPdfPageCanvas({
          title: finalTitle,
          body: body.trim(),
          authorLine,
          imageUrl: imagePreviewUrl,
          dir: lang === 'ar' ? 'rtl' : 'ltr',
          dateLabel,
        });

        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const bytes = Uint8Array.from(atob(dataUrl.split(',')[1]), (ch) =>
          ch.charCodeAt(0)
        );
        const pdfDoc = await PDFDocument.create();
        pdfDoc.setTitle(finalTitle);
        const embedded = await pdfDoc.embedJpg(bytes);
        const pageW = 595.28;
        const pageH = Math.round((canvas.height / canvas.width) * pageW);
        const page = pdfDoc.addPage([pageW, pageH]);
        page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });

        const pdfBytes = await pdfDoc.save();
        const blob = new Blob([pdfBytes.buffer as ArrayBuffer], {
          type: 'application/pdf',
        });
        const safeName = sanitizeSlug(finalTitle, 'document-pdf');

        await onSaveToVault({
          id: `doc-${now}-${Math.random().toString(36).slice(2, 8)}`,
          folderId: targetFolder,
          title: finalTitle,
          fileName: `${safeName}.pdf`,
          mimeType: 'application/pdf',
          size: blob.size,
          blob,
          notes: body.trim().slice(0, 140) || undefined,
          storageLocation: storageMode,
          createdAt: now,
          updatedAt: now,
        });
        resetAndClose();
      } catch {
        onNotify?.(
          'err',
          pickLang(lang, 'تعذر إنشاء ملف PDF', 'Erreur lors de la création du PDF', 'Could not create PDF file')
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    if (docKind === 'image') {
      if (!pickedImageFile) {
        setError(
          pickLang(
            lang,
            'التقط صورة أو اخترها من جهازك أولاً.',
            'Prenez une photo ou choisissez une image.',
            'Take a photo or choose an image first.'
          )
        );
        return;
      }

      setBusy(true);
      try {
        const finalTitle =
          title.trim() ||
          pickedImageFile.name.replace(/\.[^.]+$/, '') ||
          pickLang(lang, 'صورة جديدة', 'Image', 'New image');
        const ext =
          pickedImageFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const safeName = sanitizeSlug(finalTitle, 'image');

        await onSaveToVault({
          id: `doc-${now}-${Math.random().toString(36).slice(2, 8)}`,
          folderId: targetFolder,
          title: finalTitle,
          fileName: `${safeName}.${ext}`,
          mimeType: pickedImageFile.type || 'image/jpeg',
          mediaKind: 'photo',
          size: pickedImageFile.size,
          blob: pickedImageFile,
          notes: body.trim() || undefined,
          storageLocation: storageMode,
          createdAt: now,
          updatedAt: now,
        });
        resetAndClose();
      } catch {
        onNotify?.(
          'err',
          pickLang(lang, 'تعذر حفظ الصورة', 'Erreur lors de la sauvegarde', 'Failed to save image')
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    // scanner -> PDF
    if (scanPages.length === 0) {
      setError(
        pickLang(
          lang,
          'صوّر صفحة واحدة على الأقل أو اختر صوراً للمسح الضوئي.',
          'Numérisez ou importez au moins une page.',
          'Scan or upload at least one page.'
        )
      );
      return;
    }

    setBusy(true);
    try {
      const finalTitle =
        title.trim() || pickLang(lang, 'وثيقة ممسوحة ضوئياً', 'Document scanné', 'Scanned document');
      const pdfBlob = await buildMultiPagePdfFromScannedPages(scanPages, {
        title: finalTitle,
        includeTextNotesPages: false,
        dir: lang === 'ar' ? 'rtl' : 'ltr',
      });
      const safeName = sanitizeSlug(finalTitle, 'scan');

      await onSaveToVault({
        id: `doc-${now}-${Math.random().toString(36).slice(2, 8)}`,
        folderId: targetFolder,
        title: finalTitle,
        fileName: `${safeName}.pdf`,
        mimeType: 'application/pdf',
        size: pdfBlob.size,
        blob: pdfBlob,
        notes: pickLang(
          lang,
          `سكانير (${scanPages.length} صفحة)`,
          `Scanner (${scanPages.length} page${scanPages.length > 1 ? 's' : ''})`,
          `Scanner (${scanPages.length} page${scanPages.length > 1 ? 's' : ''})`
        ),
        storageLocation: storageMode,
        createdAt: now,
        updatedAt: now,
      });
      resetAndClose();
    } catch {
      onNotify?.(
        'err',
        pickLang(lang, 'تعذر إنشاء ملف السكانير PDF', 'Erreur lors de la création du scan PDF', 'Could not create scanned PDF')
      );
    } finally {
      setBusy(false);
    }
  };

  const folderLabel = selectedFolderObj ? getLocalizedFolderName(selectedFolderObj, lang) : '';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
              <FilePlus2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {pickLang(lang, 'إنشاء مستند', 'Créer un document', 'Create document')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'اختر نوع المستند (Word أو PDF أو صورة أو سكانير) ثم الملف للحفظ في الخزنة.',
                  'Choisissez le type (Word, PDF, Image ou Scanner) puis le dossier du coffre.',
                  'Choose the document type (Word, PDF, Image, or Scanner) and destination folder.'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label={pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
              {error}
            </div>
          )}

          {/* 1. Document Type Choice */}
          <div>
            <span className="mb-2 block text-xs font-bold text-slate-800 dark:text-slate-200">
              {pickLang(lang, '1. نوع المستند', '1. Type de document', '1. Document type')}
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {DOC_TYPES.map((item) => {
                const Icon = item.icon;
                const active = docKind === item.kind;
                return (
                  <button
                    key={item.kind}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setDocKind(item.kind);
                      setError('');
                    }}
                    className={`flex min-h-[68px] flex-col items-start justify-center gap-1 rounded-2xl border p-3 text-start transition-colors ${
                      active
                        ? 'border-teal-700 bg-teal-50 text-teal-900 ring-1 ring-teal-700 dark:border-teal-400 dark:bg-teal-950/70 dark:text-teal-100 dark:ring-teal-400'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active
                            ? 'text-teal-700 dark:text-teal-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                      <span className="text-sm font-bold">
                        {pickLang(lang, item.labelAr, item.labelFr, item.labelEn)}
                      </span>
                    </div>
                    <span className="text-[11px] opacity-80">
                      {pickLang(lang, item.subAr, item.subFr, item.subEn)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Target Vault Folder */}
          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
              <FolderOpen className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>
                {pickLang(
                  lang,
                  '2. الملف المختار في الخزنة',
                  '2. Dossier choisi dans le coffre',
                  '2. Target vault folder'
                )}
              </span>
            </span>
            <select
              value={targetFolder}
              onChange={(e) => setFolderId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {personalFolders.length > 0 && (
                <optgroup
                  label={pickLang(
                    lang,
                    'ملفاتي الشخصية (البارتيكلي)',
                    'Mes Documents (Particulier)',
                    'Personal Documents'
                  )}
                >
                  {personalFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {getLocalizedFolderName(f, lang)}
                    </option>
                  ))}
                </optgroup>
              )}
              {proFolders.length > 0 && (
                <optgroup
                  label={pickLang(
                    lang,
                    'الوثائق المهنية (بروفيسيونال)',
                    'Professionnel (Pro)',
                    'Professional (Business)'
                  )}
                >
                  {proFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {getLocalizedFolderName(f, lang)}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>

          {/* 3. Document Content / Capture Area */}
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              {pickLang(lang, 'اسم / عنوان المستند', 'Titre du document', 'Document title')}
            </span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                docKind === 'word'
                  ? pickLang(lang, 'مثال: طلب إداري أو رسالة...', 'Ex: Demande administrative...', 'e.g. Official letter...')
                  : docKind === 'pdf'
                    ? pickLang(lang, 'مثال: تصريح أو شهادة مكتوبة...', 'Ex: Attestation sur l’honneur...', 'e.g. Written declaration...')
                    : docKind === 'image'
                      ? pickLang(lang, 'مثال: صورة الفاتورة أو البطاقة...', 'Ex: Photo de facture...', 'e.g. Invoice photo...')
                      : pickLang(lang, 'مثال: نسخة ممسوحة للعقد...', 'Ex: Scan du contrat...', 'e.g. Contract scan...')
              }
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </label>

          {/* WORD FIELDS */}
          {docKind === 'word' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {pickLang(lang, 'محتوى مستند Word', 'Contenu du document Word', 'Word document content')}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWordDir('rtl')}
                    className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-bold ${
                      wordDir === 'rtl'
                        ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/60 dark:text-teal-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    RTL (عربي)
                  </button>
                  <button
                    type="button"
                    onClick={() => setWordDir('ltr')}
                    className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-bold ${
                      wordDir === 'ltr'
                        ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/60 dark:text-teal-200'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    LTR (FR / EN)
                  </button>
                </div>
              </div>
              <textarea
                rows={6}
                dir={wordDir}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={pickLang(
                  lang,
                  'اكتب نص ملف Word هنا...',
                  'Rédigez le contenu Word ici...',
                  'Write Word content here...'
                )}
                className="w-full rounded-xl border border-slate-200 bg-white p-3.5 text-sm leading-relaxed text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          )}

          {/* PDF FIELDS */}
          {docKind === 'pdf' && (
            <div className="space-y-3">
              <textarea
                rows={5}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={pickLang(
                  lang,
                  'اكتب نص مستند PDF هنا...',
                  'Rédigez le contenu du PDF ici...',
                  'Write PDF content here...'
                )}
                className="w-full rounded-xl border border-slate-200 bg-white p-3.5 text-sm leading-relaxed text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {pickLang(
                      lang,
                      'إرفاق صورة في PDF (اختياري)',
                      'Joindre une image au PDF (optionnel)',
                      'Attach image to PDF (optional)'
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => imageFileRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{pickLang(lang, 'من الجهاز', 'Fichier', 'File')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => imageCameraRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>{pickLang(lang, 'كاميرا', 'Caméra', 'Camera')}</span>
                    </button>
                    {imagePreviewUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setPickedImageFile(null);
                          setImagePreviewUrl(null);
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-rose-200 px-2.5 text-xs font-semibold text-rose-600 dark:border-rose-900 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {imagePreviewUrl && (
                  <img
                    src={imagePreviewUrl}
                    alt={pickLang(lang, 'معاينة', 'Aperçu', 'Preview')}
                    referrerPolicy="no-referrer"
                    className="mt-2.5 max-h-40 w-full rounded-xl border border-slate-200 bg-white object-contain dark:border-slate-700 dark:bg-slate-900"
                  />
                )}
              </div>
            </div>
          )}

          {/* IMAGE FIELDS */}
          {docKind === 'image' && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center dark:border-slate-700 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => imageCameraRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <Camera className="h-4 w-4" />
                    <span>{pickLang(lang, 'التقاط صورة بالكاميرا', 'Prendre une photo', 'Take a photo')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => imageFileRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{pickLang(lang, 'اختيار صورة من الهاتف', 'Choisir depuis la galerie', 'Choose from gallery')}</span>
                  </button>
                </div>
                {imagePreviewUrl && (
                  <div className="mt-3">
                    <img
                      src={imagePreviewUrl}
                      alt={pickLang(lang, 'معاينة الصورة', 'Aperçu', 'Image preview')}
                      referrerPolicy="no-referrer"
                      className="mx-auto max-h-56 rounded-xl border border-slate-200 bg-white object-contain dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                )}
              </div>
              <input
                type="text"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={pickLang(lang, 'ملاحظة حول الصورة (اختياري)...', 'Note (optionnel)...', 'Image note (optional)...')}
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          )}

          {/* SCANNER FIELDS */}
          {docKind === 'scanner' && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => scanCameraRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <Camera className="h-4 w-4" />
                    <span>{pickLang(lang, 'تصوير', 'Scanner', 'Scan')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => scanFileRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <Upload className="h-4 w-4" />
                    <span>{pickLang(lang, 'صورة', 'Photo', 'Photo')}</span>
                  </button>
                </div>
              </div>

              {scanPages.length === 0 ? (
                <p className="py-3 text-center text-xs text-slate-500 dark:text-slate-400">
                  {pickLang(
                    lang,
                    'صوّر الورقة ثم اضغط حفظ.',
                    'Photographiez la page, puis enregistrez.',
                    'Capture the page, then save.'
                  )}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {scanPages.map((p, idx) => (
                    <div
                      key={p.id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                    >
                      <div className="relative h-32 bg-slate-100 dark:bg-slate-800">
                        <img
                          src={p.sourceUrl}
                          alt={`Page ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          style={{
                            transform: `rotate(${p.rotation}deg)`,
                            filter:
                              p.filter === 'bw'
                                ? 'grayscale(1) contrast(1.4)'
                                : p.filter === 'grayscale'
                                  ? 'grayscale(1)'
                                  : undefined,
                          }}
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <div className="flex items-center justify-between px-2 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        <span>
                          {pickLang(lang, `ص ${idx + 1}`, `P.${idx + 1}`, `P.${idx + 1}`)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleRotateScanPage(p.id)}
                            aria-label={pickLang(lang, 'تدوير', 'Pivoter', 'Rotate')}
                            className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <RotateCw className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveScanPage(p.id)}
                            aria-label={pickLang(lang, 'حذف', 'Supprimer', 'Delete')}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Author toggle for Word / PDF */}
          {(docKind === 'word' || docKind === 'pdf') && (
            <label className="flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                checked={includeAuthor}
                onChange={(e) => setIncludeAuthor(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
              />
              <span>
                {pickLang(
                  lang,
                  'إدراج اسم الحساب ومعلومات التواصل أسفل المستند',
                  'Inclure mes coordonnées en bas du document',
                  'Include my contact details at the bottom'
                )}
              </span>
            </label>
          )}

          {/* Hidden File Inputs */}
          <input
            ref={imageFileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              handleImagePick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <input
            ref={imageCameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleImagePick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <input
            ref={scanFileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              handleScanFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={scanCameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleScanFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave()}
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-5 text-xs font-bold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
            >
              <FilePlus2 className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {busy
                  ? pickLang(lang, 'جاري الحفظ في الخزنة...', 'Enregistrement...', 'Saving to vault...')
                  : folderLabel
                    ? pickLang(lang, `حفظ في «${folderLabel}»`, `Enregistrer dans « ${folderLabel} »`, `Save to "${folderLabel}"`)
                    : pickLang(lang, 'حفظ في الخزنة', 'Enregistrer dans le coffre', 'Save to vault')}
              </span>
            </button>

            {(docKind === 'word' || docKind === 'pdf') && onOpenFullEditor && (
              <button
                type="button"
                onClick={() => {
                  const chosen = targetFolder;
                  resetAndClose();
                  onOpenFullEditor(docKind, chosen);
                }}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <span>
                  {pickLang(lang, 'فتح المحرر الكامل', 'Éditeur complet', 'Full editor')}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
