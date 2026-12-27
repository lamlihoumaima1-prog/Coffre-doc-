import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Globe, Info, Smartphone, X } from 'lucide-react';
import { AppLink, LaunchPreference, VaultFolder, VaultLanguage } from '../types/vault';
import {
  detectMobilePlatform,
  getAppLaunchHref,
  getPlayStoreUrl,
  isInsideIframe,
} from '../lib/appLauncher';
import { getLocalizedFolderName, getLocalizedLinkLabel, pickLang } from '../lib/i18n';
import { FolderIconBadge } from './FolderIconBadge';

interface LaunchChoiceModalProps {
  isOpen: boolean;
  folder: VaultFolder | null;
  link: AppLink | null;
  lang: VaultLanguage;
  onClose: () => void;
  onChoose: (mode: 'app' | 'web', rememberPreference?: LaunchPreference, skipNavigate?: boolean) => void;
}

export const LaunchChoiceModal: React.FC<LaunchChoiceModalProps> = ({
  isOpen,
  folder,
  link,
  lang,
  onClose,
  onChoose,
}) => {
  const [remember, setRemember] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen || !folder || !link) return null;

  const platform = detectMobilePlatform();
  const inIframe = isInsideIframe();
  const appTarget = getAppLaunchHref(link);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="w-full rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:max-w-md sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden dark:bg-slate-700" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <FolderIconBadge icon={folder.icon} color={folder.color} size="md" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {getLocalizedLinkLabel(link, lang)}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  `اختر طريقة الفتح · الحفظ لاحقاً في ملف ${getLocalizedFolderName(folder, lang)}`,
                  `Choisir le mode d’ouverture · Dossier ${getLocalizedFolderName(folder, lang)}`,
                  `Choose open mode · Folder ${getLocalizedFolderName(folder, lang)}`
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label={pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-3">
          {/* Native App Anchor */}
          <a
            href={appTarget.href}
            target={appTarget.target}
            rel={appTarget.target === '_blank' ? 'noopener noreferrer' : undefined}
            onClick={() => onChoose('app', remember ? 'app' : undefined, true)}
            className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-2xl bg-teal-700 px-4 py-3 text-start text-white transition-colors hover:bg-teal-800"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold">
                  {pickLang(lang, 'فتح التطبيق على الهاتف', 'Ouvrir l’application mobile', 'Open mobile app')}
                </p>
                <p className="text-xs text-teal-100">
                  {platform === 'android' && !inIframe
                    ? pickLang(
                        lang,
                        'تشغيل التطبيق المثبت مباشرة (أو الموقع إذا لم يكن مثبتاً)',
                        'Lance l’app Android installée directement',
                        'Launches installed Android app directly'
                      )
                    : pickLang(
                        lang,
                        'يفتح عبر المتصفح أو التطبيق المرتبط بالرابط',
                        'Ouvre le portail ou l’application associée',
                        'Opens linked portal or app'
                      )}
                </p>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-teal-100" />
          </a>

          {/* Web Link Anchor (Native <a> prevents popup blocking!) */}
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onChoose('web', remember ? 'web' : undefined, true)}
            className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-start text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-700 shadow-2xs dark:bg-slate-900 dark:text-slate-200">
                <Globe className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold">
                  {pickLang(lang, 'فتح الرابط في المتصفح', 'Ouvrir le site web', 'Open website')}
                </p>
                <p className="font-mono-nums truncate text-xs text-slate-500 dark:text-slate-400">
                  {link.url.replace(/^https?:\/\//, '')}
                </p>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
          </a>

          {/* Copy Link Fallback */}
          <button
            type="button"
            onClick={handleCopyUrl}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-600" />
                <span className="text-emerald-700 dark:text-emerald-400">
                  {pickLang(lang, 'تم نسخ الرابط', 'Lien copié', 'Link copied')}
                </span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 text-slate-400" />
                <span>
                  {pickLang(lang, 'نسخ الرابط لفتحه يدوياً', 'Copier le lien', 'Copy link')}
                </span>
              </>
            )}
          </button>
        </div>

        {inIframe && (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {pickLang(
                lang,
                'أنت داخل نافذة المعاينة؛ قد تمنع السياسة الأمنية بعض الروابط أو تشغيل التطبيقات. لفتح التطبيقات بحرية ثبّت الخزنة أو افتحها مباشرة في متصفح الهاتف.',
                'Dans l’aperçu intégré, certains liens externes peuvent être restreints. Ouvrez ou installez l’app directement dans le navigateur du téléphone.',
                'In embedded preview, some external links may be restricted. Open or install the app directly in your phone browser.'
              )}
            </span>
          </div>
        )}

        <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 accent-teal-700"
          />
          <span>
            {pickLang(
              lang,
              'حفظ هذا الاختيار تلقائياً في المرات القادمة',
              'Mémoriser ce choix pour les prochaines fois',
              'Remember this choice next time'
            )}
          </span>
        </label>

        {link.androidPackage && platform !== 'ios' && (
          <div className="mt-4 border-t border-slate-100 pt-3 text-center dark:border-slate-800">
            <a
              href={getPlayStoreUrl(link.androidPackage)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              {pickLang(
                lang,
                'التطبيق غير مثبت؟ تحميل من متجر Google Play',
                'Application non installée ? Télécharger sur Google Play',
                'App not installed? Get it on Google Play'
              )}
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
