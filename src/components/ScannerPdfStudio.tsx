import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Plus, RotateCw, X } from 'lucide-react';
import { VaultDocument, VaultFolder, VaultLanguage } from '../types/vault';
import { getLocalizedFolderName, pickLang } from '../lib/i18n';
import { ScanPageSpec, buildMultiPagePdfFromScannedPages } from '../lib/offlinePdfTools';

interface ScannerPdfStudioProps {
  folders: VaultFolder[];
  initialFolderId?: string;
  lang: VaultLanguage;
  onSaveToVault: (doc: VaultDocument) => Promise<void>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

function defaultScanTitle(lang: VaultLanguage): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return pickLang(lang, `مستند ${dd}-${mm}`, `Scan ${dd}-${mm}`, `Scan ${dd}-${mm}`);
}

export const ScannerPdfStudio: React.FC<ScannerPdfStudioProps> = ({
  folders,
  initialFolderId,
  lang,
  onSaveToVault,
  onNotify,
}) => {
  const [pages, setPages] = useState<ScanPageSpec[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [targetFolderId, setTargetFolderId] = useState<string>(
    initialFolderId || folders[0]?.id || ''
  );
  const [busyPdf, setBusyPdf] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialFolderId && folders.some((f) => f.id === initialFolderId)) {
      setTargetFolderId(initialFolderId);
    }
  }, [initialFolderId, folders]);

  useEffect(() => {
    if (!targetFolderId || !folders.some((f) => f.id === targetFolderId)) {
      setTargetFolderId(folders[0]?.id ?? '');
    }
  }, [folders, targetFolderId]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const activePage = pages[selectedIndex] ?? null;

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setCameraError(
        pickLang(
          lang,
          'تعذر فتح الكاميرا. اضغط «اختيار صورة».',
          'Caméra indisponible. Touchez « Photo ».',
          'Camera unavailable. Tap "Choose photo".'
        )
      );
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    const dataUrl = c.toDataURL('image/jpeg', 0.92);
    const newPage: ScanPageSpec = {
      id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceUrl: dataUrl,
      rotation: 0,
      filter: 'color',
      contrast: 0,
      brightness: 0,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
      extractedText: '',
    };
    setPages((prev) => {
      const next = [...prev, newPage];
      setSelectedIndex(next.length - 1);
      return next;
    });
    stopCamera();
  };

  const handleUploadImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const added: ScanPageSpec[] = [];
    for (const file of files) {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      if (!url) continue;
      added.push({
        id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sourceUrl: url,
        rotation: 0,
        filter: 'color',
        contrast: 0,
        brightness: 0,
        crop: { top: 0, right: 0, bottom: 0, left: 0 },
        extractedText: '',
      });
    }
    if (added.length > 0) {
      setPages((prev) => {
        const next = [...prev, ...added];
        setSelectedIndex(prev.length);
        return next;
      });
    }
    e.target.value = '';
  };

  const rotateActivePage = () => {
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === selectedIndex
          ? { ...p, rotation: ((p.rotation + 90) % 360) as 0 | 90 | 180 | 270 }
          : p
      )
    );
  };

  const removePage = (idx: number) => {
    setPages((prev) => prev.filter((_, i) => i !== idx));
    setSelectedIndex((prev) => Math.max(0, Math.min(prev, pages.length - 2)));
  };

  const handleSave = async () => {
    if (pages.length === 0 || !targetFolderId) return;
    setBusyPdf(true);
    try {
      const title = defaultScanTitle(lang);
      const blob = await buildMultiPagePdfFromScannedPages(pages, {
        title,
        includeTextNotesPages: false,
        dir: lang === 'ar' ? 'rtl' : 'ltr',
      });
      const safeName = title.replace(/[<>:"/\\|?*]/g, '-');
      await onSaveToVault({
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        folderId: targetFolderId,
        title,
        fileName: `${safeName}.pdf`,
        mimeType: 'application/pdf',
        size: blob.size,
        blob,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      setPages([]);
      setSelectedIndex(0);
    } catch {
      onNotify('err', pickLang(lang, 'تعذر الحفظ', 'Erreur', 'Save failed'));
    } finally {
      setBusyPdf(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleUploadImages}
      />

      {/* Camera View */}
      {cameraOpen && (
        <section className="overflow-hidden rounded-3xl bg-slate-950 shadow-sm">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="max-h-[440px] w-full object-contain"
          />
          <div className="flex items-center justify-center gap-3 bg-slate-900 p-4">
            <button
              type="button"
              onClick={captureFromCamera}
              className="inline-flex min-h-[54px] items-center gap-2 rounded-2xl bg-teal-600 px-10 text-base font-bold text-white hover:bg-teal-500"
            >
              <Camera className="h-6 w-6" />
              <span>{pickLang(lang, 'التقاط', 'Capturer', 'Capture')}</span>
            </button>
            <button
              type="button"
              onClick={stopCamera}
              aria-label={pickLang(lang, 'إلغاء', 'Annuler', 'Cancel')}
              className="flex h-[54px] w-[54px] items-center justify-center rounded-2xl border border-slate-700 text-slate-200 hover:bg-slate-800"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
        </section>
      )}

      {/* Step 1: Scan */}
      {pages.length === 0 && !cameraOpen && (
        <section className="rounded-3xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
          {cameraError && (
            <p className="mb-4 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              {cameraError}
            </p>
          )}
          <button
            type="button"
            onClick={startCamera}
            className="mx-auto flex min-h-[120px] w-full flex-col items-center justify-center gap-3 rounded-3xl bg-teal-700 px-6 text-white shadow-sm transition-colors hover:bg-teal-800"
          >
            <Camera className="h-12 w-12" />
            <span className="text-xl font-bold">
              {pickLang(lang, 'تصوير', 'Scanner', 'Scan')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-5 text-sm font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <ImagePlus className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            <span>{pickLang(lang, 'اختيار صورة', 'Photo', 'Choose photo')}</span>
          </button>
        </section>
      )}

      {/* Step 2: Save */}
      {pages.length > 0 && activePage && !cameraOpen && (
        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex max-h-[380px] items-center justify-center overflow-hidden rounded-2xl bg-slate-100 p-2 dark:bg-slate-950">
            <img
              src={activePage.sourceUrl}
              alt=""
              style={{ transform: `rotate(${activePage.rotation}deg)` }}
              className="max-h-[350px] max-w-full rounded-xl object-contain transition-transform"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {pages.map((p, idx) => (
              <div
                key={p.id}
                className={`relative shrink-0 overflow-hidden rounded-xl border-2 ${
                  idx === selectedIndex
                    ? 'border-teal-700 dark:border-teal-400'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className="block h-14 w-12 bg-slate-100 dark:bg-slate-800"
                >
                  <img
                    src={p.sourceUrl}
                    alt=""
                    style={{ transform: `rotate(${p.rotation}deg)` }}
                    className="h-full w-full object-cover"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => removePage(idx)}
                  aria-label={pickLang(lang, 'حذف', 'Supprimer', 'Delete')}
                  className="absolute top-0.5 right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-rose-600"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={startCamera}
              aria-label={pickLang(lang, 'إضافة صفحة', 'Ajouter', 'Add page')}
              className="flex h-14 shrink-0 items-center gap-1 rounded-xl border border-dashed border-slate-300 px-3 text-xs font-bold text-slate-700 hover:border-teal-600 dark:border-slate-600 dark:text-slate-200"
            >
              <Plus className="h-4 w-4" />
              <span>{pickLang(lang, 'صفحة', 'Page', 'Page')}</span>
            </button>

            <button
              type="button"
              onClick={rotateActivePage}
              aria-label={pickLang(lang, 'تدوير', 'Pivoter', 'Rotate')}
              className="ms-auto flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RotateCw className="h-5 w-5" />
            </button>
          </div>

          <select
            aria-label={pickLang(lang, 'المجلد', 'Dossier', 'Folder')}
            value={targetFolderId}
            onChange={(e) => setTargetFolderId(e.target.value)}
            className="min-h-[48px] w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-bold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          >
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {getLocalizedFolderName(f, lang)}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={busyPdf}
            onClick={handleSave}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 px-6 text-base font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-60"
          >
            <Check className="h-6 w-6" />
            <span>
              {busyPdf
                ? pickLang(lang, 'جاري الحفظ...', 'Enregistrement...', 'Saving...')
                : pickLang(lang, 'حفظ', 'Enregistrer', 'Save')}
            </span>
          </button>
        </section>
      )}
    </div>
  );
};
