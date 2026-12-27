import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  FolderInput,
  Headphones,
  Pin,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { VaultDocument, VaultFolder, VaultLanguage } from '../types/vault';
import { formatBytes, formatDateShort, getExpiryStatus } from '../lib/formatters';
import { getLocalizedFolderName, pickLang } from '../lib/i18n';

interface DocumentViewerModalProps {
  doc: VaultDocument | null;
  folders: VaultFolder[];
  lang: VaultLanguage;
  onClose: () => void;
  onUpdate: (updated: VaultDocument) => Promise<void>;
  onDelete: (docId: string) => Promise<void>;
}

export const DocumentViewerModal: React.FC<DocumentViewerModalProps> = ({
  doc,
  folders,
  lang,
  onClose,
  onUpdate,
  onDelete,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [moving, setMoving] = useState(false);

  const objectUrl = useMemo(() => {
    if (!doc) return '';
    return URL.createObjectURL(doc.blob);
  }, [doc]);

  useEffect(() => {
    setConfirmDelete(false);
    setMoving(false);
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [objectUrl]);

  if (!doc) return null;

  const isImage =
    doc.mediaKind === 'photo' || doc.mimeType.startsWith('image/');
  const isAudio =
    doc.mediaKind === 'audio' ||
    doc.mimeType.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(doc.fileName);
  const isVideo =
    !isAudio &&
    (doc.mediaKind === 'video' ||
      doc.mimeType.startsWith('video/') ||
      /\.(mp4|webm|mov|m4v|mkv|avi|3gp)$/i.test(doc.fileName));
  const isPdf =
    doc.mimeType === 'application/pdf' || doc.fileName.toLowerCase().endsWith('.pdf');
  const folder = folders.find((f) => f.id === doc.folderId);
  const expiry = getExpiryStatus(doc.expiryDate);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = doc.fileName || `${doc.title}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleShare = async () => {
    if (!navigator.share) {
      handleDownload();
      return;
    }
    try {
      const file = new File([doc.blob], doc.fileName, { type: doc.mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: doc.title,
          files: [file],
        });
      } else {
        handleDownload();
      }
    } catch {
      // User cancelled share
    }
  };

  const handleMoveFolder = async (newFolderId: string) => {
    if (newFolderId === doc.folderId) {
      setMoving(false);
      return;
    }
    await onUpdate({ ...doc, folderId: newFolderId, updatedAt: Date.now() });
    setMoving(false);
  };

  const handleTogglePin = async () => {
    await onUpdate({ ...doc, pinned: !doc.pinned, updatedAt: Date.now() });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:max-w-3xl sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">
              {doc.title}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{folder ? getLocalizedFolderName(folder, lang) : ''}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-nums">{formatBytes(doc.size)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-nums">{formatDateShort(doc.createdAt, lang)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label={pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Document Preview Area */}
        <div className="flex-1 overflow-y-auto bg-slate-100 p-4 dark:bg-slate-950">
          {isImage ? (
            <div className="flex items-center justify-center">
              <img
                src={objectUrl}
                alt={doc.title}
                referrerPolicy="no-referrer"
                className="max-h-[55dvh] w-auto rounded-xl object-contain shadow-sm"
              />
            </div>
          ) : isVideo ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-black dark:border-slate-800">
              <video
                src={objectUrl}
                controls
                playsInline
                preload="metadata"
                className="max-h-[55dvh] w-full bg-black"
              />
            </div>
          ) : isAudio ? (
            <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                <Headphones className="h-8 w-8" />
              </div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {doc.title}
              </p>
              <audio src={objectUrl} controls preload="metadata" className="w-full max-w-md" />
            </div>
          ) : isPdf ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800">
              <iframe
                src={objectUrl}
                title={doc.title}
                className="h-[52dvh] w-full bg-white"
              />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <FileText className="h-12 w-12 text-slate-400" />
              <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                {doc.fileName}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {pickLang(
                  lang,
                  'اضغط على تنزيل أو مشاركة لفتح هذا الملف',
                  'Téléchargez ou partagez pour ouvrir ce fichier',
                  'Download or share to open this file'
                )}
              </p>
            </div>
          )}

          {/* Metadata & Expiry Details */}
          {(doc.notes || doc.expiryDate || doc.sourceAppName) && (
            <div className="mt-4 space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
              {doc.expiryDate && (
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {expiry.state === 'expired' ? (
                    <>
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                      <span className="text-rose-700 dark:text-rose-400">
                        {pickLang(
                          lang,
                          `منتهي الصلاحية (${formatDateShort(doc.expiryDate, lang)})`,
                          `Expiré le ${formatDateShort(doc.expiryDate, lang)}`,
                          `Expired on ${formatDateShort(doc.expiryDate, lang)}`
                        )}
                      </span>
                    </>
                  ) : expiry.state === 'soon' ? (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <span className="text-amber-700 dark:text-amber-400">
                        {pickLang(
                          lang,
                          `ينتهي قريباً: ${formatDateShort(doc.expiryDate, lang)} (متبقي ${expiry.daysLeft} يوم)`,
                          `Expire bientôt : ${formatDateShort(doc.expiryDate, lang)}`,
                          `Expires soon: ${formatDateShort(doc.expiryDate, lang)}`
                        )}
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-700 dark:text-emerald-400">
                        {pickLang(
                          lang,
                          `صالح حتى ${formatDateShort(doc.expiryDate, lang)}`,
                          `Valide jusqu’au ${formatDateShort(doc.expiryDate, lang)}`,
                          `Valid until ${formatDateShort(doc.expiryDate, lang)}`
                        )}
                      </span>
                    </>
                  )}
                </div>
              )}

              {doc.sourceAppName && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {pickLang(
                    lang,
                    `مصدر الشهادة: ${doc.sourceAppName}`,
                    `Source : ${doc.sourceAppName}`,
                    `Source: ${doc.sourceAppName}`
                  )}
                </p>
              )}

              {doc.notes && (
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {doc.notes}
                </p>
              )}
            </div>
          )}

          {moving && (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                {pickLang(lang, 'نقل الوثيقة إلى ملف آخر:', 'Déplacer vers un autre dossier :', 'Move document to another folder:')}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {folders.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => handleMoveFolder(f.id)}
                    className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      f.id === doc.folderId
                        ? 'border-teal-700 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {getLocalizedFolderName(f, lang)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Download className="h-4 w-4" />
              <span>{pickLang(lang, 'تنزيل', 'Télécharger', 'Download')}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Share2 className="h-4 w-4" />
              <span>{pickLang(lang, 'مشاركة', 'Partager', 'Share')}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleTogglePin}
              className={`flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                doc.pinned
                  ? 'border-teal-700 bg-teal-50 text-teal-700 dark:border-teal-500 dark:bg-teal-950 dark:text-teal-300'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
              }`}
              title={pickLang(lang, 'تثبيت', 'Épingler', 'Pin')}
            >
              <Pin className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setMoving((m) => !m)}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              title={pickLang(lang, 'نقل لملف آخر', 'Déplacer', 'Move folder')}
            >
              <FolderInput className="h-4 w-4" />
            </button>

            {confirmDelete ? (
              <button
                type="button"
                onClick={async () => {
                  await onDelete(doc.id);
                  onClose();
                }}
                className="min-h-[44px] rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                {pickLang(lang, 'تأكيد الحذف', 'Confirmer', 'Confirm delete')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:hover:bg-rose-950/50"
                title={pickLang(lang, 'حذف', 'Supprimer', 'Delete')}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
