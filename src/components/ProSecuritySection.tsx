import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Fingerprint,
  Info,
  KeyRound,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Upload,
} from 'lucide-react';
import { VaultSettings } from '../types/vault';
import {
  decryptEncryptedArchive,
  exportEncryptedArchive,
  getCurrentCoordinates,
  getOrCreateDeviceFingerprint,
  isBiometricAvailable,
  registerBiometricPasskey,
} from '../lib/proSecurity';
import { restoreVaultData } from '../lib/vaultDb';
import { BarcodePassCard } from './BarcodePassCard';

interface ProSecuritySectionProps {
  settings: VaultSettings;
  lang: 'ar' | 'fr';
  onUpdateSettings: (next: VaultSettings) => Promise<void>;
  onRestoredData: () => Promise<void>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

export const ProSecuritySection: React.FC<ProSecuritySectionProps> = ({
  settings,
  lang,
  onUpdateSettings,
  onRestoredData,
  onNotify,
}) => {
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [busyBiometric, setBusyBiometric] = useState(false);
  const [busyLocation, setBusyLocation] = useState(false);
  const [radiusKm, setRadiusKm] = useState(settings.trustedLocation?.radiusKm ?? 5);

  const [cloudPassphrase, setCloudPassphrase] = useState('');
  const [exportScope, setExportScope] = useState<'all' | 'pro' | 'personal'>('all');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [pendingEncFile, setPendingEncFile] = useState<File | null>(null);
  const [busyCrypto, setBusyCrypto] = useState(false);

  const encRestoreInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const [bioOk, fp] = await Promise.all([
        isBiometricAvailable(),
        getOrCreateDeviceFingerprint(),
      ]);
      if (!active) return;
      setBiometricSupported(bioOk);
      if (fp && settings.deviceKeyFingerprint !== fp) {
        await onUpdateSettings({ ...settings, deviceKeyFingerprint: fp });
      }
    })();
    return () => {
      active = false;
    };
  }, [settings, onUpdateSettings]);

  const handleEnableBiometric = async () => {
    setBusyBiometric(true);
    try {
      const credId = await registerBiometricPasskey(
        lang === 'ar' ? 'مالك خزنة الوثائق' : 'Propriétaire MyDoc Vault'
      );
      await onUpdateSettings({ ...settings, biometricCredentialId: credId });
      onNotify(
        'ok',
        lang === 'ar' ? 'تم ربط بصمة الهاتف بالخزنة بنجاح' : 'Biométrie associée avec succès'
      );
    } catch {
      onNotify(
        'err',
        lang === 'ar'
          ? 'تعذر تفعيل البصمة أو تم إلغاء الطلب.'
          : 'Impossible d’activer la biométrie.'
      );
    } finally {
      setBusyBiometric(false);
    }
  };

  const handleDisableBiometric = async () => {
    await onUpdateSettings({ ...settings, biometricCredentialId: null });
    onNotify('ok', lang === 'ar' ? 'تم إلغاء ربط البصمة' : 'Biométrie désactivée');
  };

  const handleSaveTrustedLocation = async () => {
    setBusyLocation(true);
    try {
      const coords = await getCurrentCoordinates();
      await onUpdateSettings({
        ...settings,
        trustedLocation: {
          lat: coords.lat,
          lng: coords.lng,
          radiusKm,
          savedAt: Date.now(),
        },
        requireLocationToUnlock: true,
      });
      onNotify(
        'ok',
        lang === 'ar'
          ? `تم تثبيت الموقع الموثوق بنطاق ${radiusKm} كم`
          : `Zone de confiance enregistrée (${radiusKm} km)`
      );
    } catch {
      onNotify(
        'err',
        lang === 'ar'
          ? 'يرجى السماح بالوصول للموقع (GPS) لتثبيت النطاق الآمن.'
          : 'Autorisez le GPS pour définir la zone de confiance.'
      );
    } finally {
      setBusyLocation(false);
    }
  };

  const handleToggleLocationFence = async () => {
    await onUpdateSettings({
      ...settings,
      requireLocationToUnlock: !settings.requireLocationToUnlock,
    });
  };

  const handleExportEncrypted = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cloudPassphrase.length < 6) {
      onNotify(
        'err',
        lang === 'ar'
          ? 'أدخل كلمة سر قوية من 6 أحرف على الأقل للتشفير السحابي.'
          : 'Saisissez un mot de passe d’au moins 6 caractères.'
      );
      return;
    }
    setBusyCrypto(true);
    try {
      const blob = await exportEncryptedArchive(
        cloudPassphrase,
        settings.deviceKeyFingerprint,
        exportScope
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      const scopeTag = exportScope === 'all' ? 'vault' : exportScope;
      a.href = url;
      a.download = `mydoc-${scopeTag}-${dateStr}.mydocenc`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setCloudPassphrase('');
      onNotify(
        'ok',
        lang === 'ar'
          ? 'تم إنشاء النسخة السحابية المشفرة (.mydocenc) بتشفير AES-256-GCM.'
          : 'Archive chiffrée AES-256-GCM téléchargée.'
      );
    } catch {
      onNotify('err', lang === 'ar' ? 'فشل تشفير النسخة' : 'Échec du chiffrement');
    } finally {
      setBusyCrypto(false);
    }
  };

  const handleDecryptAndRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEncFile || !restorePassphrase) return;
    setBusyCrypto(true);
    try {
      const { folders, documents } = await decryptEncryptedArchive(
        pendingEncFile,
        restorePassphrase
      );
      const res = await restoreVaultData(folders, documents);
      await onRestoredData();
      setPendingEncFile(null);
      setRestorePassphrase('');
      onNotify(
        'ok',
        lang === 'ar'
          ? `تم فك التشفير واستعادة ${res.foldersCount} ملف و ${res.documentsCount} وثيقة`
          : `${res.foldersCount} dossiers et ${res.documentsCount} documents déchiffrés`
      );
    } catch {
      onNotify(
        'err',
        lang === 'ar'
          ? 'كلمة سر فك التشفير غير صحيحة أو الملف تالف.'
          : 'Mot de passe incorrect ou archive corrompue.'
      );
    } finally {
      setBusyCrypto(false);
    }
  };

  const defenseLayers = [
    {
      key: 'pin',
      active: Boolean(settings.pinHash),
      labelAr: 'رمز PIN السري',
      labelFr: 'Code PIN',
    },
    {
      key: 'barcode',
      active: Boolean(settings.requireBarcodeToUnlock && settings.barcodePassHash),
      labelAr: 'كود بار المستخدم (QR)',
      labelFr: 'Code-barres QR',
    },
    {
      key: 'bio',
      active: Boolean(settings.biometricCredentialId),
      labelAr: 'البصمة / Face ID',
      labelFr: 'Biométrie WebAuthn',
    },
    {
      key: 'gps',
      active: Boolean(settings.requireLocationToUnlock && settings.trustedLocation),
      labelAr: 'قفل الموقع (GPS)',
      labelFr: 'Périmètre GPS',
    },
  ];
  const activeDefensesCount = defenseLayers.filter((d) => d.active).length;

  return (
    <div className="space-y-4">
      {/* Protection System Overview */}
      <div className="pt-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'ar'
              ? 'نظام الحماية والتخزين السحابي المشفّر'
              : 'Système de protection & Archive chiffrée'}
          </h2>
          <span className="font-mono-nums text-xs font-semibold text-teal-700 dark:text-teal-400">
            {lang === 'ar'
              ? `${activeDefensesCount} من 5 طبقات حماية مفعّلة`
              : `${activeDefensesCount} / 5 protections actives`}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {lang === 'ar'
            ? 'حماية ضد السرقة والقرصنة: كود بار شخصي، بصمة الجهاز، مفتاح عتادي، قفل تلقائي، وتشفير AES-256-GCM قبل الرفع للسحابة.'
            : 'Protection anti-vol et anti-piratage : code-barres personnel, biométrie, clé matérielle, verrouillage auto et chiffrement AES-256-GCM.'}
        </p>

        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {defenseLayers.map((layer) => (
            <div
              key={layer.key}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {lang === 'ar' ? layer.labelAr : layer.labelFr}
              </span>
              <span
                className={`font-semibold ${
                  layer.active
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {layer.active
                  ? lang === 'ar'
                    ? 'مفعّل'
                    : 'Actif'
                  : lang === 'ar'
                    ? 'غير مفعّل'
                    : 'Inactif'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 0. Unique User Barcode Access Card */}
      <BarcodePassCard
        settings={settings}
        lang={lang}
        onUpdateSettings={onUpdateSettings}
        onNotify={onNotify}
      />

      {/* 0B. Auto-Lock Inactivity Timer */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              <Timer className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? 'القفل التلقائي عند ترك الهاتف (ضد السرقة)'
                  : 'Verrouillage automatique anti-vol'}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'يقفل الخزنة تلقائياً بعد فترة عدم نشاط لحماية وثائق المخبزة والعمل.'
                  : 'Verrouille automatiquement le coffre après une période d’inactivité.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { mins: 0, ar: 'إيقاف', fr: 'Désactivé' },
              { mins: 1, ar: '1 دقيقة', fr: '1 min' },
              { mins: 3, ar: '3 دقائق', fr: '3 min' },
              { mins: 5, ar: '5 دقائق', fr: '5 min' },
            ].map((opt) => {
              const selected = (settings.autoLockMinutes ?? 3) === opt.mins;
              return (
                <button
                  key={opt.mins}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ ...settings, autoLockMinutes: opt.mins })
                  }
                  className={`min-h-[40px] whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    selected
                      ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {lang === 'ar' ? opt.ar : opt.fr}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 1. Cryptographic Device Fingerprint */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Cpu className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'بصمة معرّف الجهاز المشفّر' : 'Identifiant cryptographique de l’appareil'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'مفتاح ECDSA P-256 مخزّن داخل شريحة المتصفح ولا يمكن نسخه لجهاز آخر.'
                : 'Clé ECDSA P-256 non exportable liée à cet appareil.'}
            </p>
            <p
              dir="ltr"
              className="font-mono-nums mt-2 inline-block rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200"
            >
              {settings.deviceKeyFingerprint || '...'}
            </p>
          </div>
        </div>
      </section>

      {/* 2. WebAuthn Biometrics */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
              <Fingerprint className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'التحقق بالبصمة / Face ID (WebAuthn)' : 'Biométrie matérielle (WebAuthn)'}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {settings.biometricCredentialId
                  ? lang === 'ar'
                    ? 'البصمة مرتبطة وجاهزة لفتح الخزنة.'
                    : 'Biométrie activée pour le déverrouillage.'
                  : biometricSupported
                    ? lang === 'ar'
                      ? 'اربط بصمة إصبعك أو الوجه بحساب الخزنة.'
                      : 'Associez votre empreinte ou Face ID.'
                    : lang === 'ar'
                      ? 'المتصفح الحالي أو نافذة المعاينة لا تدعم WebAuthn المباشر؛ افتحه في متصفح الهاتف.'
                      : 'Non disponible dans ce contexte intégré.'}
              </p>
            </div>
          </div>

          {settings.biometricCredentialId ? (
            <button
              type="button"
              onClick={handleDisableBiometric}
              className="min-h-[42px] shrink-0 rounded-xl border border-rose-200 px-4 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
            >
              {lang === 'ar' ? 'إلغاء البصمة' : 'Désactiver'}
            </button>
          ) : (
            <button
              type="button"
              disabled={!biometricSupported || busyBiometric}
              onClick={handleEnableBiometric}
              className="min-h-[42px] shrink-0 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {busyBiometric
                ? lang === 'ar'
                  ? 'جاري الربط...'
                  : 'Association...'
                : lang === 'ar'
                  ? 'ربط البصمة الآن'
                  : 'Activer la biométrie'}
            </button>
          )}
        </div>
      </section>

      {/* 3. Trusted GPS Location Perimeter */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            <MapPin className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'قفل الموقع الجغرافي الموثوق (GPS)' : 'Périmètre géographique de confiance'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'منع فتح الخزنة عند وجود الجهاز خارج النطاق المحدد (مثلاً مكتب العمل أو المنزل).'
                : 'Bloque l’accès en dehors de votre zone définie.'}
            </p>

            {settings.trustedLocation && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                <span className="font-mono-nums">
                  {settings.trustedLocation.lat.toFixed(4)}, {settings.trustedLocation.lng.toFixed(4)}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {lang === 'ar'
                    ? `نطاق ${settings.trustedLocation.radiusKm} كم`
                    : `Rayon ${settings.trustedLocation.radiusKm} km`}
                </span>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <select
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value={1}>{lang === 'ar' ? 'نطاق 1 كم' : '1 km'}</option>
                <option value={5}>{lang === 'ar' ? 'نطاق 5 كم' : '5 km'}</option>
                <option value={20}>{lang === 'ar' ? 'نطاق 20 كم' : '20 km'}</option>
              </select>

              <button
                type="button"
                disabled={busyLocation}
                onClick={handleSaveTrustedLocation}
                className="min-h-[42px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-teal-700 dark:hover:bg-teal-600"
              >
                {busyLocation
                  ? lang === 'ar'
                    ? 'تحديد الموقع...'
                    : 'Localisation...'
                  : lang === 'ar'
                    ? 'تثبيت موقعي الحالي كموقع موثوق'
                    : 'Définir ma position actuelle'}
              </button>

              {settings.trustedLocation && (
                <button
                  type="button"
                  onClick={handleToggleLocationFence}
                  className={`min-h-[42px] rounded-xl border px-3.5 text-xs font-semibold ${
                    settings.requireLocationToUnlock
                      ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {settings.requireLocationToUnlock
                    ? lang === 'ar'
                      ? 'إلزام الموقع: مفعّل'
                      : 'GPS obligatoire : Actif'
                    : lang === 'ar'
                      ? 'إلزام الموقع: متوقف'
                      : 'GPS obligatoire : Inactif'}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Zero-Knowledge AES-256-GCM Encrypted Cloud Export */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <KeyRound className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar'
                ? 'تصدير سحابي مشفّر (AES-256-GCM Zero-Knowledge)'
                : 'Archive Cloud Chiffrée (AES-256-GCM)'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'لتخزين عشرات الجيجابايت بأمان في أي سحابة (Google Drive / OneDrive / S3)، يتم تشفير جميع وثائقك محلياً قبل الرفع بحيث لا يستطيع أحد فكها بدون كلمة السر.'
                : 'Chiffrez toute votre base avant de la téléverser sur votre cloud (Google Drive, S3...).'}
            </p>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {(
                [
                  { key: 'all', ar: 'الخزنة كاملة', fr: 'Tout le coffre' },
                  { key: 'pro', ar: 'البروفيسيونال فقط', fr: 'Professionnel uniquement' },
                  { key: 'personal', ar: 'البارتيكلي فقط', fr: 'Particulier uniquement' },
                ] as const
              ).map((scope) => (
                <button
                  key={scope.key}
                  type="button"
                  onClick={() => setExportScope(scope.key)}
                  className={`min-h-[38px] whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    exportScope === scope.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {lang === 'ar' ? scope.ar : scope.fr}
                </button>
              ))}
            </div>

            <form onSubmit={handleExportEncrypted} className="mt-3 flex flex-wrap gap-2">
              <input
                type="password"
                value={cloudPassphrase}
                onChange={(e) => setCloudPassphrase(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'كلمة سر التشفير السحابي (6+ أحرف)'
                    : 'Mot de passe de chiffrement (6+ car.)'
                }
                className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <button
                type="submit"
                disabled={busyCrypto}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                <span>
                  {lang === 'ar' ? 'تصدير ملف مشفّر (.mydocenc)' : 'Exporter (.mydocenc)'}
                </span>
              </button>
            </form>

            {/* Decrypt & Restore */}
            <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
              <input
                ref={encRestoreInputRef}
                type="file"
                accept=".mydocenc,application/octet-stream"
                className="hidden"
                onChange={(e) => setPendingEncFile(e.target.files?.[0] ?? null)}
              />

              {!pendingEncFile ? (
                <button
                  type="button"
                  onClick={() => encRestoreInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Upload className="h-4 w-4" />
                  <span>
                    {lang === 'ar'
                      ? 'فك تشفير واستعادة ملف سحابي (.mydocenc)'
                      : 'Déchiffrer une archive (.mydocenc)'}
                  </span>
                </button>
              ) : (
                <form onSubmit={handleDecryptAndRestore} className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {pendingEncFile.name}
                  </span>
                  <input
                    type="password"
                    required
                    value={restorePassphrase}
                    onChange={(e) => setRestorePassphrase(e.target.value)}
                    placeholder={lang === 'ar' ? 'أدخل كلمة سر فك التشفير' : 'Mot de passe'}
                    className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={busyCrypto}
                    className="min-h-[40px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-teal-700"
                  >
                    {lang === 'ar' ? 'فك التشفير والاستعادة' : 'Déchiffrer'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 5. Honest Browser vs Native Hardware Capability Notice */}
      <section className="rounded-2xl border border-slate-200 bg-slate-100/70 p-4 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            <p className="font-bold text-slate-900 dark:text-white">
              {lang === 'ar'
                ? 'ملاحظة أمنية حول رقم الشريحة (SIM) ومعرّف الهاتف (IMEI):'
                : 'Note technique sur SIM / IMEI / Hardware ID :'}
            </p>
            <p>
              {lang === 'ar'
                ? 'متصفحات الويب وتطبيقات PWA محظورة نظامياً من قراءة رقم شريحة الاتصال (SIM/ICCID) أو معرّف العتاد (IMEI) بواسطة أندرويد وiOS لحماية الخصوصية. للتحقق الصارم بالعتاد الصلب + الشريحة + الشبكة (IP) + السحابة المؤسساتية، يلزم تطبيق هاتف أصلي (Android/iOS Native) مع خادم تحقق (Play Integrity / App Attest).'
                : 'Les navigateurs Web interdisent l’accès direct au numéro SIM (ICCID) et à l’IMEI. Un contrôle matériel complet SIM/IMEI requiert une application mobile native avec attestation serveur (Play Integrity / App Attest).'}
            </p>
            <p className="flex items-center gap-1.5 text-teal-800 dark:text-teal-300">
              <Info className="h-3.5 w-3.5 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'هنا في تطبيق الويب تم تفعيل أعلى بديل متاح: البصمة البيومترية WebAuthn، مفتاح الجهاز المشفر، قفل GPS، كود PIN، وتشفير AES-256-GCM.'
                  : 'Ici, nous activons les protections web les plus strictes : WebAuthn, clé matérielle locale, GPS, PIN et AES-256-GCM.'}
              </span>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
