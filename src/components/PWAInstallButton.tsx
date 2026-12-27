import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { VaultLanguage } from '../types/vault';
import { pickLang } from '../lib/i18n';

interface PWAInstallButtonProps {
  lang: VaultLanguage;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ lang }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
      >
        <Download className="h-4 w-4" />
        <span>{pickLang(lang, 'تثبيت على الهاتف', 'Installer l’app', 'Install app')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Download className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <span>{pickLang(lang, 'إضافة للشاشة', 'Ajouter à l’écran', 'Add to Home')}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center">
            <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {pickLang(
                    lang,
                    'تثبيت الخزنة على آيفون وآيباد',
                    'Installer sur iPhone / iPad',
                    'Install on iPhone / iPad'
                  )}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-nums flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-xs font-bold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    1
                  </span>
                  <span>
                    {lang === 'ar' ? (
                      <>
                        اضغط على زر <strong>المشاركة</strong>{' '}
                        <Share className="inline h-4 w-4 align-text-bottom text-teal-700" /> في شريط Safari بالأسفل.
                      </>
                    ) : lang === 'en' ? (
                      <>
                        Tap the <strong>Share</strong>{' '}
                        <Share className="inline h-4 w-4 align-text-bottom text-teal-700" /> button in Safari.
                      </>
                    ) : (
                      <>
                        Touchez le bouton <strong>Partager</strong>{' '}
                        <Share className="inline h-4 w-4 align-text-bottom text-teal-700" /> dans Safari.
                      </>
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-nums flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-xs font-bold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    2
                  </span>
                  <span>
                    {pickLang(
                      lang,
                      'مرر للأسفل واختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).',
                      'Faites défiler et touchez "Sur l’écran d’accueil".',
                      'Scroll down and tap "Add to Home Screen".'
                    )}
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 min-h-[44px] w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-teal-700 dark:hover:bg-teal-600"
              >
                {pickLang(lang, 'فهمت', 'Compris', 'Got it')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
