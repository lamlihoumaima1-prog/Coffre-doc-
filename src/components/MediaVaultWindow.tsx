import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  FolderOpen,
  Headphones,
  Image as ImageIcon,
  Mic,
  Search,
  Square,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { StorageLocationMode, VaultDocument, VaultFolder, VaultLanguage } from '../types/vault';
import { formatBytes, formatDateShort } from '../lib/formatters';
import { getLocalizedFolderName, pickLang } from '../lib/i18n';

export type MediaWindowKind = 'photos' | 'video' | 'audio';

interface MediaVaultWindowProps {
  kind: MediaWindowKind;
  documents: VaultDocument[];
  folders: VaultFolder[];
  storageMode: StorageLocationMode;
  lang: VaultLanguage;
  onSaveToVault: (doc: VaultDocument, shareToCloudAfterSave?: boolean) => Promise<void>;
  onOpenDocument: (doc: VaultDocument) => void;
  onDeleteDocument: (docId: string) => Promise<void>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

export function isPhotoDoc(doc: VaultDocument): boolean {
  return doc.mediaKind === 'photo' || doc.mimeType.startsWith('image/');
}

export function isAudioDoc(doc: VaultDocument): boolean {
  return (
    doc.mediaKind === 'audio' ||
    doc.mimeType.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(doc.fileName)
  );
}

export function isVideoDoc(doc: VaultDocument): boolean {
  if (isAudioDoc(doc)) return false;
  return (
    doc.mediaKind === 'video' ||
    doc.mimeType.startsWith('video/') ||
    /\.(mp4|webm|mov|m4v|mkv|avi|3gp)$/i.test(doc.fileName)
  );
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface MediaCardPreviewProps {
  doc: VaultDocument;
  kind: MediaWindowKind;
  folderName: string;
  lang: VaultLanguage;
  onOpen: () => void;
  onDelete: () => void;
}

const MediaCardPreview: React.FC<MediaCardPreviewProps> = ({
  doc,
  kind,
  folderName,
  lang,
  onOpen,
  onDelete,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const objectUrl = useMemo(() => URL.createObjectURL(doc.blob), [doc.blob]);

  useEffect(() => {
    setImgFailed(false);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  if (kind === 'audio') {
    return (
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
            <Headphones className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onOpen}
              className="block max-w-full truncate text-start text-sm font-bold text-slate-900 hover:text-teal-700 dark:text-white dark:hover:text-teal-300"
            >
              {doc.title}
            </button>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              {folderName && (
                <>
                  <span>{folderName}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="font-mono-nums">{formatBytes(doc.size)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-nums">{formatDateShort(doc.createdAt, lang)}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:max-w-md sm:flex-1 sm:justify-end">
          <audio
            src={objectUrl}
            controls
            preload="metadata"
            className="h-10 w-full sm:max-w-[260px]"
          />
          <button
            type="button"
            onClick={onOpen}
            aria-label={pickLang(lang, 'فتح التفاصيل', 'Ouvrir', 'Open')}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Eye className="h-4 w-4" />
          </button>
          {confirmDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700"
            >
              {pickLang(lang, 'تأكيد الحذف', 'Confirmer', 'Confirm')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label={pickLang(lang, 'حذف', 'Supprimer', 'Delete')}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  if (kind === 'video') {
    return (
      <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="aspect-video w-full bg-slate-950">
          <video
            src={objectUrl}
            controls
            playsInline
            preload="metadata"
            className="h-full w-full object-contain"
          />
        </div>
        <div className="flex flex-1 flex-col justify-between gap-3 p-4">
          <div>
            <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
              {doc.title}
            </h3>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              {folderName && (
                <>
                  <span>{folderName}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="font-mono-nums">{formatBytes(doc.size)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-nums">{formatDateShort(doc.createdAt, lang)}</span>
            </p>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{pickLang(lang, 'عرض ومشاركة', 'Ouvrir & partager', 'Open & share')}</span>
            </button>
            {confirmDelete ? (
              <button
                type="button"
                onClick={onDelete}
                className="min-h-[40px] whitespace-nowrap rounded-xl bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700"
              >
                {pickLang(lang, 'تأكيد', 'Supprimer', 'Delete')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label={pickLang(lang, 'حذف', 'Supprimer', 'Delete')}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // photos
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        onClick={onOpen}
        className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800"
      >
        {!imgFailed ? (
          <img
            src={objectUrl}
            alt={doc.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-200 hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-slate-400">
            <ImageIcon className="h-8 w-8" />
          </div>
        )}
      </button>
      <div className="flex flex-1 flex-col justify-between gap-2 p-3">
        <div>
          <button
            type="button"
            onClick={onOpen}
            className="block w-full truncate text-start text-xs font-bold text-slate-900 hover:text-teal-700 dark:text-white dark:hover:text-teal-300"
          >
            {doc.title}
          </button>
          <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            {folderName && (
              <>
                <span className="max-w-[110px] truncate">{folderName}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="font-mono-nums">{formatBytes(doc.size)}</span>
          </p>
        </div>
        <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-xl bg-slate-100 px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{pickLang(lang, 'فتح', 'Ouvrir', 'Open')}</span>
          </button>
          {confirmDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="min-h-[36px] whitespace-nowrap rounded-xl bg-rose-600 px-2.5 text-[11px] font-bold text-white"
            >
              {pickLang(lang, 'حذف', 'Oui', 'Confirm')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label={pickLang(lang, 'حذف', 'Supprimer', 'Delete')}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const MediaVaultWindow: React.FC<MediaVaultWindowProps> = ({
  kind,
  documents,
  folders,
  storageMode,
  lang,
  onSaveToVault,
  onOpenDocument,
  onDeleteDocument,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterFolderId, setFilterFolderId] = useState<string>('all');
  const [targetFolderId, setTargetFolderId] = useState<string>(folders[0]?.id ?? '');
  const [busy, setBusy] = useState(false);

  // Live audio/video recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingKind, setRecordingKind] = useState<'audio' | 'video' | null>(null);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordTitle, setRecordTitle] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const cancelRecordingRef = useRef(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!targetFolderId || !folders.some((f) => f.id === targetFolderId)) {
      setTargetFolderId(folders[0]?.id ?? '');
    }
  }, [folders, targetFolderId]);

  const stopStreamAndTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setIsRecording(false);
    setRecordingKind(null);
    setRecordSeconds(0);
  };

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopStreamAndTimer();
    };
  }, [kind]);

  const windowDocs = useMemo(() => {
    const matching = documents.filter((doc) => {
      if (kind === 'photos') return isPhotoDoc(doc);
      if (kind === 'video') return isVideoDoc(doc);
      return isAudioDoc(doc);
    });
    return matching.sort((a, b) => b.createdAt - a.createdAt);
  }, [documents, kind]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return windowDocs.filter((doc) => {
      if (filterFolderId !== 'all' && doc.folderId !== filterFolderId) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.fileName.toLowerCase().includes(q) ||
        (doc.notes?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [windowDocs, filterFolderId, searchQuery]);

  const totalBytes = useMemo(
    () => windowDocs.reduce((acc, d) => acc + d.size, 0),
    [windowDocs]
  );

  const personalFolders = useMemo(
    () => folders.filter((f) => (f.space ?? 'personal') !== 'pro'),
    [folders]
  );
  const proFolders = useMemo(
    () => folders.filter((f) => f.space === 'pro'),
    [folders]
  );

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const destFolder = targetFolderId || folders[0]?.id || 'vault-media';
    setBusy(true);
    try {
      let savedCount = 0;
      for (const file of Array.from(files)) {
        const now = Date.now();
        const fallbackMime =
          kind === 'photos'
            ? 'image/jpeg'
            : kind === 'video'
              ? 'video/mp4'
              : 'audio/mpeg';
        const cleanTitle =
          file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') ||
          (kind === 'photos'
            ? pickLang(lang, 'صورة', 'Photo', 'Photo')
            : kind === 'video'
              ? pickLang(lang, 'فيديو', 'Vidéo', 'Video')
              : pickLang(lang, 'تسجيل صوتي', 'Audio', 'Audio'));

        await onSaveToVault({
          id: `doc-${now}-${Math.random().toString(36).slice(2, 8)}`,
          folderId: destFolder,
          title: cleanTitle,
          fileName: file.name,
          mimeType: file.type || fallbackMime,
          mediaKind: kind === 'photos' ? 'photo' : kind === 'video' ? 'video' : 'audio',
          size: file.size,
          blob: file,
          storageLocation: storageMode,
          createdAt: now,
          updatedAt: now,
        });
        savedCount++;
      }
      if (savedCount > 1) {
        onNotify(
          'ok',
          pickLang(
            lang,
            `تم حفظ ${savedCount} ملفات في الخزنة`,
            `${savedCount} fichiers enregistrés dans le coffre`,
            `${savedCount} files saved to vault`
          )
        );
      }
    } catch {
      onNotify(
        'err',
        pickLang(
          lang,
          'تعذر حفظ الملفات في الخزنة',
          'Erreur lors de la sauvegarde',
          'Failed to save files to vault'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const startLiveRecording = async (mode: 'audio' | 'video') => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify(
        'err',
        pickLang(
          lang,
          'التسجيل المباشر غير مدعوم في هذا المتصفح، يمكنك إضافة الملف من الجهاز.',
          'Enregistrement direct non pris en charge par ce navigateur.',
          'Live recording is not supported on this browser.'
        )
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        mode === 'video'
          ? { video: { facingMode: 'environment' }, audio: true }
          : { audio: true }
      );
      mediaStreamRef.current = stream;
      cancelRecordingRef.current = false;
      recordedChunksRef.current = [];
      setRecordingKind(mode);
      setIsRecording(true);
      setRecordSeconds(0);

      if (mode === 'video' && liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play().catch(() => undefined);
      }

      const preferredTypes =
        mode === 'video'
          ? ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4']
          : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'];
      const chosenMime = preferredTypes.find((t) =>
        MediaRecorder.isTypeSupported(t)
      );

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldCancel = cancelRecordingRef.current;
        const chunks = [...recordedChunksRef.current];
        const finalMime =
          recorder.mimeType ||
          (mode === 'video' ? 'video/webm' : 'audio/webm');
        const titleSnapshot = recordTitle.trim();
        stopStreamAndTimer();

        if (shouldCancel || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: finalMime });
        const ext = finalMime.includes('mp4')
          ? 'mp4'
          : finalMime.includes('ogg')
            ? 'ogg'
            : 'webm';
        const now = Date.now();
        const defaultTitle =
          mode === 'video'
            ? pickLang(
                lang,
                `فيديو مسجل ${formatDateShort(now, lang)}`,
                `Vidéo ${formatDateShort(now, lang)}`,
                `Video ${formatDateShort(now, lang)}`
              )
            : pickLang(
                lang,
                `تسجيل صوتي ${formatDateShort(now, lang)}`,
                `Audio ${formatDateShort(now, lang)}`,
                `Audio ${formatDateShort(now, lang)}`
              );

        const finalTitle = titleSnapshot || defaultTitle;
        const destFolder = targetFolderId || folders[0]?.id || 'vault-media';

        try {
          await onSaveToVault({
            id: `doc-${now}-${Math.random().toString(36).slice(2, 8)}`,
            folderId: destFolder,
            title: finalTitle,
            fileName: `${mode}-${now}.${ext}`,
            mimeType: finalMime,
            mediaKind: mode === 'video' ? 'video' : 'audio',
            size: blob.size,
            blob,
            storageLocation: storageMode,
            createdAt: now,
            updatedAt: now,
          });
          setRecordTitle('');
        } catch {
          onNotify(
            'err',
            pickLang(
              lang,
              'تعذر حفظ التسجيل',
              'Erreur lors de la sauvegarde',
              'Failed to save recording'
            )
          );
        }
      };

      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      stopStreamAndTimer();
      onNotify(
        'err',
        pickLang(
          lang,
          'يرجى السماح بالوصول إلى الميكروفون أو الكاميرا للتسجيل.',
          'Autorisez l’accès au micro ou à la caméra pour enregistrer.',
          'Allow microphone or camera access to record.'
        )
      );
    }
  };

  const stopAndSaveRecording = () => {
    cancelRecordingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelRecording = () => {
    cancelRecordingRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      stopStreamAndTimer();
    }
  };

  const meta =
    kind === 'photos'
      ? {
          titleAr: 'خزنة الصور',
          titleFr: 'Coffre Photos',
          titleEn: 'Photo Vault',
          descAr: 'التقط صوراً أو استوردها واحفظها بأمان داخل هاتفك بدون إنترنت.',
          descFr: 'Capturez et conservez vos photos hors-ligne dans votre coffre.',
          descEn: 'Capture and keep your photos offline safely inside your vault.',
          countAr: `${windowDocs.length} صور`,
          countFr: `${windowDocs.length} photos`,
          countEn: `${windowDocs.length} photos`,
          emptyAr: 'لا توجد صور محفوظة بعد. التقط صورة أو استورد صوراً من هاتفك.',
          emptyFr: 'Aucune photo enregistrée pour le moment.',
          emptyEn: 'No photos saved yet. Take a photo or import from your device.',
          accept: 'image/*',
        }
      : kind === 'video'
        ? {
            titleAr: 'خزنة الفيديو',
            titleFr: 'Coffre Vidéo',
            titleEn: 'Video Vault',
            descAr: 'سجّل مقاطع الفيديو أو أضف فيديوهات من جهازك لتعمل أوفلاين.',
            descFr: 'Enregistrez ou importez vos vidéos pour les lire hors-ligne.',
            descEn: 'Record or import your videos to play them anytime offline.',
            countAr: `${windowDocs.length} فيديوهات`,
            countFr: `${windowDocs.length} vidéos`,
            countEn: `${windowDocs.length} videos`,
            emptyAr: 'لا توجد فيديوهات محفوظة بعد. سجّل فيديو أو أضفه من جهازك.',
            emptyFr: 'Aucune vidéo enregistrée pour le moment.',
            emptyEn: 'No videos saved yet. Record or import one from your device.',
            accept: 'video/*',
          }
        : {
            titleAr: 'خزنة الأوديو',
            titleFr: 'Coffre Audio',
            titleEn: 'Audio Vault',
            descAr: 'سجّل ملاحظاتك الصوتية أو أضف ملفات الأوديو في خزنتك الأوفلاين.',
            descFr: 'Enregistrez vos mémos vocaux ou importez vos fichiers audio.',
            descEn: 'Record voice memos or import audio files into your offline vault.',
            countAr: `${windowDocs.length} ملفات صوتية`,
            countFr: `${windowDocs.length} fichiers audio`,
            countEn: `${windowDocs.length} audio files`,
            emptyAr: 'لا توجد ملفات أوديو محفوظة بعد. ابدأ تسجيلاً صوتياً أو استورد ملفاً.',
            emptyFr: 'Aucun fichier audio enregistré pour le moment.',
            emptyEn: 'No audio files saved yet. Start recording or import an audio file.',
            accept: 'audio/*',
          };

  return (
    <div className="space-y-6">
      {/* Window Heading & Live Metrics */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/80 pb-5 lg:flex-row lg:items-end dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
            {pickLang(lang, meta.titleAr, meta.titleFr, meta.titleEn)}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {pickLang(lang, meta.descAr, meta.descFr, meta.descEn)}
          </p>
          <p className="font-mono-nums mt-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            {pickLang(lang, meta.countAr, meta.countFr, meta.countEn)} · {formatBytes(totalBytes)}
          </p>
        </div>

        {/* Capture / Upload Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {kind === 'photos' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <Camera className="h-4 w-4 shrink-0" />
                <span>{pickLang(lang, 'تصوير بالكاميرا', 'Prendre une photo', 'Take photo')}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
              >
                <Upload className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                <span>{pickLang(lang, 'إضافة صور من الهاتف', 'Importer photos', 'Import photos')}</span>
              </button>
            </>
          )}

          {kind === 'video' && (
            <>
              {!isRecording && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void startLiveRecording('video')}
                  className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  <Video className="h-4 w-4 shrink-0" />
                  <span>{pickLang(lang, 'تسجيل فيديو مباشر', 'Filmer en direct', 'Record video')}</span>
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
              >
                <Camera className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                <span>{pickLang(lang, 'كاميرا الهاتف', 'Caméra', 'Camera')}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
              >
                <Upload className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                <span>{pickLang(lang, 'إضافة فيديو', 'Importer vidéo', 'Import video')}</span>
              </button>
            </>
          )}

          {kind === 'audio' && (
            <>
              {!isRecording && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void startLiveRecording('audio')}
                  className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  <Mic className="h-4 w-4 shrink-0" />
                  <span>{pickLang(lang, 'تسجيل صوتي جديد', 'Enregistrer un audio', 'Record audio')}</span>
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
              >
                <Upload className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                <span>{pickLang(lang, 'إضافة أوديو من الهاتف', 'Importer audio', 'Import audio')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Recorder Panel */}
      {isRecording && (
        <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-4 dark:border-rose-900/60 dark:bg-rose-950/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="font-mono-nums text-base font-bold text-rose-700 dark:text-rose-300">
                {formatTimer(recordSeconds)}
              </span>
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {recordingKind === 'video'
                  ? pickLang(lang, 'جاري تسجيل الفيديو...', 'Enregistrement vidéo...', 'Recording video...')
                  : pickLang(lang, 'جاري تسجيل الصوت...', 'Enregistrement audio...', 'Recording audio...')}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={stopAndSaveRecording}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>{pickLang(lang, 'إيقاف وحفظ', 'Arrêter et enregistrer', 'Stop & save')}</span>
              </button>
              <button
                type="button"
                onClick={cancelRecording}
                aria-label={pickLang(lang, 'إلغاء', 'Annuler', 'Cancel')}
                className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <input
            type="text"
            value={recordTitle}
            onChange={(e) => setRecordTitle(e.target.value)}
            placeholder={pickLang(
              lang,
              'اكتب اسماً للتسجيل (اختياري)...',
              'Nom de l’enregistrement (optionnel)...',
              'Recording title (optional)...'
            )}
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />

          {recordingKind === 'video' && (
            <video
              ref={liveVideoRef}
              muted
              playsInline
              className="max-h-64 w-full rounded-xl bg-black object-contain"
            />
          )}
        </div>
      )}

      {/* Search + Folder Filter + Destination Picker */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={pickLang(lang, 'ابحث في هذه الخزنة...', 'Rechercher ici...', 'Search here...')}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pr-10 pl-4 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
          />
        </div>

        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900">
          <span className="shrink-0 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {pickLang(lang, 'تصفية:', 'Filtre :', 'Filter:')}
          </span>
          <select
            value={filterFolderId}
            onChange={(e) => setFilterFolderId(e.target.value)}
            className="min-h-[42px] w-full bg-transparent text-xs font-bold text-slate-900 outline-none dark:text-white"
          >
            <option value="all">
              {pickLang(lang, 'جميع الملفات', 'Tous les dossiers', 'All folders')}
            </option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {getLocalizedFolderName(f, lang)}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900">
          <FolderOpen className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
          <span className="shrink-0 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {pickLang(lang, 'الحفظ في:', 'Enregistrer :', 'Save in:')}
          </span>
          <select
            value={targetFolderId}
            onChange={(e) => setTargetFolderId(e.target.value)}
            className="min-h-[42px] w-full bg-transparent text-xs font-bold text-slate-900 outline-none dark:text-white"
          >
            {personalFolders.length > 0 && (
              <optgroup label={pickLang(lang, 'البارتيكلي', 'Particulier', 'Personal')}>
                {personalFolders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {getLocalizedFolderName(f, lang)}
                  </option>
                ))}
              </optgroup>
            )}
            {proFolders.length > 0 && (
              <optgroup label={pickLang(lang, 'البروفيسيونال', 'Pro', 'Business')}>
                {proFolders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {getLocalizedFolderName(f, lang)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      </div>

      {/* Hidden inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept={meta.accept}
        multiple
        className="hidden"
        onChange={(e) => {
          void handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {kind !== 'audio' && (
        <input
          ref={cameraInputRef}
          type="file"
          accept={meta.accept}
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }}
        />
      )}

      {/* Content List / Grid */}
      {filteredDocs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center dark:border-slate-700 dark:bg-slate-900">
          {kind === 'photos' ? (
            <ImageIcon className="h-10 w-10 text-slate-400" />
          ) : kind === 'video' ? (
            <Video className="h-10 w-10 text-slate-400" />
          ) : (
            <Headphones className="h-10 w-10 text-slate-400" />
          )}
          <p className="mt-3 max-w-md text-sm font-semibold text-slate-700 dark:text-slate-200">
            {searchQuery.trim()
              ? pickLang(lang, 'لا توجد نتائج مطابقة للبحث.', 'Aucun résultat trouvé.', 'No matching results.')
              : pickLang(lang, meta.emptyAr, meta.emptyFr, meta.emptyEn)}
          </p>
        </div>
      ) : kind === 'audio' ? (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {filteredDocs.map((doc) => {
            const folder = folders.find((f) => f.id === doc.folderId);
            return (
              <MediaCardPreview
                key={doc.id}
                doc={doc}
                kind="audio"
                folderName={folder ? getLocalizedFolderName(folder, lang) : ''}
                lang={lang}
                onOpen={() => onOpenDocument(doc)}
                onDelete={() => void onDeleteDocument(doc.id)}
              />
            );
          })}
        </div>
      ) : kind === 'video' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredDocs.map((doc) => {
            const folder = folders.find((f) => f.id === doc.folderId);
            return (
              <MediaCardPreview
                key={doc.id}
                doc={doc}
                kind="video"
                folderName={folder ? getLocalizedFolderName(folder, lang) : ''}
                lang={lang}
                onOpen={() => onOpenDocument(doc)}
                onDelete={() => void onDeleteDocument(doc.id)}
              />
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
          {filteredDocs.map((doc) => {
            const folder = folders.find((f) => f.id === doc.folderId);
            return (
              <MediaCardPreview
                key={doc.id}
                doc={doc}
                kind="photos"
                folderName={folder ? getLocalizedFolderName(folder, lang) : ''}
                lang={lang}
                onOpen={() => onOpenDocument(doc)}
                onDelete={() => void onDeleteDocument(doc.id)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};
