import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Cloud,
  FileText,
  FolderOpen,
  Layers,
  Pin,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { StorageLocationMode, VaultDocument, VaultFolder } from '../types/vault';
import { formatBytes } from '../lib/formatters';
import { FolderIconBadge } from './FolderIconBadge';

interface SaveDocumentSheetProps {
  isOpen: boolean;
  onClose: () => void;
  folders: VaultFolder[];
  defaultFolderId: string;
  defaultStorageMode?: StorageLocationMode;
  sourceAppName?: string;
  initialFile?: File | null;
  lang: 'ar' | 'fr';
  onSave: (doc: VaultDocument, shareToCloudAfterSave?: boolean) => Promise<void>;
}

export const SaveDocumentSheet: React.FC<SaveDocumentSheetProps> = ({
  isOpen,
  onClose,
  folders,
  defaultFolderId,
  defaultStorageMode = 'phone',
  sourceAppName,
  initialFile,
  lang,
  onSave,
}) => {
  const [folderId, setFolderId] = useState(defaultFolderId);
  const [file, setFile] = useState<File | null>(initialFile ?? null);
  const [title, setTitle] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [pinned, setPinned] = useState(false);
  const [storageLocation, setStorageLocation] =
    useState<StorageLocationMode>(defaultStorageMode);
  const [shareToCloudAfterSave, setShareToCloudAfterSave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setFolderId(defaultFolderId || folders[0]?.id || '');
      if (initialFile) {
        setFile(initialFile);
        const baseName = initialFile.name.replace(/\.[^/.]+$/, '');
        setTitle(baseName);
      } else {
        setFile(null);
        setTitle(sourceAppName ? (lang === 'ar' ? `شهادة ${sourceAppName}` : `Attestation ${sourceAppName}`) : '');
      }
      setExpiryDate('');
      setNotes('');
      setPinned(false);
      setStorageLocation(defaultStorageMode);
      setShareToCloudAfterSave(defaultStorageMode !== 'phone');
      setError('');
    }
  }, [isOpen, defaultFolderId, defaultStorageMode, initialFile, sourceAppName, folders, lang]);

  if (!isOpen) return null;

  const handleFilePick = (picked: File | undefined) => {
    if (!picked) return;
    setFile(picked);
    setError('');
    if (!title.trim() || (sourceAppName && title.includes(sourceAppName))) {
      const cleaned = picked.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      setTitle(cleaned || (lang === 'ar' ? 'وثيقة جديدة' : 'Nouveau document'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError(
        lang === 'ar'
          ? 'يرجى اختيار ملف أو التقاط صورة للوثيقة أولاً.'
          : 'Veuillez sélectionner un fichier ou prendre une photo.'
      );
      return;
    }
    if (!folderId) {
      setError(lang === 'ar' ? 'يرجى اختيار المجلد.' : 'Veuillez choisir un dossier.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const now = Date.now();
      const detectedMediaKind = file.type.startsWith('image/')
        ? 'photo'
        : file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : 'document';
      const doc: VaultDocument = {
        id: `doc-${now}-${Math.random().toString(36).slice(2, 8)}`,
        folderId,
        title: title.trim() || file.name,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        mediaKind: detectedMediaKind,
        size: file.size,
        blob: file,
        notes: notes.trim() || undefined,
        expiryDate: expiryDate || undefined,
        pinned,
        sourceAppName: sourceAppName || undefined,
        storageLocation,
        createdAt: now,
        updatedAt: now,
      };
      await onSave(doc, storageLocation !== 'phone' && shareToCloudAfterSave);
      onClose();
    } catch {
      setError(
        lang === 'ar'
          ? 'تعذر حفظ الوثيقة في ذاكرة الهاتف. تحقق من المساحة المتوفرة.'
          : 'Impossible d’enregistrer le document.'
      );
    } finally {
      setSaving(false);
    }
  };

  const selectedFolder = folders.find((f) => f.id === folderId);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden dark:bg-slate-700" />

        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            {selectedFolder && (
              <FolderIconBadge icon={selectedFolder.icon} color={selectedFolder.color} size="sm" />
            )}
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'حفظ وثيقة في الخزنة' : 'Enregistrer un document'}
              </h2>
              {sourceAppName && (
                <p className="text-xs text-teal-700 dark:text-teal-400">
                  {lang === 'ar'
                    ? `توجيه مباشر من ${sourceAppName}`
                    : `Enregistrement direct depuis ${sourceAppName}`}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label={lang === 'ar' ? 'إغلاق' : 'Fermer'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* File Pickers */}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,image/*,video/*,audio/*,.doc,.docx,.xls,.xlsx,.txt,.csv"
            className="hidden"
            onChange={(e) => handleFilePick(e.target.files?.[0])}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => handleFilePick(e.target.files?.[0])}
          />

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[56px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-600 hover:bg-teal-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-teal-500"
            >
              <Upload className="h-5 w-5 text-teal-700 dark:text-teal-400" />
              <span>{lang === 'ar' ? 'اختيار PDF أو صورة' : 'Fichier PDF / Image'}</span>
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="flex min-h-[56px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-600 hover:bg-teal-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-teal-500"
            >
              <Camera className="h-5 w-5 text-teal-700 dark:text-teal-400" />
              <span>{lang === 'ar' ? 'تصوير بالكاميرا' : 'Prendre une photo'}</span>
            </button>
          </div>

          {file && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/60 px-4 py-3 dark:border-teal-900 dark:bg-teal-950/40">
              <div className="flex min-w-0 items-center gap-3">
                <FileText className="h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {file.name}
                  </p>
                  <p className="font-mono-nums text-xs text-slate-600 dark:text-slate-400">
                    {formatBytes(file.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFile(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-white dark:hover:bg-slate-800"
                aria-label="Remove file"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Target Folder */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
              <span>
                {lang === 'ar'
                  ? 'اسم الملف / المجلد الذي ستُحفظ فيه الوثيقة'
                  : 'Dossier de destination'}
              </span>
            </label>
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {folders.some((f) => f.space === 'pro') &&
              folders.some((f) => (f.space ?? 'personal') === 'personal') ? (
                <>
                  <optgroup
                    label={
                      lang === 'ar'
                        ? 'البارتيكلي (الملفات الشخصية والإدارات)'
                        : 'Particulier (Personnel & Administrations)'
                    }
                  >
                    {folders
                      .filter((f) => (f.space ?? 'personal') === 'personal')
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {lang === 'ar' ? `${f.nameAr} — ${f.nameFr}` : f.nameFr}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup
                    label={
                      lang === 'ar'
                        ? 'البروفيسيونال (العمل والمخبزة)'
                        : 'Professionnel (Entreprise)'
                    }
                  >
                    {folders
                      .filter((f) => f.space === 'pro')
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {lang === 'ar' ? `${f.nameAr} — ${f.nameFr}` : f.nameFr}
                        </option>
                      ))}
                  </optgroup>
                </>
              ) : (
                folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {lang === 'ar' ? `${f.nameAr} — ${f.nameFr}` : f.nameFr}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Document Title */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'ar' ? 'اسم الوثيقة / الشهادة' : 'Titre du document'}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'مثال: شهادة الحقوق لاكاف - مارس'
                  : 'Ex: Attestation CAF - Mars'
              }
              className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Expiry + Pin */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'تاريخ الانتهاء (اختياري)' : 'Date d’expiration (optionnel)'}
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="font-mono-nums min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => setPinned((p) => !p)}
                className={`flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition-colors ${
                  pinned
                    ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Pin className="h-4 w-4" />
                <span>{lang === 'ar' ? 'تثبيت للوصول السريع' : 'Épingler en favoris'}</span>
              </button>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'ar' ? 'ملاحظات (اختياري)' : 'Notes (optionnel)'}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                lang === 'ar' ? 'رقم الملف أو ملاحظة مهمة...' : 'Numéro de dossier ou remarque...'
              }
              className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Storage Destination Boxes: Phone / Cloud / Both */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'ar' ? 'مكان حفظ الذاكرة' : 'Emplacement de stockage'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    key: 'phone',
                    icon: Smartphone,
                    ar: 'في الهاتف',
                    fr: 'Téléphone',
                  },
                  {
                    key: 'cloud',
                    icon: Cloud,
                    ar: 'سحابية',
                    fr: 'Cloud',
                  },
                  {
                    key: 'both',
                    icon: Layers,
                    ar: 'الهاتف + السحابة',
                    fr: 'Les deux',
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = storageLocation === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setStorageLocation(opt.key);
                    }}
                    className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{lang === 'ar' ? opt.ar : opt.fr}</span>
                  </button>
                );
              })}
            </div>

            {storageLocation !== 'phone' && (
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={shareToCloudAfterSave}
                  onChange={(e) => setShareToCloudAfterSave(e.target.checked)}
                  className="h-4 w-4 rounded accent-teal-700"
                />
                <span>
                  {lang === 'ar'
                    ? 'فتح قائمة مشاركة الهاتف (Google Drive، البريد...) فور الحفظ'
                    : 'Ouvrir le menu de partage du téléphone (Drive, e-mail...) après l’enregistrement'}
                </span>
              </label>
            )}
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {lang === 'ar' ? 'إلغاء' : 'Annuler'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] flex-[2] rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
            >
              {saving
                ? lang === 'ar'
                  ? 'جاري الحفظ...'
                  : 'Enregistrement...'
                : storageLocation === 'both'
                  ? lang === 'ar'
                    ? 'حفظ في الهاتف + السحابة'
                    : 'Enregistrer (Téléphone + Cloud)'
                  : storageLocation === 'cloud'
                    ? lang === 'ar'
                      ? 'حفظ وتجهيز للسحابة'
                      : 'Enregistrer & Cloud'
                    : lang === 'ar'
                      ? 'حفظ في ذاكرة الهاتف'
                      : 'Enregistrer sur l’appareil'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
