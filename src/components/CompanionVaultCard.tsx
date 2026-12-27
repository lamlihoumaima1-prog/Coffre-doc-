import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderCheck,
  FolderInput,
  FolderSync,
  HardDriveDownload,
  Link2Off,
  RefreshCw,
  Share2,
} from 'lucide-react';
import { VaultDocument, VaultFolder, VaultLanguage, VaultSettings } from '../types/vault';
import {
  getCompanionHandleStatus,
  isDirectoryPickerSupported,
  linkCompanionDirectory,
  restoreFromCompanionDirectory,
  restoreFromUploadedFolderFiles,
  saveCompanionPackageToFiles,
  syncAllToCompanion,
  unlinkCompanionDirectory,
} from '../lib/companionVault';
import { formatDateShort } from '../lib/formatters';
import { pickLang } from '../lib/i18n';

interface CompanionVaultCardProps {
  settings: VaultSettings;
  folders: VaultFolder[];
  documents: VaultDocument[];
  lang: VaultLanguage;
  compact?: boolean;
  onUpdateSettings: (next: VaultSettings) => Promise<void>;
  onRestoredData: () => Promise<void>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
  onOpenSettingsTab?: () => void;
}

export const CompanionVaultCard: React.FC<CompanionVaultCardProps> = ({
  settings,
  folders,
  documents,
  lang,
  compact = false,
  onUpdateSettings,
  onRestoredData,
  onNotify,
  onOpenSettingsTab,
}) => {
  const [supported] = useState(() => isDirectoryPickerSupported());
  const [linked, setLinked] = useState(false);
  const [folderName, setFolderName] = useState<string | null>(
    settings.companionFolderName ?? null
  );
  const [permission, setPermission] = useState<'granted' | 'prompt' | 'denied' | 'unsupported'>(
    'prompt'
  );
  const [busy, setBusy] = useState(false);
  const [iframeBlockedNote, setIframeBlockedNote] = useState(false);

  const folderInputRef = useRef<HTMLInputElement>(null);

  const refreshStatus = useCallback(async () => {
    const status = await getCompanionHandleStatus();
    setLinked(status.linked);
    setFolderName(status.folderName ?? settings.companionFolderName ?? null);
    setPermission(status.permission);
  }, [settings.companionFolderName]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, []);

  const handleLinkAndSync = async () => {
    setBusy(true);
    setIframeBlockedNote(false);
    try {
      const handle = await linkCompanionDirectory();
      const res = await syncAllToCompanion(folders, documents, handle);
      await onUpdateSettings({
        ...settings,
        companionFolderName: res.folderName,
        lastCompanionSyncAt: res.syncedAt,
      });
      await refreshStatus();
      onNotify(
        'ok',
        pickLang(
          lang,
          `تم ربط الخزنة بمجلد "${res.folderName}" ومزامنة ${res.syncedDocs} وثيقة في Mes Documents.`,
          `Dossier "${res.folderName}" lié et ${res.syncedDocs} documents synchronisés.`,
          `Folder "${res.folderName}" linked and ${res.syncedDocs} documents synced.`
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const name = err instanceof Error ? err.name : '';
      if (name === 'SecurityError' || /cross-origin|subframes/i.test(msg)) {
        setIframeBlockedNote(true);
        onNotify(
          'err',
          pickLang(
            lang,
            'افتح التطبيق خارج إطار المعاينة لربط مجلد Mes Documents مباشرة، أو استخدم زر "حفظ في الملفات" بالأسفل.',
            'Ouvrez l’app hors de l’aperçu pour lier le dossier, ou utilisez Enregistrer dans Fichiers.',
            'Open the app outside the preview frame to link your folder directly, or use Save to Files below.'
          )
        );
      } else if (name !== 'AbortError') {
        onNotify(
          'err',
          pickLang(lang, 'تعذر ربط المجلد. تأكد من منح الإذن.', 'Impossible de lier le dossier.', 'Unable to link folder. Please check permissions.')
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    try {
      const res = await syncAllToCompanion(folders, documents);
      await onUpdateSettings({
        ...settings,
        companionFolderName: res.folderName,
        lastCompanionSyncAt: res.syncedAt,
      });
      await refreshStatus();
      onNotify(
        'ok',
        pickLang(
          lang,
          `تمت مزامنة ${res.syncedDocs} وثيقة داخل مجلد "${res.folderName}".`,
          `${res.syncedDocs} documents synchronisés dans "${res.folderName}".`,
          `${res.syncedDocs} documents synced inside "${res.folderName}".`
        )
      );
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'AbortError') {
        onNotify(
          'err',
          pickLang(
            lang,
            'يرجى تأكيد إذن الكتابة على مجلد Mes Documents.',
            'Autorisation d’écriture requise pour le dossier.',
            'Write permission is required for the Documents folder.'
          )
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFromDir = async (pickNew: boolean) => {
    setBusy(true);
    try {
      const res = await restoreFromCompanionDirectory(pickNew);
      await onUpdateSettings({
        ...settings,
        companionFolderName: res.folderName,
        lastCompanionSyncAt: Date.now(),
      });
      await onRestoredData();
      await refreshStatus();
      onNotify(
        'ok',
        pickLang(
          lang,
          `تمت استعادة ${res.foldersCount} ملف و ${res.documentsCount} وثيقة من مجلد "${res.folderName}".`,
          `${res.foldersCount} dossiers et ${res.documentsCount} documents restaurés depuis "${res.folderName}".`,
          `Restored ${res.foldersCount} folders and ${res.documentsCount} documents from "${res.folderName}".`
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const name = err instanceof Error ? err.name : '';
      if (name === 'SecurityError' || /cross-origin|subframes/i.test(msg)) {
        setIframeBlockedNote(true);
        folderInputRef.current?.click();
      } else if (name !== 'AbortError') {
        onNotify(
          'err',
          pickLang(lang, 'تعذر قراءة المجلد المحدد.', 'Impossible de lire ce dossier.', 'Unable to read the selected folder.')
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFolderInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const res = await restoreFromUploadedFolderFiles(files);
      await onRestoredData();
      onNotify(
        'ok',
        pickLang(
          lang,
          `تمت استعادة ${res.foldersCount} ملف و ${res.documentsCount} وثيقة من المجلد المختار.`,
          `${res.foldersCount} dossiers et ${res.documentsCount} documents importés.`,
          `Imported ${res.foldersCount} folders and ${res.documentsCount} documents.`
        )
      );
    } catch {
      onNotify(
        'err',
        pickLang(lang, 'فشلت استعادة الملفات من المجلد.', 'Échec de l’import du dossier.', 'Folder import failed.')
      );
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleUnlink = async () => {
    await unlinkCompanionDirectory();
    await onUpdateSettings({
      ...settings,
      companionFolderName: null,
      lastCompanionSyncAt: null,
    });
    await refreshStatus();
    onNotify(
      'ok',
      pickLang(
        lang,
        'تم فك ربط المجلد المرافق (بقيت ملفاتك في Mes Documents محفوظة).',
        'Dossier délié (vos fichiers restent conservés).',
        'Folder unlinked (your existing files remain preserved).'
      )
    );
  };

  const handleSaveToFilesFallback = async () => {
    setBusy(true);
    try {
      const mode = await saveCompanionPackageToFiles(undefined, settings.deviceKeyFingerprint);
      await onUpdateSettings({
        ...settings,
        lastCompanionSyncAt: Date.now(),
      });
      onNotify(
        'ok',
        mode === 'shared'
          ? pickLang(
              lang,
              'اختر "حفظ في الملفات / Mes Documents" لحفظ نسخة دائمة.',
              'Choisissez « Enregistrer dans Fichiers / Documents ».',
              'Choose "Save to Files / Documents" to keep a permanent copy.'
            )
          : pickLang(
              lang,
              'تم تنزيل الحزمة — انقلها إلى مجلد Mes Documents لتبقى دائمة حتى لو حُذف التطبيق.',
              'Archive téléchargée — placez-la dans Mes Documents.',
              'Archive downloaded — move it to your Documents folder to keep it permanently.'
            )
      );
    } catch {
      onNotify('err', pickLang(lang, 'فشل حفظ الحزمة', 'Échec de sauvegarde', 'Backup save failed'));
    } finally {
      setBusy(false);
    }
  };

  if (compact) {
    return (
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-teal-200/80 bg-teal-50/70 p-4 sm:flex-row sm:items-center dark:border-teal-900/70 dark:bg-teal-950/30">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white">
            <FolderSync className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {linked && folderName
                ? pickLang(
                    lang,
                    `خزنة مرافقة مثبتة في: ${folderName}`,
                    `Coffre compagnon lié : ${folderName}`,
                    `Companion vault linked: ${folderName}`
                  )
                : pickLang(
                    lang,
                    'خزنة مرافقة دائمة في Mes Documents',
                    'Coffre compagnon permanent (Mes Documents)',
                    'Permanent companion vault (Documents)'
                  )}
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              {linked
                ? permission === 'granted'
                  ? pickLang(
                      lang,
                      'كل وثيقة تحفظها تُنسخ تلقائياً داخل جهازك حتى لو حُذف التطبيق.',
                      'Synchronisation automatique active vers votre dossier Mes Documents.',
                      'Auto-sync active to your Documents folder on this device.'
                    )
                  : pickLang(
                      lang,
                      'اضغط "تنشيط المزامنة" لإكمال النسخ التلقائي إلى مجلدك.',
                      'Cliquez sur Réactiver pour reprendre la synchronisation.',
                      'Tap Re-activate to resume syncing to your folder.'
                    )
                : pickLang(
                    lang,
                    'اربط مجلداً في Mes Documents لتبقى وثائقك على الجهاز ولا تضيع أبداً عند حذف التطبيق.',
                    'Liez un dossier Mes Documents pour ne jamais perdre vos fichiers.',
                    'Link a Documents folder so your files stay safe on your device even if the app is removed.'
                  )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!linked ? (
            <button
              type="button"
              disabled={busy}
              onClick={supported ? handleLinkAndSync : handleSaveToFilesFallback}
              className="min-h-[40px] whitespace-nowrap rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {supported
                ? pickLang(lang, 'ربط في Mes Documents', 'Lier Mes Documents', 'Link Documents')
                : pickLang(lang, 'حفظ في الملفات', 'Sauver dans Fichiers', 'Save to Files')}
            </button>
          ) : permission !== 'granted' ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleSyncNow}
              className="min-h-[40px] whitespace-nowrap rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {pickLang(lang, 'تنشيط المزامنة الآن', 'Réactiver la synchro', 'Re-activate sync')}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleSyncNow}
              className="min-h-[40px] whitespace-nowrap rounded-xl border border-teal-300 bg-white px-3.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300"
            >
              {pickLang(lang, 'مزامنة الآن', 'Synchroniser', 'Sync now')}
            </button>
          )}
          {onOpenSettingsTab && (
            <button
              type="button"
              onClick={onOpenSettingsTab}
              className="min-h-[40px] whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {pickLang(lang, 'إدارة', 'Gérer', 'Manage')}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="rounded-2xl border border-teal-200/80 bg-white p-5 dark:border-teal-900/60 dark:bg-slate-900">
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFolderInputChange}
      />

      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
          {linked ? <FolderCheck className="h-5 w-5" /> : <FolderSync className="h-5 w-5" />}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {pickLang(
                lang,
                'الخزنة المرافقة في Mes Documents (دائمة حتى لو حُذف التطبيق)',
                'Coffre compagnon dans Mes Documents (Permanent)',
                'Companion Vault in Documents (Permanent)'
              )}
            </h2>
            {linked && folderName && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {folderName}
              </span>
            )}
          </div>

          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {pickLang(
              lang,
              'اربط مجلداً حقيقياً داخل Mes Documents (المستندات) في هاتفك أو حاسوبك. سيتم نسخ كل ملفاتك (البارتيكلي والبروفيسيونال) مرتبة داخله تلقائياً؛ حتى لو حُذف التطبيق بالكامل يمكنك استعادتها بضغطة زر.',
              'Liez un vrai dossier dans Mes Documents. Vos dossiers Particulier et Pro y sont copiés automatiquement et restent intacts même si vous supprimez l’application.',
              'Link a real folder inside Documents on your device. Personal & Business folders sync automatically and remain intact even if the app is deleted.'
            )}
          </p>

          {settings.lastCompanionSyncAt && (
            <p className="font-mono-nums mt-2 text-xs text-slate-500 dark:text-slate-400">
              {pickLang(
                lang,
                `آخر مزامنة مع الجهاز: ${formatDateShort(settings.lastCompanionSyncAt, lang)}`,
                `Dernière synchronisation : ${formatDateShort(settings.lastCompanionSyncAt, lang)}`,
                `Last device sync: ${formatDateShort(settings.lastCompanionSyncAt, lang)}`
              )}
            </p>
          )}

          {iframeBlockedNote && (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {pickLang(
                lang,
                'المتصفح داخل إطار المعاينة يقيد الوصول المباشر للمجلد؛ افتح رابط التطبيق في تبويب مستقل لربط Mes Documents مباشرة، أو استخدم "حفظ في الملفات / استيراد مجلد" أدناه.',
                'L’aperçu intégré restreint l’accès direct aux dossiers ; ouvrez l’app dans un onglet dédié ou utilisez les boutons ci-dessous.',
                'Embedded preview restricts direct folder access; open the app in a separate tab or use Save to Files / Import Folder below.'
              )}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {supported && (
              <>
                {!linked ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleLinkAndSync}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    <FolderSync className="h-4 w-4" />
                    <span>
                      {busy
                        ? pickLang(lang, 'جاري الربط والمزامنة...', 'Liaison...', 'Linking...')
                        : pickLang(lang, 'ربط مجلد في Mes Documents الآن', 'Lier un dossier dans Mes Documents', 'Link a Documents folder now')}
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSyncNow}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                    >
                      <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
                      <span>
                        {permission === 'granted'
                          ? pickLang(lang, 'مزامنة الكل مع Mes Documents', 'Synchroniser tout maintenant', 'Sync all now')
                          : pickLang(lang, 'تنشيط الإذن والمزامنة الآن', 'Réautoriser & Synchroniser', 'Re-authorize & Sync')}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRestoreFromDir(false)}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <FolderInput className="h-4 w-4" />
                      <span>
                        {pickLang(lang, 'استعادة من المجلد المربوط', 'Restaurer depuis le dossier', 'Restore from linked folder')}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleUnlink}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-200 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                    >
                      <Link2Off className="h-3.5 w-3.5" />
                      <span>{pickLang(lang, 'فك الربط', 'Délier', 'Unlink')}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRestoreFromDir(true)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <HardDriveDownload className="h-4 w-4" />
                  <span>
                    {pickLang(lang, 'فتح واستعادة مجلد من Mes Documents', 'Importer un dossier Mes Documents', 'Import a Documents folder')}
                  </span>
                </button>
              </>
            )}

            {/* Universal Mobile / Safari / Cross-browser companion save & folder restore */}
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveToFilesFallback}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Share2 className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>
                {pickLang(lang, 'حفظ نسخة في الملفات (Files / Mes Documents)', 'Enregistrer dans Fichiers / Documents', 'Save copy to Files / Documents')}
              </span>
            </button>

            {!supported && (
              <button
                type="button"
                disabled={busy}
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <FolderInput className="h-4 w-4" />
                <span>
                  {pickLang(lang, 'استعادة من مجلد Mes Documents', 'Restaurer un dossier', 'Restore a folder')}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
