import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  Grid3x3,
  KeyRound,
  Layers,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Phone,
  QrCode,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { AccountProfile, StorageLocationMode, VaultLanguage, VaultSettings } from '../types/vault';
import { pickLang } from '../lib/i18n';
import { hashPin } from '../lib/vaultDb';
import {
  getCurrentCoordinates,
  isBiometricAvailable,
  registerBiometricPasskey,
} from '../lib/proSecurity';
import { BarcodePassCard } from './BarcodePassCard';
import { PatternLockPad } from './PatternLockPad';
import {
  GUARD_PIN_UPDATED_EVENT,
  GuardConfig,
  hasRegisteredPersonalPin,
  loadGuardConfig,
  loadSavedPattern,
  PinSymbolOrder,
  saveGuardConfig,
  savePersonalPinFromProfile,
  verifyGuardPattern,
  verifyPersonalPin,
  writeSessionUnlockProof,
} from '../utils/smartGuardPin';

type ProtectionChoice = 'guard_code' | 'guard_biometric' | 'app_code_only' | 'guard_manual';

function detectProtectionChoice(cfg: GuardConfig): ProtectionChoice | null {
  if (!cfg.enabled) return null;
  if (cfg.mode === 'seniors') return 'guard_biometric';
  if (!cfg.requirePersonalPin && !cfg.requirePostalCode && !cfg.requirePhoneLast3 && !cfg.requireInstantCode) {
    return 'guard_manual';
  }
  const onlyPin =
    cfg.requirePersonalPin !== false &&
    cfg.requirePostalCode === false &&
    cfg.requirePhoneLast3 === false &&
    cfg.requireInstantCode === false &&
    cfg.requireSlider === false;
  if (onlyPin) return 'app_code_only';
  return 'guard_code';
}

const COUNTRY_SUGGESTIONS_AR = [
  'فرنسا',
  'المغرب',
  'الجزائر',
  'تونس',
  'بلجيكا',
  'سويسرا',
  'إسبانيا',
  'ألمانيا',
  'إيطاليا',
  'كندا',
  'المملكة المتحدة',
  'هولندا',
  'مصر',
  'السعودية',
  'الإمارات',
];

const COUNTRY_SUGGESTIONS_FR = [
  'France',
  'Maroc',
  'Algérie',
  'Tunisie',
  'Belgique',
  'Suisse',
  'Espagne',
  'Allemagne',
  'Italie',
  'Canada',
  'Royaume-Uni',
  'Pays-Bas',
  'Égypte',
  'Arabie saoudite',
  'Émirats arabes unis',
];

const COUNTRY_SUGGESTIONS_EN = [
  'France',
  'Morocco',
  'Algeria',
  'Tunisia',
  'Belgium',
  'Switzerland',
  'Spain',
  'Germany',
  'Italy',
  'Canada',
  'United Kingdom',
  'Netherlands',
  'Egypt',
  'Saudi Arabia',
  'United Arab Emirates',
];

const EMPTY_PROFILE: AccountProfile = {
  fullName: '',
  avatarDataUrl: '',
  phone: '',
  email: '',
  country: '',
  address: '',
};

async function resizeAvatarImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(typeof reader.result === 'string' ? reader.result : '');
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.onerror = () => reject(new Error('Invalid image'));
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

interface AccountProfileFormProps {
  profile?: AccountProfile;
  settings?: VaultSettings;
  onUpdateSettings?: (next: VaultSettings) => Promise<void>;
  storageMode?: StorageLocationMode;
  onChangeStorageMode?: (mode: StorageLocationMode) => Promise<void> | void;
  lang: VaultLanguage;
  onSave: (nextProfile: AccountProfile) => Promise<void>;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
  onCancel?: () => void;
}

