import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Cloud,
  FileText,
  FolderOpen,
  Layers,
  Mic,
  Pin,
  Smartphone,
  Square,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  StorageLocationMode,
  VaultDocument,
  VaultFolder,
  VaultLanguage,
} from '../types/vault';
import { formatBytes } from '../lib/formatters';
import { getLocalizedFolderName, pickLang } from '../lib/i18n';
import { FolderIconBadge } from './FolderIconBadge';

export type SavePresetKind = 'photo' | 'doc' | 'video' | 'audio';

interface SaveDocumentSheetProps {
  isOpen: boolean;
  onClose: () => void;
  folders: VaultFolder[];
  defaultFolderId: string;
  defaultStorageMode?: StorageLocationMode;
  sourceAppName?: string;
  initialFile?: File | null;
  presetKind?: SavePresetKind;
  lang: VaultLanguage;
  onSave: (doc: VaultDocument, shareToCloudAfterSave?: boolean) => Promise<void>;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SaveDocumentSheet: React.FC<SaveDocumentSheetProps> = ({
  isOpen,
  onClose,
  folders,
  defaultFolderId,
  defaultStorageMode = 'phone',
  sourceAppName,
  initialFile,
  presetKind,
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

  // Built-in live recorder for Audio / Video directly inside SaveDocumentSheet
  const [isRecording, setIsRecording] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'audio' | 'video' | null>(null);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const cancelRecordingRef = useRef(false);

  const stopRecordingStream = () => {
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
    setRecordingMode(null);
    setRecordSeconds(0);
  };

  useEffect(() => {
    if (isOpen) {
      setFolderId(defaultFolderId || folders[0]?.id || '');
      if (initialFile) {
        setFile(initialFile);
        const baseName = initialFile.name.replace(/\.[^/.]+$/, '');
        setTitle(baseName);
      } else {
        setFile(null);
        setTitle(
          sourceAppName
            ? pickLang(
                lang,
                `شهادة ${sourceAppName}`,
                `Attestation ${sourceAppName}`,
                `${sourceAppName} certificate`
              )
            : ''
        );
      }
      setExpiryDate('');
      setNotes('');
      setPinned(false);
      setStorageLocation(defaultStorageMode);
      setShareToCloudAfterSave(defaultStorageMode !== 'phone');
      setError('');
    } else {
      cancelRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopRecordingStream();
    }
  }, [isOpen, defaultFolderId, defaultStorageMode, initialFile, sourceAppName, folders, lang]);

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
      stopRecordingStream();
    };
  }, []);

  if (!isOpen) return null;

  const handleFilePick = (picked: File | undefined) => {
    if (!picked) return;
    setFile(picked);
    setError('');
    if (!title.trim() || (sourceAppName && title.includes(sourceAppName))) {
      const cleaned = picked.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      setTitle(
        cleaned ||
          pickLang(lang, 'وثيقة جديدة', 'Nouveau document', 'New document')
      );
    }
  };

  const startLiveRecording = async (mode: 'audio' | 'video') => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(
        pickLang(
          lang,
          'التسجيل المباشر غير مدعوم في هذا المتصفح، يمكنك اختيار ملف من الجهاز.',
          'Enregistrement direct non pris en charge par ce navigateur.',
          'Live recording is not supported by this browser. Pick a file from your device.'
        )
      );
      return;
    }

    try {
      setError('');
      const stream = await navigator.mediaDevices.getUserMedia(
        mode === 'video'
          ? { video: { facingMode: 'environment' }, audio: true }
          : { audio: true }
      );
      mediaStreamRef.current = stream;
      cancelRecordingRef.current = false;
      recordedChunksRef.current = [];
      setRecordingMode(mode);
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
      const chosenMime = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t));

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldCancel = cancelRecordingRef.current;
        const chunks = [...recordedChunksRef.current];
        const finalMime =
          recorder.mimeType || (mode === 'video' ? 'video/webm' : 'audio/webm');
        stopRecordingStream();

        if (shouldCancel || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: finalMime });
        const ext = finalMime.includes('mp4')
          ? 'mp4'
          : finalMime.includes('ogg')
            ? 'ogg'
            : 'webm';
        const now = Date.now();
        const recordedFile = new File([blob], `${mode}-${now}.${ext}`, {
          type: finalMime,
        });
        setFile(recordedFile);
        if (!title.trim()) {
          setTitle(
            mode === 'video'
              ? pickLang(lang, 'فيديو مسجل', 'Vidéo enregistrée', 'Recorded video')
              : pickLang(lang, 'تسجيل صوتي', 'Mémo vocal', 'Voice recording')
          );
        }
      };

      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      stopRecordingStream();
      setError(
        pickLang(
          lang,
          'يرجى السماح بالوصول إلى الميكروفون أو الكاميرا للتسجيل.',
          'Autorisez l’accès au micro ou à la caméra pour enregistrer.',
          'Allow microphone or camera access to record.'
        )
      );
    }
  };

  const stopRecording = () => {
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
      stopRecordingStream();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError(
        pickLang(
          lang,
          'يرجى اختيار ملف أو التقاط/تسجيل الوسائط أولاً.',
          'Veuillez sélectionner ou enregistrer un fichier d’abord.',
          'Please select, capture, or record a file first.'
        )
      );
      return;
    }
    if (!folderId) {
      setError(
        pickLang(
          lang,
          'يرجى اختيار المجلد الذي ستُسجّل فيه.',
          'Veuillez choisir un dossier de destination.',
          'Please select a destination folder.'
        )
      );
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
        pickLang(
          lang,
          'تعذر حفظ الوثيقة في ذاكرة الهاتف. تحقق من المساحة المتوفرة.',
          'Impossible d’enregistrer le document.',
          'Could not save document. Check available storage space.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const selectedFolder = folders.find((f) => f.id === folderId);

  const fileAccept =
    presetKind === 'photo'
      ? 'image/*'
      : presetKind === 'video'
        ? 'video/*'
        : presetKind === 'audio'
          ? 'audio/*'
          : presetKind === 'doc'
            ? 'application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,image/*'
            : 'application/pdf,image/*,video/*,audio/*,.doc,.docx,.xls,.xlsx,.txt,.csv';

  const modalTitle =
    presetKind === 'photo'
      ? pickLang(lang, 'إضافة صورة واختيار المجلد', 'Ajouter photo', 'Add photo')
      : presetKind === 'doc'
        ? pickLang(lang, 'إضافة وثيقة واختيار المجلد', 'Ajouter doc', 'Add document')
        : presetKind === 'video'
          ? pickLang(lang, 'إضافة أو تسجيل فيديو واختيار المجلد', 'Ajouter vidéo', 'Add video')
          : presetKind === 'audio'
            ? pickLang(lang, 'إضافة أو تسجيل صوت واختيار المجلد', 'Ajouter audio', 'Add audio')
            : pickLang(lang, 'حفظ وثيقة في الخزنة', 'Enregistrer un document', 'Save to vault');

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
                {modalTitle}
              </h2>
              {sourceAppName && (
                <p className="text-xs text-teal-700 dark:text-teal-400">
                  {pickLang(
                    lang,
                    `توجيه مباشر من ${sourceAppName}`,
                    `Enregistrement direct depuis ${sourceAppName}`,
                    `Direct import from ${sourceAppName}`
                  )}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label={pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* File Pickers */}
          <input
            ref={fileInputRef}
            type="file"
            accept={fileAccept}
            className="hidden"
            onChange={(e) => {
              handleFilePick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept={presetKind === 'video' ? 'video/*' : 'image/*'}
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFilePick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {/* Capture / Upload / Record Grid */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-600 hover:bg-teal-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-teal-500"
            >
              <Upload className="h-5 w-5 text-teal-700 dark:text-teal-400" />
              <span>
                {presetKind === 'photo'
                  ? pickLang(lang, 'اختيار صورة من الهاتف', 'Choisir une photo', 'Choose photo')
                  : presetKind === 'video'
                    ? pickLang(lang, 'اختيار فيديو من الهاتف', 'Choisir une vidéo', 'Choose video')
                    : presetKind === 'audio'
                      ? pickLang(lang, 'اختيار ملف صوتي', 'Choisir un audio', 'Choose audio file')
                      : presetKind === 'doc'
                        ? pickLang(lang, 'اختيار ملف PDF / وثيقة', 'Choisir PDF / Doc', 'Choose PDF / Doc')
                        : pickLang(lang, 'اختيار PDF أو ملف', 'Fichier PDF / Image', 'Choose file / PDF')}
              </span>
            </button>

            {presetKind === 'audio' ? (
              <button
                type="button"
                onClick={() => (isRecording ? stopRecording() : void startLiveRecording('audio'))}
                className={`flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-xs font-semibold transition-colors ${
                  isRecording
                    ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-200'
                    : 'border-dashed border-slate-300 bg-slate-50 text-slate-700 hover:border-teal-600 hover:bg-teal-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200'
                }`}
              >
                {isRecording ? (
                  <Square className="h-5 w-5 fill-current text-rose-600" />
                ) : (
                  <Mic className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                )}
                <span>
                  {isRecording
                    ? pickLang(lang, `إيقاف (${formatTimer(recordSeconds)})`, `Stop (${formatTimer(recordSeconds)})`, `Stop (${formatTimer(recordSeconds)})`)
                    : pickLang(lang, 'تسجيل صوتي مباشر', 'Enregistrer audio', 'Record audio')}
                </span>
              </button>
            ) : presetKind === 'video' ? (
              <button
                type="button"
                onClick={() => (isRecording ? stopRecording() : void startLiveRecording('video'))}
                className={`flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-xs font-semibold transition-colors ${
                  isRecording
                    ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-200'
                    : 'border-dashed border-slate-300 bg-slate-50 text-slate-700 hover:border-teal-600 hover:bg-teal-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200'
                }`}
              >
                {isRecording ? (
                  <Square className="h-5 w-5 fill-current text-rose-600" />
                ) : (
                  <Video className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                )}
                <span>
                  {isRecording
                    ? pickLang(lang, `إيقاف (${formatTimer(recordSeconds)})`, `Stop (${formatTimer(recordSeconds)})`, `Stop (${formatTimer(recordSeconds)})`)
                    : pickLang(lang, 'تسجيل فيديو مباشر', 'Filmer vidéo', 'Record video')}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-600 hover:bg-teal-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-teal-500"
              >
                <Camera className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                <span>{pickLang(lang, 'تصوير بالكاميرا', 'Prendre une photo', 'Take a photo')}</span>
              </button>
            )}
          </div>

          {isRecording && (
            <div className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/70 p-3 dark:border-rose-900 dark:bg-rose-950/30">
              <div className="flex items-center justify-between">
                <span className="font-mono-nums text-xs font-bold text-rose-700 dark:text-rose-300">
                  {formatTimer(recordSeconds)} ·{' '}
                  {recordingMode === 'video'
                    ? pickLang(lang, 'جاري تسجيل الفيديو...', 'Enregistrement vidéo...', 'Recording video...')
                    : pickLang(lang, 'جاري تسجيل الصوت...', 'Enregistrement audio...', 'Recording audio...')}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    {pickLang(lang, 'إنهاء وإرفاق', 'Valider', 'Done')}
                  </button>
                  <button
                    type="button"
                    onClick={cancelRecording}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {pickLang(lang, 'إلغاء', 'Annuler', 'Cancel')}
                  </button>
                </div>
              </div>
              {recordingMode === 'video' && (
                <video
                  ref={liveVideoRef}
                  muted
                  playsInline
                  className="max-h-48 w-full rounded-xl bg-black object-contain"
                />
              )}
            </div>
          )}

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
                aria-label={pickLang(lang, 'إزالة الملف', 'Retirer', 'Remove file')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Target Folder Selection (Always prominent) */}
          <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-3 dark:border-teal-900/60 dark:bg-teal-950/20">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-teal-900 dark:text-teal-200">
              <FolderOpen className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>
                {pickLang(
                  lang,
                  'اختيار الملف الذي تسجّل فيه',
                  'Choisir le dossier où enregistrer',
                  'Choose destination folder to save into'
                )}
              </span>
            </label>
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {folders.some((f) => f.space === 'pro') &&
              folders.some((f) => (f.space ?? 'personal') === 'personal') ? (
                <>
                  <optgroup
                    label={pickLang(
                      lang,
                      'البارتيكلي (الملفات الشخصية والإدارات)',
                      'Particulier (Personnel & Administrations)',
                      'Personal & Administrations'
                    )}
                  >
                    {folders
                      .filter((f) => (f.space ?? 'personal') === 'personal')
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {getLocalizedFolderName(f, lang)}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup
                    label={pickLang(
                      lang,
                      'البروفيسيونال (العمل والمخبزة)',
                      'Professionnel (Entreprise)',
                      'Business & Pro'
                    )}
                  >
                    {folders
                      .filter((f) => f.space === 'pro')
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {getLocalizedFolderName(f, lang)}
                        </option>
                      ))}
                  </optgroup>
                </>
              ) : (
                folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {getLocalizedFolderName(f, lang)}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Document Title */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {pickLang(lang, 'اسم الوثيقة / التسجيل', 'Titre du document', 'Title')}
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={pickLang(
                lang,
                'مثال: شهادة الحقوق لاكاف - مارس',
                'Ex: Attestation CAF - Mars',
                'E.g., CAF Certificate - March'
              )}
              className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Expiry + Pin */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {pickLang(lang, 'تاريخ الانتهاء (اختياري)', 'Date d’expiration (optionnel)', 'Expiry date (optional)')}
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
                <span>{pickLang(lang, 'تثبيت للوصول السريع', 'Épingler en favoris', 'Pin to favorites')}</span>
              </button>
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {pickLang(lang, 'ملاحظات (اختياري)', 'Notes (optionnel)', 'Notes (optional)')}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={pickLang(
                lang,
                'رقم الملف أو ملاحظة مهمة...',
                'Numéro de dossier ou remarque...',
                'File number or important note...'
              )}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Storage Destination Boxes: Phone / Cloud / Both */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {pickLang(lang, 'مكان حفظ الذاكرة', 'Emplacement de stockage', 'Storage location')}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    key: 'phone',
                    icon: Smartphone,
                    ar: 'في الهاتف',
                    fr: 'Téléphone',
                    en: 'Phone',
                  },
                  {
                    key: 'cloud',
                    icon: Cloud,
                    ar: 'سحابية',
                    fr: 'Cloud',
                    en: 'Cloud',
                  },
                  {
                    key: 'both',
                    icon: Layers,
                    ar: 'الهاتف + السحابة',
                    fr: 'Les deux',
                    en: 'Both',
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
                    <span className="truncate">{pickLang(lang, opt.ar, opt.fr, opt.en)}</span>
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
                  {pickLang(
                    lang,
                    'فتح قائمة مشاركة الهاتف (Google Drive، البريد...) فور الحفظ',
                    'Ouvrir le menu de partage du téléphone (Drive, e-mail...) après l’enregistrement',
                    'Open device share menu (Drive, email...) right after saving'
                  )}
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
              {pickLang(lang, 'إلغاء', 'Annuler', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] flex-[2] rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
            >
              {saving
                ? pickLang(lang, 'جاري الحفظ...', 'Enregistrement...', 'Saving...')
                : storageLocation === 'both'
                  ? pickLang(lang, 'حفظ في الهاتف + السحابة', 'Enregistrer (Téléphone + Cloud)', 'Save (Phone + Cloud)')
                  : storageLocation === 'cloud'
                    ? pickLang(lang, 'حفظ وتجهيز للسحابة', 'Enregistrer & Cloud', 'Save & Cloud')
                    : pickLang(lang, 'حفظ في ذاكرة الهاتف', 'Enregistrer sur l’appareil', 'Save on device')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
