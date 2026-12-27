import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Lock,
  LogOut,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  AccountProfile,
  StorageLocationMode,
  VaultLanguage,
  VaultSettings,
} from '../types/vault';
import { pickLang } from '../lib/i18n';
import { AccountProfileForm } from './AccountProfileCard';

interface AccountOnboardingGateProps {
  firebaseUser: FirebaseUser | null;
  settings: VaultSettings;
  lang: VaultLanguage;
  onSelectLanguage: (nextLang: VaultLanguage) => void;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveProfile: (nextProfile: AccountProfile) => Promise<void>;
  onUpdateSettings: (next: VaultSettings) => Promise<void>;
  onChangeStorageMode?: (mode: StorageLocationMode) => Promise<void> | void;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
}

const SHORT_LANG_CODE: Record<VaultLanguage, string> = {
  ar: 'AR',
  fr: 'FR',
  en: 'EN',
  es: 'ES',
  de: 'DE',
  it: 'IT',
  pt: 'PT',
  nl: 'NL',
  tr: 'TR',
};

const GoogleLogoIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

const TopBrandBar: React.FC<{
  lang: VaultLanguage;
  onSelectLanguage: (nextLang: VaultLanguage) => void;
}> = ({ lang, onSelectLanguage }) => (
  <header dir="ltr" className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 pt-5 pb-3 sm:px-6">
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-sky-400 backdrop-blur-sm">
        <ShieldCheck className="h-5 w-5" />
      </div>
      <span className="whitespace-nowrap text-base font-extrabold tracking-tight text-white">
        MyDoc Vault
      </span>
    </div>

    <div className="relative flex shrink-0 items-center">
      <select
        aria-label={pickLang(lang, 'اختيار اللغة', 'Choisir la langue', 'Select language')}
        value={lang}
        onChange={(e) => onSelectLanguage(e.target.value as VaultLanguage)}
        className="min-h-[38px] appearance-none rounded-xl border border-white/15 bg-white/10 pl-3.5 pr-8 text-xs font-bold tracking-wide text-white outline-none transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-sky-400"
      >
        <option value="ar" className="bg-slate-900 text-white">
          AR · العربية
        </option>
        <option value="fr" className="bg-slate-900 text-white">
          FR · Français
        </option>
        <option value="en" className="bg-slate-900 text-white">
          EN · English
        </option>
      </select>
      <span className="pointer-events-none absolute right-2.5 flex items-center text-white/80">
        <ChevronDown className="h-3.5 w-3.5" />
      </span>
      <span className="sr-only">{SHORT_LANG_CODE[lang]}</span>
    </div>
  </header>
);