export const AccountProfileForm: React.FC<AccountProfileFormProps> = ({
  profile,
  settings,
  onUpdateSettings,
  storageMode = 'phone',
  onChangeStorageMode,
  lang,
  onSave,
  onNotify,
  onCancel,
}) => {
  const [form, setForm] = useState<AccountProfile>({
    ...EMPTY_PROFILE,
    ...(profile ?? {}),
  });
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pinDigits, setPinDigits] = useState('');
  const [pinOrder, setPinOrder] = useState<PinSymbolOrder>('at_hash');
  const [showPin, setShowPin] = useState(false);
  const [currentPinDigits, setCurrentPinDigits] = useState('');
  const [currentPinOrder, setCurrentPinOrder] = useState<PinSymbolOrder>('at_hash');
  const [showCurrentPin, setShowCurrentPin] = useState(false);
  const [updatingPinOnly, setUpdatingPinOnly] = useState(false);
  const [hasSavedPin, setHasSavedPin] = useState(() => hasRegisteredPersonalPin(loadGuardConfig()));
  const [protectionChoice, setProtectionChoice] = useState<ProtectionChoice | null>(() =>
    detectProtectionChoice(loadGuardConfig())
  );
  const [switchingProtection, setSwitchingProtection] = useState(false);
  const [pendingSwitchChoice, setPendingSwitchChoice] = useState<ProtectionChoice | null>(null);
  const [switchPinDigits, setSwitchPinDigits] = useState('');
  const [switchPinOrder, setSwitchPinOrder] = useState<PinSymbolOrder>('at_hash');
  const [showSwitchPin, setShowSwitchPin] = useState(false);
  const [switchVerifyError, setSwitchVerifyError] = useState('');
  const [extraSecurityOpen, setExtraSecurityOpen] = useState(false);
  const [vaultPinInput, setVaultPinInput] = useState('');
  const [busyVaultPin, setBusyVaultPin] = useState(false);
  const [busyVaultBio, setBusyVaultBio] = useState(false);
  const [busyVaultGps, setBusyVaultGps] = useState(false);
  const [vaultGpsRadiusKm, setVaultGpsRadiusKm] = useState(settings?.trustedLocation?.radiusKm ?? 5);

  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const datalistId = useId();

  useEffect(() => {
    setForm({
      ...EMPTY_PROFILE,
      ...(profile ?? {}),
    });
    const latest = loadGuardConfig();
    setHasSavedPin(hasRegisteredPersonalPin(latest));
    setProtectionChoice(detectProtectionChoice(latest));
  }, [profile]);

  const applyProtectionChoice = async (choice: ProtectionChoice) => {
    setSwitchingProtection(true);
    try {
      const current = loadGuardConfig();
      if (choice === 'app_code_only') {
        if (!hasRegisteredPersonalPin(current)) {
          onNotify?.(
            'err',
            pickLang(
              lang,
              'احفظ أولاً كود التطبيق الشخصي (4 أرقام) بالأعلى ثم اختر «فقط كود التطبيق».',
              'Enregistrez d’abord votre code personnel (4 chiffres) ci-dessus.',
              'Save your 4-digit personal app code above first.'
            )
          );
          return;
        }
        const next: GuardConfig = {
          ...current,
          enabled: true,
          mode: 'young',
          unlockPersistence: current.unlockPersistence || 'lock_2min',
          requirePersonalPin: true,
          requirePostalCode: false,
          requirePhoneLast3: false,
          requireInstantCode: false,
          requireSlider: false,
        };
        saveGuardConfig(next, 'MyDoc Vault');
        writeSessionUnlockProof(next);
        window.dispatchEvent(new CustomEvent(GUARD_PIN_UPDATED_EVENT));
        setProtectionChoice('app_code_only');
        onNotify?.(
          'ok',
          pickLang(
            lang,
            'تم ضبط الحماية على: فقط كود التطبيق',
            'Protection réglée sur : Code de l’application uniquement',
            'Protection set to: App code only'
          )
        );
        return;
      }

      if (choice === 'guard_biometric') {
        let credId = current.biometricCredId;
        if (!credId) {
          const supported = await isBiometricAvailable();
          if (supported) {
            try {
              credId = await registerBiometricPasskey('MyDoc Vault');
            } catch {
              // Optional fallback: still activate Pattern lock mode
            }
          }
        }
        const next: GuardConfig = {
          ...current,
          enabled: true,
          mode: 'seniors',
          unlockPersistence: 'keep_open',
          biometricCredId: credId,
          requirePersonalPin: false,
          requirePostalCode: false,
          requirePhoneLast3: false,
          requireInstantCode: false,
          requireSlider: true,
        };
        saveGuardConfig(next, 'MyDoc Vault');
        writeSessionUnlockProof(next);
        window.dispatchEvent(new CustomEvent(GUARD_PIN_UPDATED_EVENT));
        setProtectionChoice('guard_biometric');
        onNotify?.(
          'ok',
          pickLang(
            lang,
            'تم تفعيل نمط القفل (Schéma / Pattern)',
            'Schéma de verrouillage (Pattern) activé',
            'Lock Pattern mode activated'
          )
        );
        return;
      }

      if (choice === 'guard_manual') {
        const next: GuardConfig = {
          ...current,
          enabled: true,
          mode: 'young',
          unlockPersistence: 'keep_open',
          requirePersonalPin: false,
          requirePostalCode: false,
          requirePhoneLast3: false,
          requireInstantCode: false,
          requireSlider: true,
        };
        saveGuardConfig(next, 'MyDoc Vault');
        writeSessionUnlockProof(next);
        window.dispatchEvent(new CustomEvent(GUARD_PIN_UPDATED_EVENT));
        setProtectionChoice('guard_manual');
        onNotify?.(
          'ok',
          pickLang(
            lang,
            'تم تفعيل الفتح اليدوي (بدون كودات إجبارية)',
            'Ouverture manuelle activée',
            'Manual unlock mode active'
          )
        );
        return;
      }

      // choice === 'guard_code' (Mode Junior)
      const next: GuardConfig = {
        ...current,
        enabled: true,
        mode: 'young',
        unlockPersistence: 'lock_2min',
        requirePersonalPin: true,
        requirePostalCode: true,
        requirePhoneLast3: true,
        requireInstantCode: true,
        requireSlider: true,
      };
      saveGuardConfig(next, 'MyDoc Vault');
      writeSessionUnlockProof(next);
      window.dispatchEvent(new CustomEvent(GUARD_PIN_UPDATED_EVENT));
      setProtectionChoice('guard_code');
      onNotify?.(
        'ok',
        pickLang(
          lang,
          'تم تفعيل مود جينيور (الحارس بالكود + قفل كل 10 دقائق)',
          'Mode Junior activé (garde par codes + verrouillage 10 min)',
          'Junior Mode active (code guard + 10-min auto-lock)'
        )
      );
    } finally {
      setSwitchingProtection(false);
    }
  };

  const handleSelectProtection = async (choice: ProtectionChoice) => {
    if (switchingProtection) return;
    const current = loadGuardConfig();
    const currentChoice = detectProtectionChoice(current);

    if (current.enabled && currentChoice && currentChoice !== choice) {
      const needsPattern = current.mode === 'seniors' && Boolean(loadSavedPattern());
      const needsPin = current.mode !== 'seniors' && hasRegisteredPersonalPin(current);
      if (needsPattern || needsPin) {
        setSwitchPinDigits('');
        setSwitchVerifyError('');
        setPendingSwitchChoice(choice);
        return;
      }
    }

    setPendingSwitchChoice(null);
    await applyProtectionChoice(choice);
  };

  const handleConfirmSwitchWithPin = async () => {
    if (!pendingSwitchChoice) return;
    if (!/^\d{4}$/.test(switchPinDigits)) {
      setSwitchVerifyError(
        pickLang(
          lang,
          'أدخل 4 أرقام للكود المستخدم حالياً.',
          'Saisissez les 4 chiffres du code actif.',
          'Enter the 4 digits of your active code.'
        )
      );
      return;
    }
    const current = loadGuardConfig();
    const ok = await verifyPersonalPin({
      digits4: switchPinDigits,
      order: switchPinOrder,
      email: form.email || current.pinScopeEmail,
      phone: current.phone || form.phone,
    });
    if (!ok) {
      setSwitchVerifyError(
        pickLang(
          lang,
          'الكود المستخدم حالياً غير صحيح.',
          'Le code actif saisi est incorrect.',
          'Active code is incorrect.'
        )
      );
      return;
    }
    const target = pendingSwitchChoice;
    setPendingSwitchChoice(null);
    setSwitchPinDigits('');
    setSwitchVerifyError('');
    await applyProtectionChoice(target);
  };

  const handleSaveVaultPin = async () => {
    if (!settings || !onUpdateSettings) return;
    if (!/^\d{4}$/.test(vaultPinInput)) {
      onNotify?.(
        'err',
        pickLang(
          lang,
          'رمز PIN يجب أن يتكون من 4 أرقام بالضبط.',
          'Le code PIN doit contenir exactement 4 chiffres.',
          'PIN code must be exactly 4 digits.'
        )
      );
      return;
    }
    setBusyVaultPin(true);
    try {
      const hashed = await hashPin(vaultPinInput);
      await onUpdateSettings({ ...settings, pinHash: hashed });
      setVaultPinInput('');
      onNotify?.(
        'ok',
        pickLang(lang, 'تم تفعيل رمز PIN للخزنة', 'Code PIN activé', 'Vault PIN enabled')
      );
    } finally {
      setBusyVaultPin(false);
    }
  };

  const handleDisableVaultPin = async () => {
    if (!settings || !onUpdateSettings) return;
    setBusyVaultPin(true);
    try {
      await onUpdateSettings({ ...settings, pinHash: null });
      onNotify?.(
        'ok',
        pickLang(lang, 'تم إلغاء رمز PIN', 'Code PIN désactivé', 'Vault PIN disabled')
      );
    } finally {
      setBusyVaultPin(false);
    }
  };

  const handleToggleVaultBiometric = async () => {
    if (!settings || !onUpdateSettings || busyVaultBio) return;
    setBusyVaultBio(true);
    try {
      if (settings.biometricCredentialId) {
        await onUpdateSettings({ ...settings, biometricCredentialId: null });
        onNotify?.(
          'ok',
          pickLang(lang, 'تم إلغاء بصمة الخزنة', 'Biométrie désactivée', 'Vault biometrics unlinked')
        );
        return;
      }
      const supported = await isBiometricAvailable();
      if (!supported) {
        onNotify?.(
          'err',
          pickLang(
            lang,
            'البصمة غير مدعومة على هذا الجهاز.',
            'Biométrie non disponible sur cet appareil.',
            'Biometrics unavailable on this device.'
          )
        );
        return;
      }
      const credId = await registerBiometricPasskey(
        pickLang(lang, 'مالك خزنة الوثائق', 'Propriétaire MyDoc Vault', 'MyDoc Vault Owner')
      );
      await onUpdateSettings({ ...settings, biometricCredentialId: credId });
      onNotify?.(
        'ok',
        pickLang(lang, 'تم ربط البصمة بالخزنة بنجاح', 'Biométrie activée', 'Biometrics linked')
      );
    } catch {
      onNotify?.(
        'err',
        pickLang(
          lang,
          'تعذر تفعيل البصمة أو تم إلغاء الطلب.',
          'Activation biométrique annulée.',
          'Biometric setup failed or canceled.'
        )
      );
    } finally {
      setBusyVaultBio(false);
    }
  };

  const handleSaveVaultGps = async () => {
    if (!settings || !onUpdateSettings || busyVaultGps) return;
    setBusyVaultGps(true);
    try {
      const coords = await getCurrentCoordinates();
      await onUpdateSettings({
        ...settings,
        trustedLocation: {
          lat: coords.lat,
          lng: coords.lng,
          radiusKm: vaultGpsRadiusKm,
          savedAt: Date.now(),
        },
        requireLocationToUnlock: true,
      });
      onNotify?.(
        'ok',
        pickLang(
          lang,
          `تم تثبيت الموقع الموثوق (${vaultGpsRadiusKm} كم)`,
          `Zone GPS enregistrée (${vaultGpsRadiusKm} km)`,
          `Trusted GPS zone saved (${vaultGpsRadiusKm} km)`
        )
      );
    } catch {
      onNotify?.(
        'err',
        pickLang(
          lang,
          'اسمح بتحديد الموقع (GPS) لتثبيت النطاق الآمن.',
          'Autorisez le GPS pour fixer la zone.',
          'Allow GPS access to save trusted zone.'
        )
      );
    } finally {
      setBusyVaultGps(false);
    }
  };

  const handleToggleVaultGps = async () => {
    if (!settings || !onUpdateSettings) return;
    await onUpdateSettings({
      ...settings,
      requireLocationToUnlock: !settings.requireLocationToUnlock,
    });
  };

  const handleAvatarSelected = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      const dataUrl = await resizeAvatarImage(picked);
      setForm((prev) => ({ ...prev, avatarDataUrl: dataUrl }));
    } catch {
      onNotify?.(
        'err',
        pickLang(lang, 'تعذر قراءة الصورة المختارة', 'Impossible de lire cette image', 'Unable to read the selected image')
      );
    }
  };

  const handleCopySummary = async () => {
    const lines = [
      form.fullName?.trim(),
      form.phone?.trim(),
      form.email?.trim(),
      form.country?.trim(),
      form.address?.trim(),
    ].filter(Boolean);
    if (lines.length === 0) return;
    try {
      await navigator.clipboard.writeText(lines.join(' — '));
      setCopied(true);
      onNotify?.(
        'ok',
        pickLang(lang, 'تم نسخ بيانات الحساب', 'Coordonnées du compte copiées', 'Account details copied')
      );
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('err', pickLang(lang, 'تعذر النسخ', 'Échec de copie', 'Copy failed'));
    }
  };

  const handleUpdatePersonalPin = async (): Promise<boolean> => {
    if (!/^\d{4}$/.test(pinDigits)) {
      onNotify?.(
        'err',
        pickLang(
          lang,
          'الرمز الشخصي يجب أن يتكون من 4 أرقام بالضبط',
          'Le code personnel doit contenir exactement 4 chiffres',
          'Personal code must be exactly 4 digits'
        )
      );
      return false;
    }
    const cleanPhone = form.phone.trim();
    const cleanEmail = form.email.trim();
    const cleanAddress = form.address.trim();

    if (hasSavedPin) {
      if (!/^\d{4}$/.test(currentPinDigits)) {
        onNotify?.(
          'err',
          pickLang(
            lang,
            'أدخل الرمز الحالي (4 أرقام) أولاً لتغييره',
            'Entrez votre code actuel (4 chiffres) pour le modifier',
            'Enter your current 4-digit code first to change it'
          )
        );
        return false;
      }
      const ok = await verifyPersonalPin({
        digits4: currentPinDigits,
        order: currentPinOrder,
        email: cleanEmail || loadGuardConfig().pinScopeEmail,
        phone: cleanPhone || loadGuardConfig().phone,
      });
      if (!ok) {
        onNotify?.(
          'err',
          pickLang(lang, 'الرمز الحالي غير صحيح', 'Code actuel incorrect', 'Current code is incorrect')
        );
        return false;
      }
    }

    await savePersonalPinFromProfile({
      phone: cleanPhone || '000',
      email: cleanEmail || 'user@local',
      postalAddress: cleanAddress,
      digits4: pinDigits,
      order: pinOrder,
    });
    setHasSavedPin(true);
    setPinDigits('');
    setCurrentPinDigits('');
    onNotify?.(
      'ok',
      pickLang(lang, 'تم حفظ الرمز الشخصي بنجاح', 'Code personnel mis à jour', 'Personal code updated')
    );
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinDigits.length > 0) {
      const ok = await handleUpdatePersonalPin();
      if (!ok) return;
    }
    setSaving(true);
    try {
      const cleanPhone = form.phone.trim();
      const cleanEmail = form.email.trim();
      const cleanAddress = form.address.trim();
      await onSave({
        fullName: form.fullName?.trim() || '',
        avatarDataUrl: form.avatarDataUrl || '',
        phone: cleanPhone,
        email: cleanEmail,
        country: form.country.trim(),
        address: cleanAddress,
        updatedAt: Date.now(),
      });
    } finally {
      setSaving(false);
    }
  };

  const hasAnyCopyableField = Boolean(
    form.fullName?.trim() ||
      form.phone.trim() ||
      form.email.trim() ||
      form.country.trim() ||
      form.address.trim()
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Avatar Photo Row */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/40">
        <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900">
          {form.avatarDataUrl ? (
            <img
              src={form.avatarDataUrl}
              alt={form.fullName || pickLang(lang, 'صورة الحساب', 'Photo du compte', 'Account photo')}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <User className="h-9 w-9 text-teal-700 dark:text-teal-400" />
          )}
        </div>

        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleAvatarSelected(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="user"
          className="hidden"
          onChange={(e) => {
            void handleAvatarSelected(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {pickLang(lang, 'الصورة الشخصية للحساب', 'Photo du compte', 'Account photo')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {pickLang(
                lang,
                'تُحفظ الصورة محلياً داخل خزنتك دون رفعها لأي خادم.',
                'Enregistrée localement dans votre coffre hors ligne.',
                'Saved locally inside your offline vault.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>{pickLang(lang, 'اختيار صورة', 'Choisir une photo', 'Choose photo')}</span>
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Camera className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>{pickLang(lang, 'التقاط بالكاميرا', 'Caméra', 'Camera')}</span>
            </button>
            {form.avatarDataUrl && (
              <button
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, avatarDataUrl: '' }))}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-200 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{pickLang(lang, 'حذف', 'Supprimer', 'Remove')}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Form Fields */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <User className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{pickLang(lang, 'الاسم الكامل', 'Nom complet', 'Full name')}</span>
          </span>
          <input
            type="text"
            value={form.fullName ?? ''}
            onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
            placeholder={pickLang(lang, 'مثال: محمد البيادي', 'Ex: Mohamed Elbyadi', 'e.g. Mohamed Elbyadi')}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </label>

        {onChangeStorageMode && (
          <div className="sm:col-span-2">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Layers className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>
                {pickLang(lang, 'خانات اختيار مكان الحفظ', 'Emplacement de sauvegarde', 'Storage location')}
              </span>
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    mode: 'phone' as StorageLocationMode,
                    icon: Smartphone,
                    labelAr: 'في الهاتف',
                    labelFr: 'Téléphone',
                    labelEn: 'Phone',
                  },
                  {
                    mode: 'cloud' as StorageLocationMode,
                    icon: Cloud,
                    labelAr: 'سحابية',
                    labelFr: 'Cloud',
                    labelEn: 'Cloud',
                  },
                  {
                    mode: 'both' as StorageLocationMode,
                    icon: Layers,
                    labelAr: 'الهاتف + السحابة',
                    labelFr: 'Les deux',
                    labelEn: 'Both',
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = storageMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void onChangeStorageMode(opt.mode)}
                    className={`flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                      active
                        ? 'border-teal-700 bg-teal-50 text-teal-800 ring-1 ring-teal-700 dark:border-teal-400 dark:bg-teal-950/60 dark:text-teal-200 dark:ring-teal-400'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {pickLang(lang, opt.labelAr, opt.labelFr, opt.labelEn)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Phone className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{pickLang(lang, 'رقم الهاتف', 'Numéro de téléphone', 'Phone number')}</span>
          </span>
          <input
            type="tel"
            dir="ltr"
            value={form.phone}
            onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
            placeholder="+33 6 12 34 56 78"
            className="font-mono-nums min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Mail className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{pickLang(lang, 'البريد الإلكتروني (الإيميل)', 'Adresse e-mail', 'Email address')}</span>
          </span>
          <input
            type="email"
            dir="ltr"
            value={form.email}
            onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
            placeholder="name@example.com"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Globe className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{pickLang(lang, 'البلد', 'Pays', 'Country')}</span>
          </span>
          <input
            type="text"
            list={datalistId}
            value={form.country}
            onChange={(e) => setForm((prev) => ({ ...prev, country: e.target.value }))}
            placeholder={pickLang(lang, 'مثال: فرنسا أو المغرب', 'Ex: France, Maroc...', 'e.g. France, Morocco...')}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <datalist id={datalistId}>
            {(lang === 'ar'
              ? COUNTRY_SUGGESTIONS_AR
              : lang === 'en'
                ? COUNTRY_SUGGESTIONS_EN
                : COUNTRY_SUGGESTIONS_FR
            ).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>

        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <MapPin className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{pickLang(lang, 'العنوان', 'Adresse', 'Address')}</span>
          </span>
          <input
            type="text"
            value={form.address}
            onChange={(e) => setForm((prev) => ({ ...prev, address: e.target.value }))}
            placeholder={pickLang(
              lang,
              'الشارع، الرمز البريدي، المدينة',
              'Rue, code postal, ville',
              'Street, postal code, city'
            )}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </label>

        {/* Personal Guard Code (@ 1234 # / # 1234 @) matching Screenshot 5 */}
        <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 sm:col-span-2 dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                {pickLang(
                  lang,
                  'الرمز الشخصي للحارس (وضع الشباب)',
                  'Code personnel du garde (Mode jeunes)',
                  'Personal Guard Code (Youth & Work Mode)'
                )}
              </span>
            </div>
            {hasSavedPin && (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                <span>{pickLang(lang, 'مسجّل', 'Enregistré', 'Saved')}</span>
                <Check className="h-3.5 w-3.5" />
              </span>
            )}
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            {pickLang(
              lang,
              'سجّل رمزك الشخصي هنا (4 أرقام + @ / #) لفتح الحارس.',
              'Enregistrez d’abord votre code personnel ici (4 chiffres + @ / #) pour déverrouiller le garde.',
              'Register your personal code here (4 digits + @ / #) to unlock the guard.'
            )}
          </p>

          {/* Amber protection box requiring current code before overwriting */}
          {hasSavedPin && (
            <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-3 dark:border-amber-700/60 dark:bg-amber-950/30">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                {pickLang(
                  lang,
                  'حماية: أدخل الرمز الحالي لتغييره',
                  'Protection : entrez le code actuel pour le modifier',
                  'Protection: enter current code to change it'
                )}
              </p>
              <div dir="ltr" className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'at_hash' as PinSymbolOrder, label: '@  1234  #' },
                    { id: 'hash_at' as PinSymbolOrder, label: '#  1234  @' },
                  ] as const
                ).map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setCurrentPinOrder(ord.id)}
                    className={`min-h-[36px] rounded-xl border text-xs font-bold tracking-wider transition-colors ${
                      currentPinOrder === ord.id
                        ? 'border-amber-600 bg-amber-600 text-white'
                        : 'border-amber-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {ord.label}
                  </button>
                ))}
              </div>
              <div
                dir="ltr"
                className="flex items-center overflow-hidden rounded-xl border border-amber-200 bg-white dark:border-slate-700 dark:bg-slate-800"
              >
                <span className="flex h-10 w-9 shrink-0 items-center justify-center border-r border-amber-100 text-sm font-black text-amber-600 dark:border-slate-700 dark:text-amber-400">
                  {currentPinOrder === 'at_hash' ? '@' : '#'}
                </span>
                <input
                  type={showCurrentPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={4}
                  value={currentPinDigits}
                  onChange={(e) =>
                    setCurrentPinDigits(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder="• • • •"
                  className="font-mono-nums min-h-[40px] min-w-0 flex-1 bg-transparent px-3 text-center text-sm font-bold text-slate-900 outline-none dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPin((prev) => !prev)}
                  aria-label={pickLang(lang, 'إظهار أو إخفاء', 'Afficher ou masquer', 'Show or hide')}
                  className="flex h-10 w-9 shrink-0 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showCurrentPin ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
                <span className="flex h-10 w-9 shrink-0 items-center justify-center border-l border-amber-100 text-sm font-black text-amber-600 dark:border-slate-700 dark:text-amber-400">
                  {currentPinOrder === 'at_hash' ? '#' : '@'}
                </span>
              </div>
            </div>
          )}

          {/* New PIN Order + Input + Update button */}
          <div dir="ltr" className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'at_hash' as PinSymbolOrder, label: '@  1234  #' },
                { id: 'hash_at' as PinSymbolOrder, label: '#  1234  @' },
              ] as const
            ).map((ord) => (
              <button
                key={ord.id}
                type="button"
                onClick={() => setPinOrder(ord.id)}
                className={`min-h-[38px] rounded-xl border text-xs font-bold tracking-wider transition-colors ${
                  pinOrder === ord.id
                    ? 'border-[#059669] bg-[#059669] text-white'
                    : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {ord.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              dir="ltr"
              className="flex min-w-[180px] flex-1 items-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
            >
              <span className="flex h-11 w-9 shrink-0 items-center justify-center border-r border-slate-200 text-sm font-black text-amber-600 dark:border-slate-700 dark:text-amber-400">
                {pinOrder === 'at_hash' ? '@' : '#'}
              </span>
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                value={pinDigits}
                onChange={(e) => setPinDigits(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="• • • •"
                className="font-mono-nums min-h-[44px] min-w-0 flex-1 bg-transparent px-3 text-center text-sm font-bold text-slate-900 outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                aria-label={pickLang(lang, 'إظهار أو إخفاء الرمز', 'Afficher ou masquer', 'Show or hide')}
                className="flex h-11 w-9 shrink-0 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <span className="flex h-11 w-9 shrink-0 items-center justify-center border-l border-slate-200 text-sm font-black text-amber-600 dark:border-slate-700 dark:text-amber-400">
                {pinOrder === 'at_hash' ? '#' : '@'}
              </span>
            </div>

            <button
              type="button"
              disabled={updatingPinOnly}
              onClick={async () => {
                setUpdatingPinOnly(true);
                try {
                  await handleUpdatePersonalPin();
                } finally {
                  setUpdatingPinOnly(false);
                }
              }}
              className="min-h-[44px] shrink-0 rounded-xl bg-[#059669] px-4 text-xs font-extrabold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
            >
              {hasSavedPin
                ? pickLang(lang, 'تحديث', 'Mettre à jour', 'Update')
                : pickLang(lang, 'حفظ الرمز', 'Enregistrer', 'Save code')}
            </button>
          </div>
        </div>

        {/* Protection System Selector right after Personal App Code */}
        <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:col-span-2 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                {pickLang(
                  lang,
                  'اختيار نظام الحماية بعد كود التطبيق',
                  'Choisir le système de protection',
                  'Choose protection mode'
                )}
              </span>
            </div>
            {protectionChoice === null && (
              <span className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
                {pickLang(lang, 'غير مفعّل حالياً', 'Désactivé', 'Currently off')}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                {
                  id: 'guard_code' as ProtectionChoice,
                  icon: ShieldCheck,
                  title: pickLang(lang, 'حارس الكودات', 'Garde par codes', 'Code Guard'),
                  desc: pickLang(
                    lang,
                    'حماية شاملة بكودات التحقق المتعددة',
                    'Protection par codes multiples',
                    'Multi-code protection'
                  ),
                },
                {
                  id: 'guard_biometric' as ProtectionChoice,
                  icon: Grid3x3,
                  title: pickLang(lang, 'نمط القفل (Schéma)', 'Schéma de verrouillage', 'Lock Pattern'),
                  desc: pickLang(
                    lang,
                    'الفتح برسم نمط القفل على شبكة 3×3 نقاط',
                    'Déverrouillage par schéma (Pattern 3×3)',
                    'Unlock by drawing a 3x3 pattern'
                  ),
                },
                {
                  id: 'app_code_only' as ProtectionChoice,
                  icon: KeyRound,
                  title: pickLang(lang, 'حارس الكود التقليدي', 'Code Traditionnel', 'Traditional Code'),
                  desc: pickLang(
                    lang,
                    'كود التطبيق البسيط والمباشر (@••••#)',
                    'Code personnel simple (@••••#)',
                    'Simple personal code (@••••#)'
                  ),
                },
                {
                  id: 'guard_manual' as ProtectionChoice,
                  icon: SlidersHorizontal,
                  title: pickLang(lang, 'الفتح اليدوي', 'Ouverture manuelle', 'Manual Unlock'),
                  desc: pickLang(
                    lang,
                    'الفتح بلمسة واحدة دون كودات إجبارية مع السحب',
                    'Ouverture en un clic avec glissement',
                    'One-tap unlock with slider'
                  ),
                },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = protectionChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={switchingProtection}
                  aria-pressed={active}
                  onClick={() => void handleSelectProtection(opt.id)}
                  className={`flex flex-col items-start rounded-xl border p-3 text-start transition-colors disabled:opacity-50 ${
                    active
                      ? 'border-teal-700 bg-teal-700 text-white shadow-sm dark:border-teal-500 dark:bg-teal-700'
                      : 'border-slate-200 bg-white text-slate-900 hover:border-teal-600 hover:bg-teal-50/50 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:border-teal-500'
                  }`}
                >
                  <div className="mb-1.5 flex w-full items-center justify-between gap-2">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-white' : 'text-teal-700 dark:text-teal-400'
                      }`}
                    />
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
                  </div>
                  <span className="text-xs font-extrabold leading-tight">{opt.title}</span>
                  <span
                    className={`mt-1 text-[10.5px] leading-snug ${
                      active ? 'text-teal-50' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>

          {pendingSwitchChoice && (() => {
            const activeCfg = loadGuardConfig();
            const isPatternActive = activeCfg.mode === 'seniors' && Boolean(loadSavedPattern());
            return (
              <div className="mt-3 space-y-3 rounded-2xl border border-amber-400/50 bg-[#0d1829] p-4 text-white shadow-lg">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-amber-200">
                      {pickLang(
                        lang,
                        'تأكيد تغيير نوع الحارس',
                        'Confirmer le changement de protection',
                        'Confirm protection mode change'
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-300">
                      {isPatternActive
                        ? pickLang(
                            lang,
                            'ارسم نمط القفل (Schéma) المستخدم حالياً لتأكيد التغيير.',
                            'Dessinez votre schéma actif pour confirmer le changement.',
                            'Draw your active pattern to confirm the change.'
                          )
                        : pickLang(
                            lang,
                            'أدخل الكود المستخدم حالياً لتأكيد التغيير.',
                            'Saisissez votre code actif pour confirmer le changement.',
                            'Enter your active code to confirm the change.'
                          )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingSwitchChoice(null);
                      setSwitchPinDigits('');
                      setSwitchVerifyError('');
                    }}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
                    aria-label={pickLang(lang, 'إلغاء', 'Annuler', 'Cancel')}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {isPatternActive ? (
                  <PatternLockPad
                    mode="verify"
                    lang={lang}
                    savedPattern={loadSavedPattern()}
                    error={switchVerifyError}
                    onClearError={() => setSwitchVerifyError('')}
                    onComplete={async (patternStr) => {
                      if (verifyGuardPattern(patternStr)) {
                        const target = pendingSwitchChoice;
                        setPendingSwitchChoice(null);
                        setSwitchVerifyError('');
                        await applyProtectionChoice(target);
                      } else {
                        setSwitchVerifyError(
                          pickLang(
                            lang,
                            'نمط القفل المستخدم غير صحيح.',
                            'Le schéma actif est incorrect.',
                            'Active pattern is incorrect.'
                          )
                        );
                      }
                    }}
                  />
                ) : (
                  <div className="space-y-2.5">
                    <div dir="ltr" className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'at_hash' as PinSymbolOrder, label: '@  • • • •  #' },
                          { id: 'hash_at' as PinSymbolOrder, label: '#  • • • •  @' },
                        ] as const
                      ).map((ord) => (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => setSwitchPinOrder(ord.id)}
                          className={`min-h-[38px] rounded-xl text-xs font-extrabold tracking-widest transition-colors ${
                            switchPinOrder === ord.id
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {ord.label}
                        </button>
                      ))}
                    </div>

                    <div
                      dir="ltr"
                      className="flex items-stretch overflow-hidden rounded-xl border border-slate-700 bg-slate-950"
                    >
                      <div className="flex w-10 shrink-0 items-center justify-center border-r border-slate-800 text-sm font-black text-amber-400">
                        {switchPinOrder === 'at_hash' ? '@' : '#'}
                      </div>
                      <input
                        type={showSwitchPin ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={4}
                        value={switchPinDigits}
                        onChange={(e) => {
                          setSwitchPinDigits(e.target.value.replace(/\D/g, '').slice(0, 4));
                          setSwitchVerifyError('');
                        }}
                        placeholder="• • • •"
                        className="font-mono-nums min-h-[42px] min-w-0 flex-1 bg-transparent px-3 text-center text-base font-bold tracking-[0.4em] text-white placeholder:text-slate-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSwitchPin((v) => !v)}
                        className="flex w-10 shrink-0 items-center justify-center text-slate-400 hover:text-white"
                      >
                        {showSwitchPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                      <div className="flex w-10 shrink-0 items-center justify-center border-l border-slate-800 text-sm font-black text-amber-400">
                        {switchPinOrder === 'at_hash' ? '#' : '@'}
                      </div>
                    </div>

                    {switchVerifyError && (
                      <p className="text-center text-xs font-bold text-rose-400">
                        {switchVerifyError}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={switchingProtection}
                      onClick={() => void handleConfirmSwitchWithPin()}
                      className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Check className="h-4 w-4" />
                      <span>
                        {pickLang(
                          lang,
                          'تأكيد وتغيير نوع الحارس',
                          'Confirmer et changer',
                          'Confirm & switch mode'
                        )}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Collapsible Extra Protection Options (PIN, Barcode/QR, Biometrics, GPS) */}
        {settings && onUpdateSettings && (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white sm:col-span-2 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setExtraSecurityOpen((v) => !v)}
              aria-expanded={extraSecurityOpen}
              className="flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-2.5 text-start transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70"
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <Lock className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {pickLang(
                    lang,
                    'خيارات الحماية الإضافية (PIN · كود بار · بصمة · GPS)',
                    'Protection supplémentaire (PIN · QR · Biométrie · GPS)',
                    'Extra protection (PIN · Barcode · Biometrics · GPS)'
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  {settings.pinHash && (
                    <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      PIN
                    </span>
                  )}
                  {settings.requireBarcodeToUnlock && settings.barcodePassHash && (
                    <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                      QR
                    </span>
                  )}
                  {settings.biometricCredentialId && (
                    <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                      {pickLang(lang, 'بصمة', 'Bio', 'Bio')}
                    </span>
                  )}
                  {settings.requireLocationToUnlock && settings.trustedLocation && (
                    <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      GPS
                    </span>
                  )}
                </div>
              </div>
              {extraSecurityOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
              )}
            </button>

            {extraSecurityOpen && (
              <div className="space-y-4 border-t border-slate-100 p-4 dark:border-slate-800">
                {/* 1. Vault 4-digit PIN */}
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <KeyRound className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                      {pickLang(lang, 'رمز القفل السري للخزنة (PIN)', 'Code PIN du coffre', 'Vault PIN code')}
                    </span>
                    <span
                      className={`text-[10.5px] font-bold ${
                        settings.pinHash ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
                      }`}
                    >
                      {settings.pinHash
                        ? pickLang(lang, 'مفعّل', 'Actif', 'Active')
                        : pickLang(lang, 'غير مفعّل', 'Inactif', 'Off')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      dir="ltr"
                      value={vaultPinInput}
                      onChange={(e) => setVaultPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder={pickLang(lang, '4 أرقام', '4 chiffres', '4 digits')}
                      className="font-mono-nums min-h-[40px] w-32 rounded-xl border border-slate-200 bg-white px-3 text-center text-sm font-bold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={busyVaultPin}
                      onClick={() => void handleSaveVaultPin()}
                      className="min-h-[40px] rounded-xl bg-teal-700 px-3.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {settings.pinHash
                        ? pickLang(lang, 'تغيير PIN', 'Modifier', 'Change PIN')
                        : pickLang(lang, 'تفعيل PIN', 'Activer', 'Enable PIN')}
                    </button>
                    {settings.pinHash && (
                      <button
                        type="button"
                        disabled={busyVaultPin}
                        onClick={() => void handleDisableVaultPin()}
                        className="min-h-[40px] rounded-xl border border-rose-200 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                      >
                        {pickLang(lang, 'إلغاء', 'Désactiver', 'Disable')}
                      </button>
                    )}
                  </div>
                </div>

                {/* 2. Barcode / QR Pass (reusing BarcodePassCard in compact mode) */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 px-0.5 text-xs font-bold text-slate-900 dark:text-white">
                    <QrCode className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                    <span>{pickLang(lang, 'كود بار الدخول (QR)', 'Code-barres / QR d’accès', 'Access Barcode / QR')}</span>
                  </div>
                  <BarcodePassCard
                    settings={settings}
                    lang={lang}
                    compact
                    onUpdateSettings={onUpdateSettings}
                    onNotify={onNotify}
                  />
                </div>

                {/* 3. Biometrics & 4. GPS Trusted Zone side by side */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                        <Fingerprint className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                        {pickLang(lang, 'البصمة للخزنة', 'Biométrie coffre', 'Vault biometrics')}
                      </span>
                      <span
                        className={`text-[10.5px] font-bold ${
                          settings.biometricCredentialId
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {settings.biometricCredentialId
                          ? pickLang(lang, 'مفعّل', 'Actif', 'Active')
                          : pickLang(lang, 'غير مفعّل', 'Inactif', 'Off')}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busyVaultBio}
                      onClick={() => void handleToggleVaultBiometric()}
                      className={`min-h-[38px] w-full rounded-xl text-xs font-bold transition-colors disabled:opacity-50 ${
                        settings.biometricCredentialId
                          ? 'border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:bg-slate-900'
                          : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-teal-700 dark:hover:bg-teal-600'
                      }`}
                    >
                      {settings.biometricCredentialId
                        ? pickLang(lang, 'إلغاء ربط البصمة', 'Désactiver', 'Unlink biometrics')
                        : pickLang(lang, 'ربط بصمة الجهاز', 'Associer biométrie', 'Link biometrics')}
                    </button>
                  </div>

                  <div className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                        <MapPin className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                        {pickLang(lang, 'قفل الموقع (GPS)', 'Zone GPS', 'GPS lock')}
                      </span>
                      <span
                        className={`text-[10.5px] font-bold ${
                          settings.requireLocationToUnlock && settings.trustedLocation
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {settings.requireLocationToUnlock && settings.trustedLocation
                          ? `${settings.trustedLocation.radiusKm} km`
                          : pickLang(lang, 'غير مفعّل', 'Inactif', 'Off')}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <select
                        value={vaultGpsRadiusKm}
                        onChange={(e) => setVaultGpsRadiusKm(Number(e.target.value))}
                        aria-label={pickLang(lang, 'نطاق GPS', 'Rayon GPS', 'GPS radius')}
                        className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-2 text-xs font-bold text-slate-800 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      >
                        <option value={2}>2 km</option>
                        <option value={5}>5 km</option>
                        <option value={10}>10 km</option>
                      </select>
                      <button
                        type="button"
                        disabled={busyVaultGps}
                        onClick={() => void handleSaveVaultGps()}
                        className="min-h-[38px] flex-1 rounded-xl bg-slate-900 px-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-700 dark:hover:bg-teal-600"
                      >
                        {pickLang(lang, 'تثبيت موقعي', 'Fixer GPS', 'Save GPS')}
                      </button>
                      {settings.trustedLocation && (
                        <button
                          type="button"
                          onClick={() => void handleToggleVaultGps()}
                          className={`min-h-[38px] rounded-xl border px-2.5 text-xs font-bold ${
                            settings.requireLocationToUnlock
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                              : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          {settings.requireLocationToUnlock
                            ? pickLang(lang, 'إيقاف', 'Off', 'Off')
                            : pickLang(lang, 'تفعيل', 'On', 'On')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>
              {saving
                ? pickLang(lang, 'جاري الحفظ...', 'Enregistrement...', 'Saving...')
                : pickLang(lang, 'حفظ بيانات الحساب', 'Enregistrer le compte', 'Save account')}
            </span>
          </button>

          {hasAnyCopyableField && (
            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>
                {copied
                  ? pickLang(lang, 'تم النسخ', 'Copié', 'Copied')
                  : pickLang(lang, 'نسخ البيانات', 'Copier', 'Copy')}
              </span>
            </button>
          )}
        </div>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
          </button>
        )}
      </div>
    </form>
  );
};

interface AccountProfileSectionProps {
  profile?: AccountProfile;
  settings?: VaultSettings;
  onUpdateSettings?: (next: VaultSettings) => Promise<void>;
  storageMode?: StorageLocationMode;
  onChangeStorageMode?: (mode: StorageLocationMode) => Promise<void> | void;
  lang: VaultLanguage;
  onSave: (nextProfile: AccountProfile) => Promise<void>;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
}

export const AccountProfileSection: React.FC<AccountProfileSectionProps> = ({
  profile,
  settings,
  onUpdateSettings,
  storageMode,
  onChangeStorageMode,
  lang,
  onSave,
  onNotify,
}) => {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
          <User className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {pickLang(lang, 'خانة الحساب الشخصي', 'Fiche du compte personnel', 'Personal account profile')}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {pickLang(
              lang,
              'صورتك ورقم الهاتف والإيميل والبلد والعنوان محفوظة محلياً للوصول والنسخ السريع.',
              'Votre photo, téléphone, e-mail, pays et adresse sont stockés localement.',
              'Your photo, phone, email, country, and address are saved locally for quick access.'
            )}
          </p>
        </div>
      </div>

      <AccountProfileForm
        profile={profile}
        settings={settings}
        onUpdateSettings={onUpdateSettings}
        storageMode={storageMode}
        onChangeStorageMode={onChangeStorageMode}
        lang={lang}
        onSave={onSave}
        onNotify={onNotify}
      />
    </section>
  );
};

interface AccountSummaryStripProps {
  profile?: AccountProfile;
  lang: VaultLanguage;
  onEdit: () => void;
}

export const AccountSummaryStrip: React.FC<AccountSummaryStripProps> = ({
  profile,
  lang,
  onEdit,
}) => {
  const hasDetails = Boolean(
    profile?.fullName?.trim() ||
      profile?.phone?.trim() ||
      profile?.email?.trim() ||
      profile?.country?.trim() ||
      profile?.address?.trim() ||
      profile?.avatarDataUrl
  );

  const infoParts = [
    profile?.phone?.trim(),
    profile?.email?.trim(),
    profile?.country?.trim(),
    profile?.address?.trim(),
  ].filter(Boolean) as string[];

  return (
    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
          {profile?.avatarDataUrl ? (
            <img
              src={profile.avatarDataUrl}
              alt={profile.fullName || pickLang(lang, 'صورة الحساب', 'Photo', 'Photo')}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <User className="h-5 w-5 text-teal-700 dark:text-teal-400" />
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
            {profile?.fullName?.trim() ||
              pickLang(lang, 'بطاقة الحساب الشخصي', 'Mon profil de compte', 'My account profile')}
          </p>
          {infoParts.length > 0 ? (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              {infoParts.map((part, idx) => (
                <React.Fragment key={`${part}-${idx}`}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span className="truncate">{part}</span>
                </React.Fragment>
              ))}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {pickLang(
                lang,
                'أضف صورتك، رقم الهاتف، الإيميل، البلد والعنوان لملئها تلقائياً عند الحاجة.',
                'Ajoutez photo, téléphone, e-mail, pays et adresse pour un accès rapide.',
                'Add your photo, phone, email, country, and address for quick autofill.'
              )}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onEdit}
        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-teal-200 bg-teal-50/70 px-4 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-900/70"
      >
        <Pencil className="h-3.5 w-3.5" />
        <span>
          {hasDetails
            ? pickLang(lang, 'تعديل الحساب', 'Modifier le compte', 'Edit account')
            : pickLang(lang, 'إضافة بيانات الحساب', 'Compléter le compte', 'Complete profile')}
        </span>
      </button>
    </div>
  );
};

interface AccountProfileModalProps {
  isOpen: boolean;
  profile?: AccountProfile;
  settings?: VaultSettings;
  onUpdateSettings?: (next: VaultSettings) => Promise<void>;
  storageMode?: StorageLocationMode;
  onChangeStorageMode?: (mode: StorageLocationMode) => Promise<void> | void;
  lang: VaultLanguage;
  onClose: () => void;
  onSave: (nextProfile: AccountProfile) => Promise<void>;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
}

export const AccountProfileModal: React.FC<AccountProfileModalProps> = ({
  isOpen,
  profile,
  settings,
  onUpdateSettings,
  storageMode,
  onChangeStorageMode,
  lang,
  onClose,
  onSave,
  onNotify,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {pickLang(lang, 'بيانات الحساب الشخصي', 'Informations du compte', 'Account details')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'الصورة، الهاتف، الإيميل، البلد والعنوان',
                  'Photo, téléphone, e-mail, pays et adresse',
                  'Photo, phone, email, country, and address'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <AccountProfileForm
          profile={profile}
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          storageMode={storageMode}
          onChangeStorageMode={onChangeStorageMode}
          lang={lang}
          onSave={async (next) => {
            await onSave(next);
            onClose();
          }}
          onNotify={onNotify}
          onCancel={onClose}
        />
      </div>
    </div>
  );
};