export const AccountOnboardingGate: React.FC<AccountOnboardingGateProps> = ({
  firebaseUser,
  settings,
  lang,
  onSelectLanguage,
  onGoogleSignIn,
  onSignOut,
  onSaveProfile,
  onUpdateSettings,
  onChangeStorageMode,
  onNotify,
}) => {
  const [busyGoogle, setBusyGoogle] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const handleGoogleClick = async () => {
    if (busyGoogle) return;
    setBusyGoogle(true);
    setErrMsg('');
    try {
      await onGoogleSignIn();
    } catch {
      setErrMsg(
        pickLang(
          lang,
          'تعذر إتمام تسجيل الدخول بحساب Google. تأكد من السماح بالنوافذ المنبثقة وحاول مرة أخرى.',
          'Connexion Google non finalisée. Autorisez la fenêtre pop-up et réessayez.',
          'Google sign-in could not be completed. Allow the pop-up and try again.'
        )
      );
    } finally {
      setBusyGoogle(false);
    }
  };

  // Step 1: Mandatory Google Sign-In
  if (!firebaseUser) {
    return (
      <div
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_top,#1f1d45_0%,#11182c_52%,#0d1324_100%)] text-white"
      >
        <TopBrandBar lang={lang} onSelectLanguage={onSelectLanguage} />

        <main className="flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
          <div className="w-full max-w-[400px] rounded-[28px] bg-white px-7 py-9 text-center shadow-[0_28px_70px_rgba(0,0,0,0.48)] sm:px-8 sm:py-10">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 via-indigo-500 to-indigo-600 text-white shadow-[0_12px_28px_rgba(79,70,229,0.35)]">
              <ShieldCheck className="h-8 w-8 stroke-[2.2]" />
            </div>

            <h1 className="mt-6 text-balance text-[22px] font-extrabold leading-snug tracking-tight text-slate-950 sm:text-2xl">
              {pickLang(
                lang,
                'تسجيل الدخول إجباري للوصول إلى التطبيق',
                'Connexion obligatoire pour accéder à l’application',
                'Sign-in required to access the app'
              )}
            </h1>

            <p className="mt-3 text-sm leading-relaxed text-slate-500">
              {pickLang(
                lang,
                'لحماية مستنداتك الشخصية وضمان أمان خزنتك، يرجى تسجيل الدخول بحساب Google ثم إكمال حسابك الشخصي.',
                'Pour protéger vos documents et sécuriser vos données, veuillez vous connecter avant d’ouvrir votre coffre personnel.',
                'To protect your personal documents and secure your vault, please sign in with Google and complete your profile.'
              )}
            </p>

            <div className="mt-6 flex justify-center">
              <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/80 px-4 py-2 text-xs font-semibold text-slate-700">
                <Lock className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                <span>
                  {pickLang(lang, 'فضاء آمن ومحمي', 'Espace sécurisé', 'Secure space')}
                </span>
              </div>
            </div>

            {errMsg && (
              <p className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                {errMsg}
              </p>
            )}

            <button
              type="button"
              disabled={busyGoogle}
              onClick={() => void handleGoogleClick()}
              className="mt-6 flex min-h-[54px] w-full items-center justify-center gap-3 rounded-2xl bg-[#0B0F19] px-5 text-sm font-bold text-white shadow-md transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:opacity-60 sm:text-[15px]"
            >
              <GoogleLogoIcon className="h-5 w-5 shrink-0" />
              <span className="whitespace-nowrap">
                {busyGoogle
                  ? pickLang(lang, 'جاري التحقق...', 'Connexion...', 'Signing in...')
                  : pickLang(
                      lang,
                      'المتابعة باستخدام Google',
                      'Continuer avec Google',
                      'Continue with Google'
                    )}
              </span>
            </button>

            <p className="mt-6 text-[11px] leading-relaxed text-slate-400">
              {pickLang(
                lang,
                'بتسجيل الدخول، فإنك توافق على ميثاق الخصوصية وحماية البيانات الشخصية.',
                'En vous connectant, vous acceptez la charte de confidentialité et de protection des données.',
                'By signing in, you agree to the privacy and personal data protection policy.'
              )}
            </p>
          </div>
        </main>

        <footer className="pb-6 pt-2 text-center text-xs tracking-wide text-slate-400/70">
          {pickLang(lang, 'خزنة وثائقي · MyDoc Vault', 'MyDoc Vault · Coffre sécurisé', 'MyDoc Vault · Secure Vault')}
        </footer>
      </div>
    );
  }

  // Step 2: Mandatory Personal Account Form (pre-filled with verified Google details)
  const initialProfile: AccountProfile = {
    fullName: settings.accountProfile?.fullName?.trim() || firebaseUser.displayName || '',
    avatarDataUrl: settings.accountProfile?.avatarDataUrl || '',
    phone: settings.accountProfile?.phone || '',
    email: settings.accountProfile?.email?.trim() || firebaseUser.email || '',
    country: settings.accountProfile?.country || '',
    address: settings.accountProfile?.address || '',
  };

  const handleValidatedSave = async (nextProfile: AccountProfile) => {
    const cleanName = (nextProfile.fullName || '').trim();
    const cleanPhone = (nextProfile.phone || '').trim();
    const cleanEmail = (nextProfile.email || firebaseUser.email || '').trim();

    if (!cleanName) {
      setErrMsg(
        pickLang(
          lang,
          'يرجى إدخال الاسم الكامل لإكمال فتح حسابك الشخصي.',
          'Veuillez saisir votre nom complet pour continuer.',
          'Please enter your full name to complete your personal account.'
        )
      );
      return;
    }

    if (cleanPhone.replace(/\D/g, '').length < 4) {
      setErrMsg(
        pickLang(
          lang,
          'يرجى إدخال رقم هاتف صحيح لإكمال فتح حسابك الشخصي.',
          'Veuillez saisir un numéro de téléphone valide.',
          'Please enter a valid phone number to continue.'
        )
      );
      return;
    }

    setErrMsg('');
    await onSaveProfile({
      ...nextProfile,
      fullName: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      updatedAt: Date.now(),
    });
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="flex min-h-dvh flex-col bg-[radial-gradient(ellipse_at_top,#1f1d45_0%,#11182c_52%,#0d1324_100%)]"
    >
      <TopBrandBar lang={lang} onSelectLanguage={onSelectLanguage} />

      <main className="flex-1 px-3 py-5 sm:px-6 sm:py-8">
        <div className="mx-auto w-full max-w-2xl rounded-[28px] bg-white p-5 shadow-[0_28px_70px_rgba(0,0,0,0.48)] sm:p-7 dark:border dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 via-indigo-500 to-indigo-600 text-white shadow-md">
                <UserCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-extrabold text-slate-950 sm:text-lg dark:text-white">
                  {pickLang(
                    lang,
                    'الخطوة 2: فتح حسابك الشخصي',
                    'Étape 2 : Ouvrir votre compte personnel',
                    'Step 2: Complete your personal account'
                  )}
                </h1>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate" dir="ltr">
                    {firebaseUser.email || firebaseUser.displayName}
                  </span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">
                {pickLang(lang, 'تبديل الحساب', 'Changer de compte', 'Switch account')}
              </span>
            </button>
          </div>

          <p className="mb-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {pickLang(
              lang,
              'أدخل الاسم الكامل ورقم الهاتف (ويمكنك ضبط رمزك الشخصي ونظام الحماية) ثم اضغط «حفظ بيانات الحساب» لفتح الخزنة.',
              'Renseignez votre nom complet et votre téléphone puis enregistrez pour ouvrir le coffre.',
              'Enter your full name and phone number, then save to open your vault.'
            )}
          </p>

          {errMsg && (
            <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
              {errMsg}
            </p>
          )}

          <AccountProfileForm
            profile={initialProfile}
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            storageMode={settings.storageMode ?? 'phone'}
            onChangeStorageMode={onChangeStorageMode}
            lang={lang}
            onSave={handleValidatedSave}
            onNotify={onNotify}
          />
        </div>
      </main>

      <footer className="pb-6 pt-2 text-center text-xs tracking-wide text-slate-400/70">
        {pickLang(lang, 'خزنة وثائقي · MyDoc Vault', 'MyDoc Vault · Coffre sécurisé', 'MyDoc Vault · Secure Vault')}
      </footer>
    </div>
  );
};
