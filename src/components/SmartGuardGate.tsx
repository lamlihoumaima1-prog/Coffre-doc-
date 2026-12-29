import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronsRight,
  Eye,
  EyeOff,
  Fingerprint,
  Grid3x3,
  Hourglass,
  KeyRound,
  Lock,
  LockOpen,
  MapPin,
  Maximize2,
  Minimize2,
  Play,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Timer,
  UserCheck,
  X,
} from 'lucide-react';
import {
  clearSessionUnlockProof,
  CONFIRM_DISABLE_GUARD_EVENT,
  extractPostalDigits,
  GUARD_PIN_UPDATED_EVENT,
  GuardConfig,
  GuardLang,
  GuardMode,
  hasRegisteredPersonalPin,
  hasValidSessionUnlockProof,
  isAppGuardTampered,
  isGuardConfigTampered,
  loadGuardConfig,
  loadSavedPattern,
  LOCK_SMART_GUARD_NOW_EVENT,
  OPEN_PROFILE_EVENT,
  OPEN_SMART_GUARD_SETTINGS_EVENT,
  PinSymbolOrder,
  saveGuardConfig,
  saveGuardPattern,
  savePersonalPinFromProfile,
  STORAGE_APP_SEAL_KEY,
  STORAGE_CONFIG_KEY,
  STORAGE_LOCK_DEADLINE_KEY,
  STORAGE_SESSION_NONCE_KEY,
  STORAGE_UNLOCKED_KEY,
  TimeoutSeconds,
  UnlockPersistenceMode,
  verifyGuardPattern,
  verifyPersonalPin,
  writeAppGuardSeal,
  writeSessionUnlockProof,
} from '../utils/smartGuardPin';
import {
  getCurrentCoordinates,
  haversineDistanceKm,
  isBiometricAvailable,
  registerBiometricPasskey,
  verifyBiometricPasskey,
} from '../lib/proSecurity';
import { pickLang } from '../lib/i18n';
import { VaultLanguage } from '../types/vault';
import { LanguageDualSelector } from './LanguageDualSelector';
import { PatternLockPad } from './PatternLockPad';

export interface SmartGuardGateProps {
  lang: GuardLang;
  isSignedIn: boolean;
  userName?: string;
  userPhone?: string;
  userEmail?: string;
  postalAddress?: string;
  postalCode?: string;
  userCountry?: string;
  userRegion?: string;
  userCity?: string;
  appName?: string;
  onRequestGoogleSignIn?: () => Promise<{ email?: string; name?: string } | null>;
  onSaveRecoveryProfile?: (profile: {
    fullName: string;
    phone: string;
    email: string;
    postalCode: string;
  }) => Promise<void>;
  onSelectLanguage?: (nextLang: VaultLanguage) => void;
  hideBottomDock?: boolean;
  gateSuspended?: boolean;
  children: React.ReactNode;
}

type ModalStep = 'prompt' | 'setup' | 'verify';

const MAX_FAILED_ATTEMPTS = 3;
const LOCKOUT_MS = 30_000;
const STORAGE_MANUAL_LOCK_KEY = 'amigo_sg_manual_lock_v1';
const STORAGE_DOCK_MINIMIZED_KEY = 'amigo_sg_dock_min_v1';

function generateInstant3Digits(): string {
  try {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return String(arr[0] % 1000).padStart(3, '0');
  } catch {
    return String(Math.floor(Math.random() * 1000)).padStart(3, '0');
  }
}

export const SmartGuardGate: React.FC<SmartGuardGateProps> = ({
  lang,
  isSignedIn,
  userName = '',
  userPhone = '',
  userEmail = '',
  postalAddress = '',
  postalCode = '',
  appName = 'App',
  onRequestGoogleSignIn,
  onSaveRecoveryProfile,
  onSelectLanguage,
  hideBottomDock = false,
  gateSuspended = false,
  children,
}) => {
  const [cfg, setCfg] = useState<GuardConfig>(() => loadGuardConfig());
  const [tampered, setTampered] = useState<boolean>(() => {
    const initial = loadGuardConfig();
    if (isGuardConfigTampered()) return true;
    if (initial.enabled && !localStorage.getItem(STORAGE_APP_SEAL_KEY)) {
      writeAppGuardSeal(initial, appName);
    }
    return isAppGuardTampered(initial, appName);
  });
  const [unlocked, setUnlocked] = useState<boolean>(() => {
    const initial = loadGuardConfig();
    if (!initial.enabled) return true;
    if (isGuardConfigTampered() || isAppGuardTampered(initial, appName)) return false;
    if (initial.mode === 'seniors' && initial.unlockPersistence !== 'lock_2min') {
      try {
        return localStorage.getItem(STORAGE_MANUAL_LOCK_KEY) !== '1';
      } catch {
        return true;
      }
    }
    return hasValidSessionUnlockProof(initial);
  });

  // Multi-step modal matching the 3 Phone Guard screenshots
  const [modalOpen, setModalOpen] = useState(false);
  const [modalStep, setModalStep] = useState<ModalStep>('prompt');
  const [pendingAction, setPendingAction] = useState<'unlock' | 'disable_guard' | null>(null);
  const [patternSettingMode, setPatternSettingMode] = useState(false);

  // Floating dock minimize / expand state (persisted in localStorage)
  const [dockMinimized, setDockMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_DOCK_MINIMIZED_KEY) === '1';
    } catch {
      return false;
    }
  });

  const setDockMinimizedPersisted = useCallback((next: boolean) => {
    setDockMinimized(next);
    try {
      localStorage.setItem(STORAGE_DOCK_MINIMIZED_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);

  // Step 2 (setup) state
  const [draftPhone, setDraftPhone] = useState(
    () => loadGuardConfig().phone || userPhone || ''
  );
  const [draftPostal, setDraftPostal] = useState(
    () =>
      loadGuardConfig().postalCode ||
      extractPostalDigits(postalCode, postalAddress) ||
      ''
  );
  const [setupMsg, setSetupMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [bioSupported, setBioSupported] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const waitingProfileReturnRef = useRef(false);

  // Dark Verification / Unlock Screen state (Step 3 + active lock screen)
  const [verifyPhoneLast3, setVerifyPhoneLast3] = useState('');
  const [verifyPostal, setVerifyPostal] = useState('');
  const [verifyInstantInput, setVerifyInstantInput] = useState('');
  const [liveInstantCode, setLiveInstantCode] = useState(() => generateInstant3Digits());
  const [instantSecondsLeft, setInstantSecondsLeft] = useState<number>(
    () => loadGuardConfig().timeoutSeconds || 30
  );
  const [pinDigits, setPinDigits] = useState('');
  const [pinOrder, setPinOrder] = useState<PinSymbolOrder>('at_hash');
  const [showVerifyPin, setShowVerifyPin] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [checkingUnlock, setCheckingUnlock] = useState(false);
  const [lockoutSecondsLeft, setLockoutSecondsLeft] = useState(0);
  const [timedUnlockSecondsLeft, setTimedUnlockSecondsLeft] = useState<number | null>(null);
  const lastUnlockedScrollYRef = useRef<number>(0);
  const wasLockedGateRef = useRef<boolean>(false);

  // Guard-of-the-Guard recovery state (after 30s lockout: Google Sign-In + Profile fill -> back to Phone Guard)
  const [googleVerifiedEmail, setGoogleVerifiedEmail] = useState<string>(() =>
    isSignedIn && userEmail ? userEmail : ''
  );
  const [googleConfirmedInRecovery, setGoogleConfirmedInRecovery] = useState(false);
  const [recFullName, setRecFullName] = useState(userName || '');
  const [recPhone, setRecPhone] = useState(
    () => loadGuardConfig().phone || userPhone || ''
  );
  const [recPostal, setRecPostal] = useState(
    () =>
      loadGuardConfig().postalCode ||
      extractPostalDigits(postalCode, postalAddress) ||
      ''
  );
  const [recPinDigits, setRecPinDigits] = useState('');
  const [recPinOrder, setRecPinOrder] = useState<PinSymbolOrder>('at_hash');
  const [showRecPin, setShowRecPin] = useState(false);
  const [recBusy, setRecBusy] = useState(false);
  const [recMsg, setRecMsg] = useState('');

  // Interactive yellow triangle slider state (0..1)
  const [sliderProgress, setSliderProgress] = useState(0);
  const [isDraggingSlider, setIsDraggingSlider] = useState(false);
  const [sliderMaxTravel, setSliderMaxTravel] = useState(200);
  const sliderTrackRef = useRef<HTMLDivElement | null>(null);
  const sliderStartXRef = useRef<number>(0);
  const sliderProgressRef = useRef<number>(0);
  const isDraggingSliderRef = useRef<boolean>(false);
  const sliderMaxTravelRef = useRef<number>(200);

  const updateSliderProgress = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    sliderProgressRef.current = clamped;
    setSliderProgress(clamped);
  }, []);

  const effectiveLang: VaultLanguage =
    lang === 'ar' ? 'ar' : lang === 'en' ? 'en' : 'fr';

  const copy = {
    title: pickLang(effectiveLang, 'حارس الهاتف', 'Garde du téléphone', 'Phone Guard'),
    optional: pickLang(effectiveLang, 'اختياري', 'Optionnel', 'Optional'),
    active: pickLang(effectiveLang, 'مفعّل', 'Activé', 'Enabled'),
    inactive: pickLang(effectiveLang, 'معطل', 'Désactivé', 'Disabled'),
    promptQuestion: pickLang(
      effectiveLang,
      'هل تريد تفعيل حماية الهاتف؟',
      'Souhaitez-vous activer la protection du téléphone ?',
      'Would you like to enable Phone Guard protection?'
    ),
    activateTitle: pickLang(effectiveLang, 'تفعيل الحارس', 'Activer le garde', 'Enable Guard'),
    activateSub: pickLang(
      effectiveLang,
      'ضبط القفل والتحقق والأكواد',
      'Configurer le verrouillage et la vérification',
      'Configure lock and verification codes'
    ),
    skipTitle: pickLang(effectiveLang, 'عدم استخدام الحارس', 'Ne pas utiliser le garde', 'Do not use Guard'),
    skipSub: cfg.enabled
      ? pickLang(
          effectiveLang,
          'يتطلب إدخال الكود أو رسم النمط لتعطيل الحارس',
          'Code ou schéma requis pour désactiver la garde',
          'Code or pattern required to disable Guard'
        )
      : pickLang(
          effectiveLang,
          'إبقاء التطبيق مفتوحاً بدون قفل',
          'Garder l’application libre sans verrouillage',
          'Keep the app open without locking'
        ),
    lock2min: pickLang(
      effectiveLang,
      'فتح مؤقت (10 دقائق)',
      'Verrouiller après 10 min',
      'Timed open (10 min)'
    ),
    lock2minSub: pickLang(
      effectiveLang,
      'قفل تلقائي بعد 10 دقائق مع بقاء العمل',
      'Verrouillage auto après 10 minutes',
      'Auto-lock after 10 min (work saved)'
    ),
    keepOpen: pickLang(effectiveLang, 'فتح دائم', 'Garder ouvert', 'Keep open'),
    keepOpenSub: pickLang(
      effectiveLang,
      'يبقى التطبيق مفتوحاً باستمرار',
      'L’application reste ouverte en continu',
      'App stays open continuously'
    ),
    completeData: pickLang(
      effectiveLang,
      'أكمل بيانات الحماية',
      'Complétez vos données de protection',
      'Complete your protection details'
    ),
    phoneLabel: pickLang(effectiveLang, 'رقم الهاتف', 'Numéro de téléphone', 'Phone number'),
    postalLabel: pickLang(effectiveLang, 'الرمز البريدي', 'Code postal', 'Postal code'),
    personalCodeTitle: pickLang(
      effectiveLang,
      'الرمز الشخصي (4 أرقام + @ #)',
      'Code personnel (4 chiffres + @ #)',
      'Personal code (4 digits + @ #)'
    ),
    needPinHint: pickLang(
      effectiveLang,
      'سجّل رمزك الشخصي أولاً في ملفك الشخصي.',
      'Enregistrez d’abord votre code personnel dans votre profil.',
      'First save your personal code in your profile.'
    ),
    pinSavedHint: pickLang(
      effectiveLang,
      'الرمز الشخصي مسجّل في ملفك الشخصي.',
      'Code personnel enregistré dans votre profil.',
      'Personal code saved in your profile.'
    ),
    openProfileBtn: pickLang(
      effectiveLang,
      'فتح ملفي لتسجيل الرمز الشخصي',
      'Ouvrir mon profil pour enregistrer le code',
      'Open profile to save code'
    ),
    updateProfileBtn: pickLang(
      effectiveLang,
      'تعديل الرمز من ملفي الشخصي',
      'Modifier mon code dans le profil',
      'Update code in profile'
    ),
    gpsOff: pickLang(effectiveLang, 'نطاق GPS معطّل', 'Zone GPS désactivée', 'GPS zone disabled'),
    gpsOn: pickLang(effectiveLang, 'نطاق GPS مفعّل', 'Zone GPS activée', 'GPS zone active'),
    fixGpsBtn: pickLang(effectiveLang, 'تثبيت نطاق GPS الآمن', 'Fixer la zone GPS sûre', 'Set safe GPS zone'),
    disableGpsBtn: pickLang(effectiveLang, 'إلغاء نطاق GPS', 'Désactiver la zone GPS', 'Disable GPS zone'),
    modeYoung: pickLang(effectiveLang, 'وضع الشباب والعمل', 'Mode jeunes', 'Young & Work mode'),
    modeYoungSub: pickLang(
      effectiveLang,
      'أكواد التحقق + فتح مؤقت (10 دقائق)',
      'Codes + ouverture temporaire 10 min',
      'Verification codes + 10 min timed lock'
    ),
    modeSeniors: pickLang(effectiveLang, 'نمط القفل (Schéma)', 'Schéma de verrouillage', 'Lock Pattern'),
    modeSeniorsSub: pickLang(
      effectiveLang,
      'الفتح برسم نمط القفل (نقاط 3×3)',
      'Dessiner un schéma sur 9 points',
      'Draw 3x3 pattern to unlock'
    ),
    modeAppCode: pickLang(
      effectiveLang,
      'كود التطبيق الرباعي',
      'Code à 4 chiffres',
      '4-Digit PIN'
    ),
    modeAppCodeSub: pickLang(
      effectiveLang,
      'الفتح بكود التطبيق الشخصي (@••••#)',
      'Ouverture par code personnel (@••••#)',
      'Unlock with personal code (@••••#)'
    ),
    last3Phone: pickLang(
      effectiveLang,
      'آخر 3 أرقام من الهاتف',
      '3 derniers chiffres du téléphone',
      'Last 3 phone digits'
    ),
    instantCode: pickLang(effectiveLang, 'الرمز الفوري', 'Code instantané', 'Instant code'),
    personalCodeVerify: pickLang(
      effectiveLang,
      'الرمز الشخصي (@/# + 4 أرقام)',
      'Code personnel (@/# + 4 chiffres)',
      'Personal code (@/# + 4 digits)'
    ),
    afterUnlock: pickLang(effectiveLang, 'بعد فتح القفل', 'Après ouverture du verrou', 'After unlock'),
    slideTriangle: pickLang(effectiveLang, 'اسحب المثلث للفتح', 'Glissez le triangle...', 'Slide triangle to unlock'),
  };

  useEffect(() => {
    void isBiometricAvailable().then(setBioSupported);
  }, []);

  useEffect(() => {
    if (userPhone && !draftPhone) setDraftPhone(userPhone);
  }, [userPhone, draftPhone]);

  useEffect(() => {
    if (userName && !recFullName) setRecFullName(userName);
    if (userPhone && !recPhone) setRecPhone(userPhone);
    if (isSignedIn && userEmail) setGoogleVerifiedEmail(userEmail);
  }, [userName, userPhone, isSignedIn, userEmail, recFullName, recPhone]);

  useEffect(() => {
    const extracted = extractPostalDigits(postalCode, postalAddress);
    if (extracted && !draftPostal) setDraftPostal(extracted);
    if (extracted && !recPostal) setRecPostal(extracted);
  }, [postalCode, postalAddress, draftPostal, recPostal]);

  const reloadGuard = useCallback(() => {
    const latest = loadGuardConfig();
    setCfg(latest);
    const isBad = isGuardConfigTampered() || isAppGuardTampered(latest, appName);
    setTampered(isBad);
    if (latest.phone) setDraftPhone(latest.phone);
    if (latest.postalCode) setDraftPostal(latest.postalCode);
    if (latest.enabled && (isBad || !hasValidSessionUnlockProof(latest))) {
      setUnlocked(false);
    }
    // If user just returned from registering personal PIN in Account Profile, reopen setup step cleanly
    if (waitingProfileReturnRef.current) {
      waitingProfileReturnRef.current = false;
      setSetupMsg(null);
      setModalStep('setup');
      setModalOpen(true);
    }
  }, [appName]);

  // Guard-of-the-Guard + App Guard live watchdog (catches storage tampering or forced unlock attempts)
  useEffect(() => {
    const checkIntegrityNow = () => {
      const latest = loadGuardConfig();
      const bad = isGuardConfigTampered() || isAppGuardTampered(latest, appName);
      if (bad) {
        clearSessionUnlockProof();
        setTampered(true);
        if (latest.enabled) {
          setUnlocked(false);
        }
        return;
      }
      if (latest.enabled && unlocked && !hasValidSessionUnlockProof(latest)) {
        setUnlocked(false);
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (
        !ev.key ||
        ev.key === STORAGE_CONFIG_KEY ||
        ev.key === STORAGE_APP_SEAL_KEY ||
        ev.key === STORAGE_UNLOCKED_KEY ||
        ev.key === STORAGE_SESSION_NONCE_KEY
      ) {
        checkIntegrityNow();
      }
    };

    window.addEventListener('storage', onStorage);
    const watchdogId = window.setInterval(checkIntegrityNow, 2500);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.clearInterval(watchdogId);
    };
  }, [appName, unlocked]);

  const resetVerifyInputs = useCallback((resetCode = true) => {
    setVerifyPhoneLast3('');
    setVerifyPostal('');
    setVerifyInstantInput('');
    setPinDigits('');
    setUnlockError('');
    isDraggingSliderRef.current = false;
    setIsDraggingSlider(false);
    updateSliderProgress(0);
    if (resetCode) {
      setLiveInstantCode(generateInstant3Digits());
      setInstantSecondsLeft(loadGuardConfig().timeoutSeconds || 30);
    }
  }, [updateSliderProgress]);

  const triggerLockAppNow = useCallback(() => {
    const latest = loadGuardConfig();
    if (!latest.enabled) {
      if (hasRegisteredPersonalPin(latest) || latest.mode === 'seniors') {
        const reEnabled: GuardConfig = { ...latest, enabled: true };
        saveGuardConfig(reEnabled, appName);
        setCfg(reEnabled);
        try {
          localStorage.setItem(STORAGE_MANUAL_LOCK_KEY, '1');
        } catch {
          // ignore
        }
        clearSessionUnlockProof();
        resetVerifyInputs(true);
        setModalOpen(false);
        setUnlocked(false);
        return;
      }
      setSetupMsg({
        type: 'err',
        text: pickLang(
          effectiveLang,
          'سجّل الرمز الشخصي وبيانات الحماية أولاً ليتمكن زر «إغلاق الشاشة» من قفل التطبيق.',
          'Enregistrez d’abord votre code personnel pour verrouiller avec « Fermer écran ».',
          'First save your personal code to lock using "Lock screen".'
        ),
      });
      setModalStep('setup');
      setModalOpen(true);
      return;
    }
    try {
      localStorage.setItem(STORAGE_MANUAL_LOCK_KEY, '1');
    } catch {
      // ignore
    }
    clearSessionUnlockProof();
    resetVerifyInputs(true);
    setPendingAction(null);
    setModalOpen(false);
    setUnlocked(false);
  }, [appName, effectiveLang, resetVerifyInputs]);

  useEffect(() => {
    const onOpenSettings = () => {
      const latest = loadGuardConfig();
      setSetupMsg(null);
      setPendingAction(null);
      setModalStep(latest.enabled ? 'setup' : 'prompt');
      setModalOpen(true);
    };
    const onLockNow = () => triggerLockAppNow();
    const onPinUpdated = () => reloadGuard();
    const onConfirmDisable = () => {
      const latest = loadGuardConfig();
      if (!latest.enabled) return;
      setPendingAction('disable_guard');
      setPatternSettingMode(false);
      setUnlockError('');
      resetVerifyInputs(true);
      setModalStep('verify');
      setModalOpen(true);
    };

    window.addEventListener(OPEN_SMART_GUARD_SETTINGS_EVENT, onOpenSettings);
    window.addEventListener(LOCK_SMART_GUARD_NOW_EVENT, onLockNow);
    window.addEventListener(GUARD_PIN_UPDATED_EVENT, onPinUpdated);
    window.addEventListener(CONFIRM_DISABLE_GUARD_EVENT, onConfirmDisable);
    return () => {
      window.removeEventListener(OPEN_SMART_GUARD_SETTINGS_EVENT, onOpenSettings);
      window.removeEventListener(LOCK_SMART_GUARD_NOW_EVENT, onLockNow);
      window.removeEventListener(GUARD_PIN_UPDATED_EVENT, onPinUpdated);
      window.removeEventListener(CONFIRM_DISABLE_GUARD_EVENT, onConfirmDisable);
    };
  }, [reloadGuard, triggerLockAppNow, resetVerifyInputs]);

  // Countdown for failed-attempt lockout
  useEffect(() => {
    const updateCountdown = () => {
      const until = cfg.lockoutUntil ?? 0;
      if (until > Date.now()) {
        setLockoutSecondsLeft(Math.ceil((until - Date.now()) / 1000));
      } else {
        setLockoutSecondsLeft(0);
      }
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [cfg.lockoutUntil]);

  // Rotating 3-digit live instant code countdown whenever verification screen is visible
  const verifyScreenVisible =
    (!gateSuspended && cfg.enabled && (!unlocked || tampered)) || (modalOpen && modalStep === 'verify');

  useEffect(() => {
    if (!verifyScreenVisible) return;
    const period = cfg.timeoutSeconds || 30;
    setInstantSecondsLeft(period);
    const id = window.setInterval(() => {
      setInstantSecondsLeft((prev) => {
        if (prev <= 1) {
          setLiveInstantCode(generateInstant3Digits());
          return period;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [verifyScreenVisible, cfg.timeoutSeconds]);

  // Timed open (10 minutes) live countdown & permanent open (keep_open) enforcement
  useEffect(() => {
    if (!cfg.enabled || !unlocked) {
      setTimedUnlockSecondsLeft(null);
      return;
    }

    if (cfg.unlockPersistence !== 'lock_2min') {
      sessionStorage.removeItem(STORAGE_LOCK_DEADLINE_KEY);
      setTimedUnlockSecondsLeft(null);
      return;
    }

    let deadline = Number(sessionStorage.getItem(STORAGE_LOCK_DEADLINE_KEY) || 0);
    if (!deadline || Number.isNaN(deadline)) {
      deadline = Date.now() + 600_000;
      sessionStorage.setItem(STORAGE_LOCK_DEADLINE_KEY, String(deadline));
    }

    const syncCountdown = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimedUnlockSecondsLeft(remaining);
      if (remaining <= 0) {
        clearSessionUnlockProof();
        resetVerifyInputs(true);
        setUnlocked(false);
      }
    };

    syncCountdown();
    const id = window.setInterval(syncCountdown, 1000);
    return () => window.clearInterval(id);
  }, [cfg.enabled, cfg.unlockPersistence, unlocked, resetVerifyInputs]);

  const updateCfg = useCallback(
    (patch: Partial<GuardConfig>) => {
      const next: GuardConfig = {
        ...cfg,
        ...patch,
        postalCode:
          patch.postalCode ??
          (draftPostal.replace(/\D/g, '') ||
            extractPostalDigits(postalCode, postalAddress) ||
            cfg.postalCode),
      };
      saveGuardConfig(next, appName);
      setCfg(next);
      if (next.enabled && unlocked) {
        writeSessionUnlockProof(next);
      }
      return next;
    },
    [cfg, draftPostal, postalCode, postalAddress, unlocked, appName]
  );

  const verifyGeoIfRequired = async (): Promise<boolean> => {
    if (!cfg.locationLockEnabled || cfg.homeLat == null || cfg.homeLng == null) {
      return true;
    }
    try {
      const coords = await getCurrentCoordinates();
      const distMeters =
        haversineDistanceKm(coords.lat, coords.lng, cfg.homeLat, cfg.homeLng) * 1000;
      if (distMeters > (cfg.locationRadiusMeters || 2000)) {
        setUnlockError(
          pickLang(
            effectiveLang,
            `أنت خارج النطاق الآمن (${Math.round(distMeters)} م).`,
            `Hors de la zone autorisée (${Math.round(distMeters)} m).`,
            `Outside safe GPS zone (${Math.round(distMeters)} m).`
          )
        );
        return false;
      }
      return true;
    } catch {
      setUnlockError(
        pickLang(
          effectiveLang,
          'يرجى السماح بتحديد الموقع (GPS) لفتح الحارس.',
          'Autorisez le GPS pour déverrouiller.',
          'Allow GPS access to unlock.'
        )
      );
      return false;
    }
  };

  const completeUnlock = (latestCfg: GuardConfig) => {
    if (pendingAction === 'disable_guard') {
      const disabledCfg: GuardConfig = {
        ...latestCfg,
        enabled: false,
        failedAttempts: 0,
        lockoutUntil: 0,
        recoveryRequired: false,
      };
      saveGuardConfig(disabledCfg, appName);
      clearSessionUnlockProof();
      try {
        localStorage.removeItem(STORAGE_MANUAL_LOCK_KEY);
      } catch {
        // ignore
      }
      sessionStorage.removeItem(STORAGE_LOCK_DEADLINE_KEY);
      setCfg(disabledCfg);
      setTampered(false);
      setPendingAction(null);
      setGoogleConfirmedInRecovery(false);
      resetVerifyInputs(false);
      setUnlocked(true);
      setModalOpen(false);
      window.dispatchEvent(new CustomEvent(GUARD_PIN_UPDATED_EVENT));
      return;
    }

    const resetCfg: GuardConfig = {
      ...latestCfg,
      failedAttempts: 0,
      lockoutUntil: 0,
      recoveryRequired: false,
    };
    saveGuardConfig(resetCfg, appName);
    writeSessionUnlockProof(resetCfg);
    try {
      localStorage.removeItem(STORAGE_MANUAL_LOCK_KEY);
    } catch {
      // ignore
    }
    if (resetCfg.unlockPersistence === 'lock_2min') {
      sessionStorage.setItem(STORAGE_LOCK_DEADLINE_KEY, String(Date.now() + 600_000));
    } else {
      sessionStorage.removeItem(STORAGE_LOCK_DEADLINE_KEY);
    }
    setCfg(resetCfg);
    setTampered(false);
    setPendingAction(null);
    setGoogleConfirmedInRecovery(false);
    resetVerifyInputs(false);
    setUnlocked(true);
    setModalOpen(false);
  };

  const expectedPhoneLast3 = (cfg.phone || draftPhone || userPhone || '')
    .replace(/\D/g, '')
    .slice(-3);
  const expectedPostal = (
    cfg.postalCode ||
    draftPostal ||
    extractPostalDigits(postalCode, postalAddress) ||
    ''
  ).replace(/\D/g, '');

  const needPhoneLast3 = cfg.requirePhoneLast3 !== false;
  const needPostalCode = cfg.requirePostalCode !== false;
  const needInstantCode = cfg.requireInstantCode !== false;
  const needPersonalPin = cfg.requirePersonalPin !== false;
  const needSlider = cfg.requireSlider !== false;

  const registerFailedAttempt = (reason: string) => {
    const nextFails = (cfg.failedAttempts ?? 0) + 1;
    const tripped = nextFails >= MAX_FAILED_ATTEMPTS;
    const lockoutUntil = tripped ? Date.now() + LOCKOUT_MS : 0;
    const updated: GuardConfig = {
      ...cfg,
      failedAttempts: tripped ? 0 : nextFails,
      lockoutUntil,
      recoveryRequired: tripped ? true : cfg.recoveryRequired,
    };
    saveGuardConfig(updated, appName);
    setCfg(updated);
    updateSliderProgress(0);
    if (tripped) {
      setGoogleConfirmedInRecovery(false);
      setRecMsg('');
      setRecPinDigits('');
    }
    setUnlockError(
      tripped
        ? pickLang(
            effectiveLang,
            'تدخل حارس الحارس: تم تعطيل الدخول 30 ثانية، وبعدها يجب الدخول بحساب Google وملء الملف الشخصي.',
            'Garde du Garde activé : suspension 30s puis connexion Google et profil requis.',
            'Guard-of-Guard active: 30s cooldown, then Google sign-in & profile required.'
          )
        : `${reason} (${nextFails}/${MAX_FAILED_ATTEMPTS})`
    );
  };

  const handleRecoveryGoogleSignIn = async () => {
    setRecMsg('');
    setRecBusy(true);
    try {
      if (onRequestGoogleSignIn) {
        const res = await onRequestGoogleSignIn();
        if (res?.email) {
          setGoogleVerifiedEmail(res.email);
          if (res.name && !recFullName.trim()) setRecFullName(res.name);
          setGoogleConfirmedInRecovery(true);
          return;
        }
      }
      if (isSignedIn && userEmail) {
        setGoogleVerifiedEmail(userEmail);
        setGoogleConfirmedInRecovery(true);
        return;
      }
      setRecMsg(
        pickLang(
          effectiveLang,
          'تعذر إتمام تسجيل الدخول بحساب Google. حاول مرة أخرى.',
          'Connexion Google non finalisée. Réessayez.',
          'Google sign-in not completed. Please try again.'
        )
      );
    } catch {
      setRecMsg(
        pickLang(
          effectiveLang,
          'حدث خطأ أثناء الدخول بحساب Google.',
          'Erreur lors de la connexion Google.',
          'Error signing in with Google.'
        )
      );
    } finally {
      setRecBusy(false);
    }
  };

  const handleCompleteRecoveryAndReturnToGuard = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecMsg('');
    const effectiveGoogleEmail = (googleVerifiedEmail || userEmail || '').trim();
    if (!googleConfirmedInRecovery && !(isSignedIn && effectiveGoogleEmail)) {
      setRecMsg(
        pickLang(
          effectiveLang,
          'يرجى الدخول بحساب Google أولاً.',
          'Connectez-vous avec Google d’abord.',
          'Please sign in with Google first.'
        )
      );
      return;
    }
    if (!recFullName.trim()) {
      setRecMsg(
        pickLang(
          effectiveLang,
          'أدخل الاسم الكامل في الملف الشخصي.',
          'Entrez votre nom complet.',
          'Enter your full name.'
        )
      );
      return;
    }
    const cleanPhoneDigits = recPhone.replace(/\D/g, '');
    if (cleanPhoneDigits.length < 3) {
      setRecMsg(
        pickLang(
          effectiveLang,
          'أدخل رقم هاتف صحيحاً.',
          'Entrez un numéro de téléphone valide.',
          'Enter a valid phone number.'
        )
      );
      return;
    }
    const cleanPostal = recPostal.replace(/\D/g, '');
    if (cleanPostal.length < 4) {
      setRecMsg(
        pickLang(
          effectiveLang,
          'أدخل الرمز البريدي (4 أرقام على الأقل).',
          'Entrez votre code postal.',
          'Enter your postal code (min 4 digits).'
        )
      );
      return;
    }
    if (!/^\d{4}$/.test(recPinDigits)) {
      setRecMsg(
        pickLang(
          effectiveLang,
          'أدخل الرمز الشخصي الجديد من 4 أرقام.',
          'Entrez votre nouveau code personnel (4 chiffres).',
          'Enter your new 4-digit personal code.'
        )
      );
      return;
    }

    setRecBusy(true);
    try {
      const emailToSave = effectiveGoogleEmail || cfg.pinScopeEmail || 'user@local';
      if (onSaveRecoveryProfile) {
        await onSaveRecoveryProfile({
          fullName: recFullName.trim(),
          phone: recPhone.trim(),
          email: emailToSave,
          postalCode: cleanPostal,
        });
      }
      const saved = await savePersonalPinFromProfile({
        phone: recPhone.trim(),
        email: emailToSave,
        postalAddress: cleanPostal,
        digits4: recPinDigits,
        order: recPinOrder,
      });
      const restoredCfg: GuardConfig = {
        ...saved,
        enabled: true,
        phone: recPhone.trim(),
        postalCode: cleanPostal,
        failedAttempts: 0,
        lockoutUntil: 0,
        recoveryRequired: false,
      };
      saveGuardConfig(restoredCfg, appName);
      setCfg(restoredCfg);
      setDraftPhone(recPhone.trim());
      setDraftPostal(cleanPostal);
      setPinOrder(recPinOrder);
      setTampered(false);
      setGoogleConfirmedInRecovery(false);
      setRecPinDigits('');
      setRecMsg('');
      resetVerifyInputs(true);
    } finally {
      setRecBusy(false);
    }
  };

  const executeFullUnlockVerification = async () => {
    if (checkingUnlock || lockoutSecondsLeft > 0) {
      updateSliderProgress(0);
      return;
    }

    // Seniors mode: easy unlock without repetitive multi-code fatigue (unless tampered/recovery)
    if (cfg.mode === 'seniors' && !tampered && !cfg.recoveryRequired) {
      setCheckingUnlock(true);
      try {
        const geoOk = await verifyGeoIfRequired();
        if (!geoOk) {
          updateSliderProgress(0);
          return;
        }
        completeUnlock({
          ...cfg,
          enabled: true,
          unlockPersistence: cfg.unlockPersistence || 'keep_open',
        });
      } finally {
        setCheckingUnlock(false);
      }
      return;
    }

    // 1. Phone last 3 digits check (when enabled & configured)
    if (needPhoneLast3 && expectedPhoneLast3.length === 3) {
      const cleanLast3 = verifyPhoneLast3.replace(/\D/g, '').slice(-3);
      if (cleanLast3 !== expectedPhoneLast3) {
        updateSliderProgress(0);
        registerFailedAttempt(
          pickLang(
            effectiveLang,
            'آخر 3 أرقام من الهاتف غير صحيحة',
            '3 derniers chiffres du téléphone incorrects',
            'Incorrect last 3 phone digits'
          )
        );
        return;
      }
    }

    // 2. Postal code check (when enabled & configured)
    if (needPostalCode && expectedPostal.length >= 4) {
      const cleanPostal = verifyPostal.replace(/\D/g, '');
      if (cleanPostal !== expectedPostal) {
        updateSliderProgress(0);
        registerFailedAttempt(
          pickLang(effectiveLang, 'الرمز البريدي غير صحيح', 'Code postal incorrect', 'Incorrect postal code')
        );
        return;
      }
    }

    // 3. Live 3-digit instant code check (when enabled)
    if (needInstantCode && verifyInstantInput.trim() !== liveInstantCode) {
      updateSliderProgress(0);
      registerFailedAttempt(
        pickLang(
          effectiveLang,
          'الرمز الفوري المكون من 3 أرقام غير صحيح',
          'Code instantané incorrect',
          'Incorrect 3-digit instant code'
        )
      );
      return;
    }

    // 4. Personal @1234# / #1234@ 4-digit PIN (when enabled)
    let latestCfg = loadGuardConfig();
    if (needPersonalPin) {
      if (hasRegisteredPersonalPin(latestCfg)) {
        if (pinDigits.length !== 4) {
          updateSliderProgress(0);
          setUnlockError(
            pickLang(
              effectiveLang,
              'أدخل 4 أرقام للرمز الشخصي',
              'Saisissez les 4 chiffres du code personnel',
              'Enter your 4-digit personal code'
            )
          );
          return;
        }
        setCheckingUnlock(true);
        setUnlockError('');
        try {
          const ok = await verifyPersonalPin({
            digits4: pinDigits,
            order: pinOrder,
            email: userEmail || latestCfg.pinScopeEmail,
            phone: latestCfg.phone || userPhone,
          });

          if (!ok) {
            registerFailedAttempt(
              pickLang(
                effectiveLang,
                'الرمز الشخصي غير صحيح',
                'Code personnel incorrect',
                'Incorrect personal code'
              )
            );
            return;
          }
        } finally {
          setCheckingUnlock(false);
        }
      } else if (/^\d{4}$/.test(pinDigits)) {
        // Allow first-time activation right from Step 3 if user hadn't set a PIN in Profile yet
        setCheckingUnlock(true);
        try {
          latestCfg = await savePersonalPinFromProfile({
            phone: draftPhone.trim() || userPhone || latestCfg.phone || '000',
            email: userEmail || latestCfg.pinScopeEmail || 'user@local',
            postalAddress: draftPostal.trim() || postalAddress || postalCode,
            digits4: pinDigits,
            order: pinOrder,
          });
        } finally {
          setCheckingUnlock(false);
        }
      } else {
        updateSliderProgress(0);
        setUnlockError(
          pickLang(
            effectiveLang,
            'أدخل 4 أرقام للرمز الشخصي لتفعيل الحارس',
            'Saisissez 4 chiffres pour le code personnel',
            'Enter 4 digits for your personal code'
          )
        );
        return;
      }
    }

    // 5. GPS geofence check if enabled
    setCheckingUnlock(true);
    try {
      const geoOk = await verifyGeoIfRequired();
      if (!geoOk) {
        updateSliderProgress(0);
        return;
      }
      const nextEnabled: GuardConfig = {
        ...latestCfg,
        phone: draftPhone.trim() || latestCfg.phone || userPhone,
        postalCode:
          draftPostal.replace(/\D/g, '') ||
          latestCfg.postalCode ||
          extractPostalDigits(postalCode, postalAddress),
        enabled: true,
      };
      completeUnlock(nextEnabled);
    } finally {
      setCheckingUnlock(false);
    }
  };

  const handleUnlockBiometric = async () => {
    if (!cfg.biometricCredId || checkingUnlock || lockoutSecondsLeft > 0) return;
    setCheckingUnlock(true);
    setUnlockError('');
    try {
      const ok = await verifyBiometricPasskey(cfg.biometricCredId);
      if (!ok) {
        setUnlockError(
          pickLang(effectiveLang, 'لم تنجح البصمة', 'Biométrie non reconnue', 'Biometric verification failed')
        );
        return;
      }
      const geoOk = await verifyGeoIfRequired();
      if (!geoOk) return;
      completeUnlock({ ...cfg, enabled: true });
    } catch {
      setUnlockError(
        pickLang(effectiveLang, 'تعذر التحقق بالبصمة', 'Erreur biométrique', 'Biometric error')
      );
    } finally {
      setCheckingUnlock(false);
    }
  };

  const handleChooseGuardMode = async (mode: GuardMode | 'app_pin') => {
    setSetupMsg(null);
    const cleanPhone = draftPhone.trim() || cfg.phone || userPhone;
    const cleanPostal =
      draftPostal.replace(/\D/g, '') ||
      cfg.postalCode ||
      extractPostalDigits(postalCode, postalAddress);

    if (mode === 'app_pin') {
      if (!hasRegisteredPersonalPin(cfg)) {
        setSetupMsg({
          type: 'err',
          text: pickLang(
            effectiveLang,
            'احفظ أولاً كود التطبيق الشخصي (4 أرقام) من زر «تسجيل الرمز في حسابي» بالأعلى لتفعيل حارس كود التطبيق.',
            'Enregistrez d’abord votre code personnel (4 chiffres) via le bouton ci-dessus pour activer ce mode.',
            'Please save your 4-digit personal code first using the button above to activate this mode.'
          ),
        });
        return;
      }
      const updated = updateCfg({
        mode: 'young',
        enabled: true,
        unlockPersistence: cfg.unlockPersistence || 'lock_2min',
        requirePersonalPin: true,
        requirePostalCode: false,
        requirePhoneLast3: false,
        requireInstantCode: false,
        requireSlider: cfg.requireSlider !== false,
        phone: cleanPhone,
        postalCode: cleanPostal,
      });
      setCfg(updated);
      resetVerifyInputs(true);
      setModalStep('verify');
      return;
    }

    let biometricCredId = cfg.biometricCredId;
    if (mode === 'seniors' && bioSupported && !biometricCredId) {
      setBusyAction(true);
      try {
        biometricCredId = await registerBiometricPasskey(appName);
      } catch {
        // Optional fallback to 1-tap / slider if biometric canceled
      } finally {
        setBusyAction(false);
      }
    }

    // Seniors: permanent open without auto-lock; Young/professionals: sensitive docs -> 10-min timed lock + full codes
    const persistence: UnlockPersistenceMode =
      mode === 'seniors' ? 'keep_open' : 'lock_2min';

    const updated = updateCfg({
      mode,
      enabled: mode === 'seniors' ? true : cfg.enabled,
      unlockPersistence: persistence,
      requirePersonalPin: mode === 'young',
      requirePostalCode: mode === 'young',
      requirePhoneLast3: mode === 'young',
      requireInstantCode: mode === 'young',
      requireSlider: true,
      phone: cleanPhone,
      postalCode: cleanPostal,
      biometricCredId,
    });
    setCfg(updated);

    if (mode === 'seniors') {
      const saved = loadSavedPattern();
      setPatternSettingMode(!saved);
      setPendingAction(null);
      resetVerifyInputs(true);
      setModalStep('verify');
      return;
    }

    resetVerifyInputs(true);
    setModalStep('verify');
  };

  const handleToggleGpsFence = async () => {
    if (cfg.locationLockEnabled) {
      updateCfg({ locationLockEnabled: false });
      return;
    }
    setBusyAction(true);
    setSetupMsg(null);
    try {
      const coords = await getCurrentCoordinates();
      updateCfg({
        locationLockEnabled: true,
        homeLat: coords.lat,
        homeLng: coords.lng,
        locationRadiusMeters: cfg.locationRadiusMeters || 2000,
      });
      setSetupMsg({
        type: 'ok',
        text: pickLang(
          effectiveLang,
          'تم تثبيت نطاق GPS الآمن بنجاح',
          'Zone GPS sûre enregistrée',
          'Safe GPS zone saved'
        ),
      });
    } catch {
      setSetupMsg({
        type: 'err',
        text: pickLang(
          effectiveLang,
          'اسمح بالوصول إلى GPS لتثبيت النطاق الآمن',
          'Autorisez l’accès GPS pour fixer la zone sûre',
          'Allow GPS access to set the safe zone'
        ),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleEnabledDock = () => {
    if (cfg.enabled) {
      setPendingAction('disable_guard');
      setPatternSettingMode(false);
      setUnlockError('');
      resetVerifyInputs(true);
      setModalStep('verify');
      setModalOpen(true);
      return;
    }
    setSetupMsg({
      type: 'ok',
      text: pickLang(
        effectiveLang,
        'الحارس معطّل حالياً. اضغط «تفعيل الحارس» لإعادة تشغيله.',
        'La garde est actuellement désactivée. Cliquez sur « Activer la garde » pour la réactiver.',
        'Guard is currently disabled. Tap "Activate guard" to turn it back on.'
      ),
    });
    setModalStep('prompt');
    setModalOpen(true);
  };

  // Measure exact travel distance of the slider track (trackWidth - 12px padding - 56px handle)
  const measureSliderMaxTravel = useCallback(() => {
    const track = sliderTrackRef.current;
    if (!track) return sliderMaxTravelRef.current;
    const width = track.getBoundingClientRect().width;
    const nextMax = Math.max(width - 68, 60);
    sliderMaxTravelRef.current = nextMax;
    setSliderMaxTravel(nextMax);
    return nextMax;
  }, []);

  useEffect(() => {
    const track = sliderTrackRef.current;
    if (!track) return;
    measureSliderMaxTravel();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      measureSliderMaxTravel();
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [measureSliderMaxTravel, modalOpen, modalStep, unlocked, tampered, lockoutSecondsLeft, needSlider]);

  const executeFullUnlockRef = useRef(executeFullUnlockVerification);
  executeFullUnlockRef.current = executeFullUnlockVerification;

  const finishSliderDrag = useCallback(() => {
    if (!isDraggingSliderRef.current) return;
    isDraggingSliderRef.current = false;
    setIsDraggingSlider(false);
    if (sliderProgressRef.current >= 0.72) {
      updateSliderProgress(1);
      void executeFullUnlockRef.current();
    } else {
      updateSliderProgress(0);
    }
  }, [updateSliderProgress]);

  useEffect(() => {
    if (!isDraggingSlider) return;
    const onWindowPointerMove = (e: PointerEvent) => {
      if (!isDraggingSliderRef.current) return;
      const maxTravel = sliderMaxTravelRef.current;
      const delta = Math.max(0, e.clientX - sliderStartXRef.current);
      updateSliderProgress(delta / maxTravel);
    };
    const onWindowPointerUp = () => {
      finishSliderDrag();
    };
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    };
  }, [isDraggingSlider, finishSliderDrag, updateSliderProgress]);

  // Pointer drag handlers for the Yellow Triangle Slide-to-Unlock track
  const handleSliderPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (checkingUnlock || lockoutSecondsLeft > 0) return;
    e.preventDefault();
    const maxTravel = measureSliderMaxTravel();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Fallback window listeners handle drag if pointer capture is unavailable
    }
    sliderStartXRef.current = e.clientX - sliderProgressRef.current * maxTravel;
    isDraggingSliderRef.current = true;
    setIsDraggingSlider(true);
    setUnlockError('');
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isDraggingSliderRef.current) return;
    const maxTravel = sliderMaxTravelRef.current;
    const delta = Math.max(0, e.clientX - sliderStartXRef.current);
    updateSliderProgress(delta / maxTravel);
  };

  const handleSliderPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    finishSliderDrag();
  };

  const handleSliderPointerCancel = () => {
    if (!isDraggingSliderRef.current) return;
    isDraggingSliderRef.current = false;
    setIsDraggingSlider(false);
    updateSliderProgress(0);
  };

  const isSeniors = cfg.mode === 'seniors';
  const isLockedGate = !gateSuspended && cfg.enabled && (!unlocked || tampered);

  const renderHeaderBadge = (showBack: boolean, onBack?: () => void, showClose?: boolean) => (
    <div className="mb-4 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2.5">
        {showBack && onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={pickLang(effectiveLang, 'رجوع', 'Retour', 'Back')}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 transition-colors hover:bg-slate-200"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#059669] text-white shadow-sm">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold leading-tight text-slate-900">
            {copy.title}
          </h2>
          <p className="text-xs font-medium text-slate-500">
            {copy.optional} · {cfg.enabled ? copy.active : copy.inactive}
          </p>
        </div>
      </div>

      {showClose && (
        <button
          type="button"
          onClick={() => {
            setPendingAction(null);
            setModalOpen(false);
          }}
          aria-label={pickLang(effectiveLang, 'إغلاق', 'Fermer', 'Close')}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition-colors hover:bg-slate-200"
        >
          <X className="h-5 w-5" />
        </button>
      )}
    </div>
  );

  // Dark interactive verification card (matches Screenshot 3)
  const renderDarkVerifyCard = () => {
    const activeSymStart = pinOrder === 'at_hash' ? '@' : '#';
    const activeSymEnd = pinOrder === 'at_hash' ? '#' : '@';

    // Guard-of-the-Guard Recovery Stage (after 30s cooldown expires): Google Sign-In Gate -> Profile Fill -> Back to Phone Guard
    if (lockoutSecondsLeft === 0 && cfg.recoveryRequired) {
      const googleOk = googleConfirmedInRecovery;
      if (!googleOk) {
        return (
          <div className="space-y-4 rounded-3xl bg-gradient-to-b from-[#0b1224] via-[#10182f] to-[#0b1224] p-5 text-center shadow-xl">
            <div className="rounded-3xl bg-white p-6 text-slate-900 shadow-lg">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-extrabold leading-snug text-slate-900">
                {pickLang(
                  effectiveLang,
                  'تسجيل الدخول إجباري للوصول إلى التطبيق',
                  'Connexion obligatoire pour accéder à l’application',
                  'Mandatory sign-in required to access the app'
                )}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                {pickLang(
                  effectiveLang,
                  'تدخل حارس الحارس بعد أخطاء متكررة. سجّل دخولك بحساب Google ثم أكمل ملفك الشخصي لإعادة فتح حارس الهاتف.',
                  'Le Garde du Garde demande une reconnexion Google puis la mise à jour du profil avant de revenir au Garde du téléphone.',
                  'Guard-of-Guard intervened after repeated failed attempts. Sign in with Google and complete your profile to return to Phone Guard.'
                )}
              </p>

              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-semibold text-slate-700">
                <Lock className="h-3.5 w-3.5 text-indigo-600" />
                <span>
                  {pickLang(effectiveLang, 'فضاء محمي', 'Espace sécurisé', 'Secured space')}
                </span>
              </div>

              {recMsg && (
                <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {recMsg}
                </p>
              )}

              <button
                type="button"
                disabled={recBusy}
                onClick={() => void handleRecoveryGoogleSignIn()}
                className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl bg-slate-950 px-4 text-sm font-bold text-white shadow-md transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs font-black text-slate-900">
                  G
                </span>
                <span>
                  {pickLang(
                    effectiveLang,
                    'المتابعة باستخدام Google',
                    'Continuer avec Google',
                    'Continue with Google'
                  )}
                </span>
              </button>
            </div>
          </div>
        );
      }

      return (
        <form
          onSubmit={handleCompleteRecoveryAndReturnToGuard}
          className="space-y-3.5 rounded-3xl bg-[#0d1829] p-4 text-white shadow-xl sm:p-5"
        >
          <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/40 bg-emerald-950/35 p-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div className="text-xs">
              <p className="font-extrabold text-emerald-200">
                {pickLang(
                  effectiveLang,
                  `تم التحقق بحساب Google: ${googleVerifiedEmail || userEmail}`,
                  `Google vérifié : ${googleVerifiedEmail || userEmail}`,
                  `Google verified: ${googleVerifiedEmail || userEmail}`
                )}
              </p>
              <p className="mt-0.5 text-slate-300">
                {pickLang(
                  effectiveLang,
                  'املأ بيانات الملف الشخصي والرمز الشخصي للعودة إلى حارس الهاتف:',
                  'Complétez votre profil et code personnel pour revenir au Garde du téléphone :',
                  'Fill in your profile and personal code to return to Phone Guard:'
                )}
              </p>
            </div>
          </div>

          {/* Step 2: Profile Form + Personal Code */}
          <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-[#07101f] p-3">
            <p className="text-[11px] font-bold text-slate-300">
              {pickLang(
                effectiveLang,
                '2. ملء الملف الشخصي والرمز الشخصي',
                '2. Compléter le profil et le code personnel',
                '2. Complete profile and personal code'
              )}
            </p>

            <input
              type="text"
              value={recFullName}
              onChange={(e) => setRecFullName(e.target.value)}
              placeholder={pickLang(effectiveLang, 'الاسم الكامل', 'Nom complet', 'Full name')}
              className="min-h-[42px] w-full rounded-xl border border-slate-800 bg-[#0d1829] px-3 text-xs font-semibold text-white placeholder:text-slate-500 outline-none focus:border-emerald-500"
            />

            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                dir="ltr"
                value={recPhone}
                onChange={(e) => setRecPhone(e.target.value)}
                placeholder={pickLang(effectiveLang, 'رقم الهاتف', 'Téléphone', 'Phone')}
                className="font-mono-nums min-h-[42px] w-full rounded-xl border border-slate-800 bg-[#0d1829] px-3 text-xs font-semibold text-white placeholder:text-slate-500 outline-none focus:border-emerald-500"
              />
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                maxLength={6}
                value={recPostal}
                onChange={(e) => setRecPostal(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={pickLang(effectiveLang, 'الرمز البريدي', 'Code postal', 'Postal code')}
                className="font-mono-nums min-h-[42px] w-full rounded-xl border border-slate-800 bg-[#0d1829] px-3 text-xs font-semibold text-white placeholder:text-slate-500 outline-none focus:border-emerald-500"
              />
            </div>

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
                  onClick={() => setRecPinOrder(ord.id)}
                  className={`min-h-[36px] rounded-xl text-xs font-extrabold tracking-widest ${
                    recPinOrder === ord.id
                      ? 'bg-[#059669] text-white'
                      : 'border border-slate-800 bg-[#0d1829] text-slate-300'
                  }`}
                >
                  {ord.label}
                </button>
              ))}
            </div>

            <div
              dir="ltr"
              className="flex items-stretch overflow-hidden rounded-xl border border-slate-800 bg-[#0d1829]"
            >
              <div className="flex w-10 shrink-0 items-center justify-center border-r border-slate-800 text-sm font-black text-amber-400">
                {recPinOrder === 'at_hash' ? '@' : '#'}
              </div>
              <input
                type={showRecPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                value={recPinDigits}
                onChange={(e) => setRecPinDigits(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder={pickLang(effectiveLang, '4 أرقام', '4 chiffres', '4 digits')}
                className="font-mono-nums min-h-[42px] min-w-0 flex-1 bg-transparent px-3 text-center text-sm font-bold text-white placeholder:text-slate-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowRecPin((v) => !v)}
                className="flex w-10 shrink-0 items-center justify-center text-slate-400 hover:text-white"
              >
                {showRecPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <div className="flex w-10 shrink-0 items-center justify-center border-l border-slate-800 text-sm font-black text-amber-400">
                {recPinOrder === 'at_hash' ? '#' : '@'}
              </div>
            </div>
          </div>

          {recMsg && (
            <p className="rounded-xl border border-rose-500/40 bg-rose-950/75 px-3 py-2 text-center text-xs font-semibold text-rose-200">
              {recMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={recBusy}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#059669] px-4 text-xs font-extrabold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {pickLang(
                effectiveLang,
                'حفظ الملف والعودة لإدخال حارس الهاتف',
                'Enregistrer et revenir au Garde du téléphone',
                'Save profile and return to Phone Guard'
              )}
            </span>
          </button>
        </form>
      );
    }

    return (
      <div className="space-y-3.5 rounded-3xl bg-[#0d1829] p-4 text-white shadow-xl sm:p-5">
        {tampered && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/70 px-3 py-2 text-xs font-semibold text-rose-200">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              {pickLang(
                effectiveLang,
                'تم رصد تعديل يدوي في إعدادات الحارس. أعد التحقق لفتح القفل.',
                'Modification détectée. Vérifiez vos codes pour déverrouiller.',
                'Manual change detected. Re-verify your codes to unlock.'
              )}
            </span>
          </div>
        )}

        {/* Confirmation banner when disabling the guard from app screen / dock */}
        {pendingAction === 'disable_guard' && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-950/70 p-3 text-xs font-bold text-amber-200">
            <ShieldAlert className="h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <p className="font-extrabold text-amber-100">
                {pickLang(
                  effectiveLang,
                  'تأكيد تعطيل الحارس',
                  'Confirmation de désactivation',
                  'Confirm Guard Deactivation'
                )}
              </p>
              <p className="text-[11px] font-medium text-amber-300">
                {isSeniors
                  ? pickLang(
                      effectiveLang,
                      'ارسم نمط القفل (Schéma) الحالي لتأكيد تعطيل الحارس.',
                      'Dessinez votre schéma pour désactiver la garde.',
                      'Draw your pattern to disable guard.'
                    )
                  : pickLang(
                      effectiveLang,
                      'أدخل الكود المستخدم حالياً لتأكيد تعطيل الحارس.',
                      'Entrez votre code pour désactiver la garde.',
                      'Enter your active code to disable guard.'
                    )}
              </p>
            </div>
          </div>
        )}

        {/* Inline Crimson Lockout Banner */}
        {lockoutSecondsLeft > 0 && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-950/75 px-3.5 py-2.5 text-xs font-bold text-rose-100">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-300" />
            <span>
              {pickLang(
                effectiveLang,
                `محاولات كثيرة خاطئة: تعطيل أمني لمدة ${lockoutSecondsLeft} ثانية.`,
                `Trop de tentatives : verrouillage de sécurité pendant ${lockoutSecondsLeft}s.`,
                `Too many attempts: security lock for ${lockoutSecondsLeft}s.`
              )}
            </span>
          </div>
        )}

        {isSeniors ? (
          /* Schéma de verrouillage (3x3 Pattern Lock Mode) */
          <div className="space-y-4">
            <PatternLockPad
              mode={patternSettingMode && pendingAction !== 'disable_guard' ? 'set' : 'verify'}
              lang={effectiveLang}
              savedPattern={loadSavedPattern()}
              error={unlockError}
              onClearError={() => setUnlockError('')}
              onComplete={async (patternStr) => {
                if (lockoutSecondsLeft > 0) return;
                if (patternSettingMode && pendingAction !== 'disable_guard') {
                  saveGuardPattern(patternStr);
                  setPatternSettingMode(false);
                  setUnlockError('');
                  completeUnlock({ ...cfg, enabled: true });
                  return;
                }
                const ok = verifyGuardPattern(patternStr);
                if (ok) {
                  const geoOk = await verifyGeoIfRequired();
                  if (!geoOk) return;
                  setUnlockError('');
                  completeUnlock({ ...cfg, enabled: true });
                } else {
                  registerFailedAttempt(
                    pickLang(
                      effectiveLang,
                      'نمط القفل غير صحيح. حاول مجدداً.',
                      'Schéma incorrect. Réessayez.',
                      'Incorrect pattern. Try again.'
                    )
                  );
                }
              }}
            />

            <div className="flex flex-col gap-2 pt-1">
              {pendingAction !== 'disable_guard' && (
                <button
                  type="button"
                  onClick={() => {
                    setPatternSettingMode((prev) => !prev);
                    setUnlockError('');
                  }}
                  className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/60 text-xs font-semibold text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
                >
                  <Grid3x3 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>
                    {patternSettingMode
                      ? pickLang(effectiveLang, 'إلغاء تغيير النمط', 'Annuler la modification', 'Cancel pattern change')
                      : pickLang(effectiveLang, 'تغيير نمط القفل الآن', 'Modifier le schéma', 'Change pattern')}
                  </span>
                </button>
              )}

              {cfg.biometricCredId && (
                <button
                  type="button"
                  disabled={checkingUnlock || lockoutSecondsLeft > 0}
                  onClick={handleUnlockBiometric}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/60 font-bold text-emerald-200 transition-colors hover:bg-emerald-900/70 disabled:opacity-50"
                >
                  <Fingerprint className="h-4 w-4 text-emerald-400" />
                  <span>
                    {pickLang(
                      effectiveLang,
                      'فتح سريع بالبصمة',
                      'Déverrouillage rapide par empreinte',
                      'Quick biometric unlock'
                    )}
                  </span>
                </button>
              )}

              {/* Persistence choice after unlock */}
              <div className="mt-1 space-y-1.5">
                <span className="block text-[11px] font-semibold text-slate-300">
                  {copy.afterUnlock}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => updateCfg({ unlockPersistence: 'keep_open' })}
                    className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors ${
                      cfg.unlockPersistence !== 'lock_2min'
                        ? 'bg-[#059669] text-white'
                        : 'border border-slate-800 bg-[#07101f] text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <LockOpen className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{copy.keepOpen}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateCfg({ unlockPersistence: 'lock_2min' })}
                    className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold transition-colors ${
                      cfg.unlockPersistence === 'lock_2min'
                        ? 'bg-[#059669] text-white'
                        : 'border border-slate-800 bg-[#07101f] text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <Timer className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{copy.lock2min}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Standard Young / App Code Mode Inputs */
          <>
            {/* Row 1: 3 last phone digits + Postal Code (individually optional) */}
            {(needPhoneLast3 || needPostalCode) && (
              <div className={`grid items-end gap-3 ${needPhoneLast3 && needPostalCode ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {needPhoneLast3 && (
                  <div>
                    <label className="mb-1.5 block text-[11px] font-semibold leading-snug text-slate-300">
                      {copy.last3Phone}
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={3}
                      dir="ltr"
                      value={verifyPhoneLast3}
                      onChange={(e) =>
                        setVerifyPhoneLast3(e.target.value.replace(/\D/g, '').slice(0, 3))
                      }
                      placeholder={expectedPhoneLast3.length === 3 ? '• • •' : '—'}
                      className="font-mono-nums min-h-[46px] w-full rounded-xl border border-slate-800 bg-[#07101f] px-3 text-center text-base font-bold tracking-[0.35em] text-white placeholder:text-slate-500 outline-none focus:border-emerald-500"
                    />
                  </div>
                )}

                {needPostalCode && (
                  <div>
                    <label className="mb-1.5 block text-[11px] font-semibold leading-snug text-slate-300">
                      {copy.postalLabel}
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      dir="ltr"
                      value={verifyPostal}
                      onChange={(e) =>
                        setVerifyPostal(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder={expectedPostal.length >= 4 ? '• • • • •' : '—'}
                      className="font-mono-nums min-h-[46px] w-full rounded-xl border border-slate-800 bg-[#07101f] px-3 text-center text-base font-bold tracking-[0.28em] text-white placeholder:text-slate-500 outline-none focus:border-emerald-500"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Row 2: Live rotating 3-digit instant code + Entry box (optional) */}
            {needInstantCode && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-slate-300">
                    {copy.instantCode}
                  </span>
                  <div
                    dir="ltr"
                    className="flex min-h-[46px] items-center justify-between rounded-xl border border-slate-800 bg-[#07101f] px-3"
                  >
                    <span className="font-mono-nums text-base font-extrabold tracking-[0.22em] text-emerald-400">
                      {liveInstantCode}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-400 tabular-nums">
                      <Hourglass className="h-3.5 w-3.5" />
                      <span>{instantSecondsLeft}s</span>
                    </span>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold text-slate-300">
                    {copy.instantCode}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={3}
                    dir="ltr"
                    value={verifyInstantInput}
                    onChange={(e) =>
                      setVerifyInstantInput(e.target.value.replace(/\D/g, '').slice(0, 3))
                    }
                    placeholder="• • •"
                    className="font-mono-nums min-h-[46px] w-full rounded-xl border border-slate-800 bg-[#07101f] px-3 text-center text-base font-bold tracking-[0.35em] text-white placeholder:text-slate-500 outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            {/* Row 3: Personal PIN (@••••# / #••••@) with eye toggle (optional) */}
            {needPersonalPin && (
              <div className="space-y-2">
                <span className="block text-[11px] font-semibold text-slate-300">
                  {copy.personalCodeVerify}
                </span>

                <div dir="ltr" className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      { id: 'at_hash' as PinSymbolOrder, label: '@  • • • •  #' },
                      { id: 'hash_at' as PinSymbolOrder, label: '#  • • • •  @' },
                    ] as const
                  ).map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setPinOrder(ord.id)}
                      className={`min-h-[42px] rounded-xl text-xs font-extrabold tracking-widest transition-colors ${
                        pinOrder === ord.id
                          ? 'bg-[#059669] text-white shadow-sm'
                          : 'border border-slate-800 bg-[#07101f] text-slate-300 hover:bg-slate-900'
                      }`}
                    >
                      {ord.label}
                    </button>
                  ))}
                </div>

                <div
                  dir="ltr"
                  className="flex items-stretch overflow-hidden rounded-xl border border-slate-800 bg-[#07101f]"
                >
                  <div className="flex w-11 shrink-0 items-center justify-center border-r border-slate-800 text-base font-black text-amber-400">
                    {activeSymStart}
                  </div>
                  <input
                    type={showVerifyPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={4}
                    value={pinDigits}
                    onChange={(e) => setPinDigits(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="• • • •"
                    className="font-mono-nums min-h-[46px] min-w-0 flex-1 bg-transparent px-3 text-center text-base font-bold tracking-[0.45em] text-white placeholder:text-slate-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowVerifyPin((prev) => !prev)}
                    aria-label={
                      showVerifyPin
                        ? pickLang(effectiveLang, 'إخفاء الرمز', 'Masquer', 'Hide')
                        : pickLang(effectiveLang, 'إظهار الرمز', 'Afficher', 'Show')
                    }
                    className="flex w-10 shrink-0 items-center justify-center text-slate-400 hover:text-white"
                  >
                    {showVerifyPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                  <div className="flex w-11 shrink-0 items-center justify-center border-l border-slate-800 text-base font-black text-amber-400">
                    {activeSymEnd}
                  </div>
                </div>
              </div>
            )}

            {/* Helpful notice when all 4 code checks are turned off */}
            {!needPhoneLast3 && !needPostalCode && !needInstantCode && !needPersonalPin && (
              <div className="rounded-xl border border-slate-800 bg-[#07101f] px-3 py-2.5 text-center text-xs font-medium text-slate-300">
                {pickLang(
                  effectiveLang,
                  'جميع الكودات اختيارياً معطّلة حالياً — افتح التطبيق مباشرة.',
                  'Tous les codes sont désactivés — déverrouillez directement.',
                  'All code checks are currently turned off — unlock directly.'
                )}
              </div>
            )}

            {/* Row 4: Persistence choice after unlock */}
            <div className="space-y-2">
              <span className="block text-[11px] font-semibold text-slate-300">
                {copy.afterUnlock}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => updateCfg({ unlockPersistence: 'keep_open' })}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition-colors ${
                    cfg.unlockPersistence !== 'lock_2min'
                      ? 'bg-[#059669] text-white'
                      : 'border border-slate-800 bg-[#07101f] text-slate-300 hover:bg-slate-900'
                  }`}
                >
                  <LockOpen className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{copy.keepOpen}</span>
                </button>

                <button
                  type="button"
                  onClick={() => updateCfg({ unlockPersistence: 'lock_2min' })}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition-colors ${
                    cfg.unlockPersistence === 'lock_2min'
                      ? 'bg-[#059669] text-white'
                      : 'border border-slate-800 bg-[#07101f] text-slate-300 hover:bg-slate-900'
                  }`}
                >
                  <Timer className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{copy.lock2min}</span>
                </button>
              </div>
            </div>

            {/* Row 5: Yellow Triangle Slide-to-Unlock Bar (or Direct Unlock Button when slider disabled) */}
            {needSlider ? (
              <div
                ref={sliderTrackRef}
                dir="ltr"
                className={`relative flex h-[62px] w-full items-center overflow-hidden rounded-2xl border border-emerald-700/70 bg-[#07101f] p-1.5 select-none touch-none ${
                  lockoutSecondsLeft > 0 ? 'opacity-50' : ''
                }`}
              >
                {/* Emerald trail following the yellow triangle from left to right */}
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-600/40 via-emerald-500/20 to-amber-400/20"
                  style={{
                    width: `${Math.round(sliderProgress * sliderMaxTravel + 62)}px`,
                  }}
                />

                {/* Center instruction label positioned absolutely so it never displaces the left handle */}
                <div
                  className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 px-16 text-xs font-bold text-slate-100 transition-opacity duration-150 ${
                    sliderProgress > 0.2 ? 'opacity-45' : 'opacity-100'
                  }`}
                >
                  <span className="truncate">
                    {checkingUnlock
                      ? pickLang(effectiveLang, 'جاري التحقق...', 'Vérification...', 'Verifying...')
                      : copy.slideTriangle}
                  </span>
                  <ChevronsRight className="h-4 w-4 shrink-0 text-emerald-400" />
                </div>

                {/* Right dashed triangle target slot matching handle footprint */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute top-1.5 right-1.5 flex h-12 w-14 items-center justify-center rounded-xl border border-dashed transition-all duration-150 ${
                    sliderProgress >= 0.72
                      ? 'scale-105 border-amber-400 bg-amber-400/20 text-amber-300'
                      : 'border-slate-600/80 bg-slate-900/35 text-slate-500'
                  }`}
                >
                  <svg viewBox="0 0 36 36" className="h-7 w-7">
                    <polygon
                      points="8,6 30,18 8,30"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeDasharray="3.5 3"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                {/* Draggable Yellow Square Handle with Black Solid Triangle */}
                <button
                  type="button"
                  disabled={checkingUnlock || lockoutSecondsLeft > 0}
                  aria-label={copy.slideTriangle}
                  onPointerDown={handleSliderPointerDown}
                  onPointerMove={handleSliderPointerMove}
                  onPointerUp={handleSliderPointerUp}
                  onPointerCancel={handleSliderPointerCancel}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'ArrowRight') {
                      e.preventDefault();
                      updateSliderProgress(1);
                      void executeFullUnlockVerification();
                    }
                  }}
                  style={{
                    transform: `translate3d(${sliderProgress * sliderMaxTravel}px, 0, 0)`,
                  }}
                  className={`relative z-20 flex h-12 w-14 shrink-0 touch-none select-none cursor-grab items-center justify-center rounded-xl bg-amber-400 text-slate-950 shadow-lg active:cursor-grabbing disabled:opacity-50 ${
                    isDraggingSlider
                      ? 'transition-none scale-[1.03]'
                      : 'transition-transform duration-150 ease-out'
                  }`}
                >
                  <Play className="h-6 w-6 fill-slate-950 text-slate-950" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={checkingUnlock || lockoutSecondsLeft > 0}
                onClick={() => void executeFullUnlockVerification()}
                className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#059669] px-4 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-50"
              >
                <LockOpen className="h-5 w-5 shrink-0" />
                <span>
                  {checkingUnlock
                    ? pickLang(effectiveLang, 'جاري التحقق...', 'Vérification...', 'Verifying...')
                    : pickLang(effectiveLang, 'فتح القفل', 'Déverrouiller', 'Unlock')}
                </span>
              </button>
            )}

            {/* Biometric quick-unlock button when registered */}
            {cfg.biometricCredId && (
              <button
                type="button"
                disabled={checkingUnlock || lockoutSecondsLeft > 0}
                onClick={handleUnlockBiometric}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-950/60 text-xs font-bold text-emerald-200 transition-colors hover:bg-emerald-900/70 disabled:opacity-50"
              >
                <Fingerprint className="h-5 w-5 text-emerald-400" />
                <span>
                  {pickLang(
                    effectiveLang,
                    'فتح سريع بالبصمة',
                    'Déverrouillage rapide par empreinte',
                    'Quick biometric unlock'
                  )}
                </span>
              </button>
            )}
          </>
        )}

        {unlockError && (
          <p className="rounded-xl border border-rose-500/40 bg-rose-950/75 px-3 py-2 text-center text-xs font-semibold text-rose-200">
            {unlockError}
          </p>
        )}
      </div>
    );
  };

  // Preserve exact scroll position & keep active files/work alive when locked
  useEffect(() => {
    if (!isLockedGate) {
      if (wasLockedGateRef.current) {
        wasLockedGateRef.current = false;
        const targetY = lastUnlockedScrollYRef.current;
        window.requestAnimationFrame(() => {
          window.scrollTo(0, targetY);
        });
      }
      const onScroll = () => {
        lastUnlockedScrollYRef.current = window.scrollY;
      };
      lastUnlockedScrollYRef.current = window.scrollY;
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => window.removeEventListener('scroll', onScroll);
    }
    wasLockedGateRef.current = true;
    return undefined;
  }, [isLockedGate]);

  return (
    <>
      {/* Keep children continuously mounted so locking never deletes, closes, or resets active files/work */}
      <div aria-hidden={isLockedGate} className={isLockedGate ? 'hidden' : undefined}>
        {children}
      </div>

      {/* Locked screen gate overlay: white rounded card wrapper + dark verification panel */}
      {isLockedGate && (
        <div
          dir={effectiveLang === 'ar' ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center overflow-y-auto bg-slate-950/95 p-4 py-6"
        >
          <div className="my-auto w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl">
            {onSelectLanguage && (
              <div className="mb-3 flex justify-end">
                <LanguageDualSelector
                  lang={effectiveLang}
                  onSelectLanguage={onSelectLanguage}
                  compact
                />
              </div>
            )}
            {renderHeaderBadge(false, undefined, false)}
            {renderDarkVerifyCard()}
          </div>
        </div>
      )}

      {/* Floating Smart Guard Dock: Minimized single box on the left OR Expanded compact 4-box bar */}
      {!isLockedGate &&
        !hideBottomDock &&
        (() => {
          const isTimedMode = cfg.enabled && unlocked && cfg.unlockPersistence === 'lock_2min';
          const isKeepOpenMode = cfg.enabled && unlocked && cfg.unlockPersistence !== 'lock_2min';
          const isSeniorMode = cfg.enabled && cfg.mode === 'seniors';
          const isAppCodeOnly =
            cfg.enabled &&
            cfg.mode !== 'seniors' &&
            cfg.requirePersonalPin !== false &&
            cfg.requirePostalCode === false &&
            cfg.requirePhoneLast3 === false &&
            cfg.requireInstantCode === false &&
            cfg.requireSlider === false;
          const secs = timedUnlockSecondsLeft ?? 600;
          const mm = Math.floor(secs / 60);
          const ss = String(secs % 60).padStart(2, '0');
          const timedClock = `${mm}:${ss}`;

          const activeModeLabel = !cfg.enabled
            ? pickLang(effectiveLang, 'معطّل', 'Désactivé', 'Disabled')
            : isSeniorMode
              ? pickLang(effectiveLang, 'نمط القفل', 'Schéma', 'Pattern')
              : isAppCodeOnly
                ? pickLang(effectiveLang, 'كود التطبيق', 'Code App', 'App Code')
                : pickLang(effectiveLang, 'مود جينيور', 'Mode Junior', 'Junior Mode');

          const statusTop = !cfg.enabled
            ? pickLang(effectiveLang, 'معطّل', 'Désactivé', 'Disabled')
            : !unlocked
              ? pickLang(effectiveLang, 'مقفل', 'Verrouillé', 'Locked')
              : activeModeLabel;

          const statusBottom = !cfg.enabled
            ? pickLang(effectiveLang, 'حالة الحارس', 'État garde', 'Guard status')
            : !unlocked
              ? activeModeLabel
              : isTimedMode
                ? pickLang(effectiveLang, `زمني ${timedClock}`, `Temp. ${timedClock}`, `Timed ${timedClock}`)
                : pickLang(effectiveLang, 'دائم', 'Illimité', 'Unlimited');

          const statusIconColor = !cfg.enabled
            ? 'text-slate-300'
            : isTimedMode
              ? 'text-sky-400'
              : isKeepOpenMode
                ? 'text-emerald-400'
                : 'text-amber-400';

          const statusDotColor = !cfg.enabled
            ? 'bg-slate-400'
            : isTimedMode
              ? 'bg-sky-400'
              : isKeepOpenMode
                ? 'bg-emerald-400'
                : 'bg-amber-400';

          const ModeIcon = !cfg.enabled
            ? ShieldOff
            : isSeniorMode
              ? Grid3x3
              : isAppCodeOnly
                ? KeyRound
                : ShieldCheck;

          if (dockMinimized) {
            return (
              <div
                dir="ltr"
                className="pointer-events-none fixed bottom-[70px] left-2.5 z-30 flex justify-start lg:bottom-4 lg:left-4"
              >
                <button
                  type="button"
                  onClick={() => setDockMinimizedPersisted(false)}
                  aria-label={pickLang(
                    effectiveLang,
                    `إظهار شريط الحارس (${activeModeLabel})`,
                    `Afficher la garde (${activeModeLabel})`,
                    `Show guard bar (${activeModeLabel})`
                  )}
                  className="pointer-events-auto flex min-h-[48px] items-center gap-2 rounded-2xl border border-slate-700/80 bg-[#0d1829]/95 px-3 py-1.5 text-white shadow-xl backdrop-blur-xs transition-transform hover:bg-slate-800 active:scale-95"
                >
                  <div className="relative flex shrink-0 items-center justify-center">
                    <ModeIcon className={`h-4 w-4 ${statusIconColor}`} />
                    <span
                      className={`absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#0d1829] ${statusDotColor}`}
                    />
                  </div>

                  <div
                    dir={effectiveLang === 'ar' ? 'rtl' : 'ltr'}
                    className="flex flex-col items-start leading-tight"
                  >
                    <span className="text-[10.5px] font-bold">
                      {activeModeLabel}
                    </span>
                    <span className="tabular-nums text-[9.5px] font-medium text-slate-300">
                      {!cfg.enabled
                        ? pickLang(effectiveLang, 'إظهار', 'Afficher', 'Expand')
                        : isTimedMode
                          ? pickLang(effectiveLang, `زمني ${timedClock}`, `Temp. ${timedClock}`, `Timed ${timedClock}`)
                          : pickLang(effectiveLang, 'دائم · إظهار', 'Illimité · Ouvrir', 'Open · Expand')}
                    </span>
                  </div>

                  <Maximize2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                </button>
              </div>
            );
          }

          return (
            <div
              dir="ltr"
              className="pointer-events-none fixed right-2.5 bottom-[68px] left-2.5 z-30 mx-auto flex max-w-lg items-stretch gap-1.5 lg:bottom-4"
            >
              {/* Left-side Minimize button anchored in the same position as the collapsed pill */}
              <button
                type="button"
                onClick={() => setDockMinimizedPersisted(true)}
                aria-label={pickLang(
                  effectiveLang,
                  'تصغير شريط الحارس',
                  'Réduire la barre de garde',
                  'Minimize guard bar'
                )}
                className="pointer-events-auto flex w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl border border-slate-700/80 bg-[#0d1829]/95 px-1 py-1.5 text-slate-300 shadow-xl transition-colors hover:bg-slate-800 hover:text-white active:scale-95"
              >
                <Minimize2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="text-[9px] font-bold leading-none">
                  {pickLang(effectiveLang, 'تصغير', 'Réduire', 'Hide')}
                </span>
              </button>

              {/* Compact 4-box Guard Dock */}
              <div
                dir={effectiveLang === 'ar' ? 'rtl' : 'ltr'}
                className="pointer-events-auto grid flex-1 grid-cols-4 overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0d1829] shadow-xl"
              >
                {/* 1. Fermer écran / إغلاق الشاشة */}
                <button
                  type="button"
                  onClick={triggerLockAppNow}
                  className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 bg-[#0d1829] px-1 py-1.5 text-center leading-tight text-amber-400 transition-colors hover:bg-slate-800"
                >
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-[10px] font-bold">
                    {pickLang(effectiveLang, 'إغلاق', 'Fermer', 'Lock')}
                  </span>
                  <span className="text-[9px] font-semibold opacity-90">
                    {pickLang(effectiveLang, 'الشاشة', 'écran', 'screen')}
                  </span>
                </button>

                {/* 2. Guard Status: Désactivé / Actif illimité / Actif temporaire */}
                <button
                  type="button"
                  onClick={() => {
                    if (!cfg.enabled) {
                      setSetupMsg(null);
                      setModalStep('prompt');
                      setModalOpen(true);
                      return;
                    }
                    if (cfg.unlockPersistence === 'lock_2min') {
                      sessionStorage.removeItem(STORAGE_LOCK_DEADLINE_KEY);
                      const next = updateCfg({ unlockPersistence: 'keep_open' });
                      writeSessionUnlockProof(next);
                    } else {
                      sessionStorage.setItem(STORAGE_LOCK_DEADLINE_KEY, String(Date.now() + 600_000));
                      const next = updateCfg({ unlockPersistence: 'lock_2min' });
                      writeSessionUnlockProof(next);
                    }
                  }}
                  aria-label={pickLang(
                    effectiveLang,
                    `حالة الحارس: ${statusTop} ${statusBottom}`,
                    `État de la garde : ${statusTop} ${statusBottom}`,
                    `Guard status: ${statusTop} ${statusBottom}`
                  )}
                  className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 border-x border-slate-700/70 px-1 py-1.5 text-center leading-tight transition-colors ${
                    !cfg.enabled
                      ? 'bg-[#0d1829] text-slate-300 hover:bg-slate-800'
                      : isTimedMode
                        ? 'bg-[#142430] text-sky-400 hover:bg-slate-800'
                        : isKeepOpenMode
                          ? 'bg-[#142430] text-emerald-400 hover:bg-slate-800'
                          : 'bg-[#0d1829] text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <ModeIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate max-w-full text-[9.5px] font-bold">{statusTop}</span>
                  <span className="tabular-nums text-[9px] font-semibold opacity-90">
                    {statusBottom}
                  </span>
                </button>

                {/* 3. Activer la garde / تفعيل الحارس */}
                <button
                  type="button"
                  onClick={() => {
                    setSetupMsg(null);
                    setModalStep(cfg.enabled ? 'setup' : 'prompt');
                    setModalOpen(true);
                  }}
                  className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 bg-[#059669] px-1 py-1.5 text-center leading-tight text-white transition-colors hover:bg-emerald-500"
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span className="text-[10px] font-bold">
                    {pickLang(effectiveLang, 'تفعيل', 'Activer', 'Activate')}
                  </span>
                  <span className="text-[9px] font-semibold opacity-95">
                    {pickLang(effectiveLang, 'الحارس', 'la garde', 'guard')}
                  </span>
                </button>

                {/* 4. Désactiver la garde / تعطيل الحارس */}
                <button
                  type="button"
                  onClick={handleToggleEnabledDock}
                  className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-center leading-tight text-white transition-colors ${
                    cfg.enabled
                      ? 'bg-[#be123c] hover:bg-rose-600'
                      : 'bg-[#881337]/90 text-rose-100 hover:bg-[#9f1239]'
                  }`}
                >
                  {cfg.enabled ? (
                    <ShieldOff className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <LockOpen className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="text-[10px] font-bold">
                    {pickLang(effectiveLang, 'تعطيل', 'Désactiver', 'Disable')}
                  </span>
                  <span className="text-[9px] font-semibold opacity-95">
                    {pickLang(effectiveLang, 'الحارس', 'la garde', 'guard')}
                  </span>
                </button>
              </div>
            </div>
          );
        })()}

      {/* Phone Guard Multi-Step Modal */}
      {!isLockedGate && modalOpen && (
        <div
          dir={effectiveLang === 'ar' ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => {
            setPendingAction(null);
            setModalOpen(false);
          }}
        >
          <div
            className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            {/* STEP 1: PROMPT MODAL (Screenshot 2) */}
            {modalStep === 'prompt' && (
              <div>
                {renderHeaderBadge(false, undefined, true)}

                {setupMsg && (
                  <div
                    className={`mb-3 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
                      setupMsg.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    {setupMsg.text}
                  </div>
                )}

                <h3 className="mb-4 text-base font-extrabold leading-snug text-slate-900">
                  {copy.promptQuestion}
                </h3>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSetupMsg(null);
                      setModalStep('setup');
                    }}
                    className="flex w-full items-center gap-3.5 rounded-2xl bg-[#059669] p-4 text-start text-white shadow-sm transition-colors hover:bg-emerald-500"
                  >
                    <ShieldCheck className="h-6 w-6 shrink-0" />
                    <div>
                      <p className="text-sm font-extrabold">{copy.activateTitle}</p>
                      <p className="mt-0.5 text-xs text-emerald-50">{copy.activateSub}</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (cfg.enabled) {
                        setPendingAction('disable_guard');
                        setPatternSettingMode(false);
                        setUnlockError('');
                        resetVerifyInputs(true);
                        setModalStep('verify');
                        return;
                      }
                      const next = updateCfg({ enabled: false });
                      clearSessionUnlockProof();
                      try {
                        localStorage.removeItem(STORAGE_MANUAL_LOCK_KEY);
                      } catch {
                        // ignore
                      }
                      setCfg(next);
                      setUnlocked(true);
                      setModalOpen(false);
                    }}
                    className="flex w-full items-center gap-3.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-start text-slate-900 transition-colors hover:bg-slate-100"
                  >
                    <LockOpen className="h-6 w-6 shrink-0 text-slate-500" />
                    <div>
                      <p className="text-sm font-extrabold">{copy.skipTitle}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{copy.skipSub}</p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: SETUP & PROTECTION DATA MODAL (Matches Screenshot 1 cleanly) */}
            {modalStep === 'setup' && (
              <div className="space-y-4">
                {renderHeaderBadge(true, () => setModalStep('prompt'), true)}

                {setupMsg && (
                  <div
                    className={`rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
                      setupMsg.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-rose-200 bg-rose-50 text-rose-800'
                    }`}
                  >
                    {setupMsg.text}
                  </div>
                )}

                {/* Persistence choice cards */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => updateCfg({ unlockPersistence: 'lock_2min' })}
                    className={`flex flex-col items-start rounded-2xl border p-3.5 text-start transition-colors ${
                      cfg.unlockPersistence === 'lock_2min'
                        ? 'border-[#059669] bg-[#059669] text-white'
                        : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <Timer
                      className={`mb-2 h-5 w-5 ${
                        cfg.unlockPersistence === 'lock_2min'
                          ? 'text-white'
                          : 'text-slate-600'
                      }`}
                    />
                    <span className="text-xs font-extrabold leading-tight">
                      {copy.lock2min}
                    </span>
                    <span
                      className={`mt-1 text-[11px] leading-snug ${
                        cfg.unlockPersistence === 'lock_2min'
                          ? 'text-emerald-50'
                          : 'text-slate-500'
                      }`}
                    >
                      {copy.lock2minSub}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateCfg({ unlockPersistence: 'keep_open' })}
                    className={`flex flex-col items-start rounded-2xl border p-3.5 text-start transition-colors ${
                      cfg.unlockPersistence !== 'lock_2min'
                        ? 'border-[#059669] bg-[#059669] text-white'
                        : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <LockOpen
                      className={`mb-2 h-5 w-5 ${
                        cfg.unlockPersistence !== 'lock_2min'
                          ? 'text-white'
                          : 'text-slate-600'
                      }`}
                    />
                    <span className="text-xs font-extrabold leading-tight">
                      {copy.keepOpen}
                    </span>
                    <span
                      className={`mt-1 text-[11px] leading-snug ${
                        cfg.unlockPersistence !== 'lock_2min'
                          ? 'text-emerald-50'
                          : 'text-slate-500'
                      }`}
                    >
                      {copy.keepOpenSub}
                    </span>
                  </button>
                </div>

                {/* Protection Data Card */}
                <div className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {copy.completeData}
                  </h3>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {copy.phoneLabel}
                      </label>
                      <input
                        type="tel"
                        dir="ltr"
                        value={draftPhone}
                        onChange={(e) => {
                          setDraftPhone(e.target.value);
                          updateCfg({ phone: e.target.value });
                        }}
                        placeholder="0782128333"
                        className="font-mono-nums min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {copy.postalLabel}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        maxLength={6}
                        value={draftPostal}
                        onChange={(e) => {
                          const clean = e.target.value.replace(/\D/g, '').slice(0, 6);
                          setDraftPostal(clean);
                          updateCfg({ postalCode: clean });
                        }}
                        placeholder="78130"
                        className="font-mono-nums min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  {/* Clean Personal Code Status & Profile Button matching Screenshot 1 */}
                  <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3.5">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                      <UserCheck className="h-4 w-4 text-[#059669]" />
                      <span>{copy.personalCodeTitle}</span>
                    </div>

                    {hasRegisteredPersonalPin(cfg) ? (
                      <p className="text-xs font-semibold text-emerald-700">
                        {copy.pinSavedHint}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-amber-700">
                        {copy.needPinHint}
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        waitingProfileReturnRef.current = true;
                        setModalOpen(false);
                        window.dispatchEvent(new CustomEvent(OPEN_PROFILE_EVENT));
                      }}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#059669] px-3 text-xs font-bold text-white transition-colors hover:bg-emerald-500"
                    >
                      <UserCheck className="h-4 w-4 shrink-0" />
                      <span>
                        {hasRegisteredPersonalPin(cfg)
                          ? copy.updateProfileBtn
                          : copy.openProfileBtn}
                      </span>
                    </button>
                  </div>

                  {/* Timeout selector pills: 30s | 40s | 50s */}
                  <div className="grid grid-cols-3 gap-2">
                    {([30, 40, 50] as TimeoutSeconds[]).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => updateCfg({ timeoutSeconds: sec })}
                        className={`min-h-[42px] rounded-xl border text-xs font-extrabold tabular-nums transition-colors ${
                          cfg.timeoutSeconds === sec
                            ? 'border-[#059669] bg-[#059669] text-white'
                            : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                {/* Optional per-code toggles (Yes / No) */}
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {pickLang(
                        effectiveLang,
                        'اختيار الكودات المفعّلة (نعم / لا)',
                        'Codes requis pour la garde (Oui / Non)',
                        'Required guard codes (Yes / No)'
                      )}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {pickLang(
                        effectiveLang,
                        'فعّل أو عطّل كل شرط بحرية عند فتح الحارس:',
                        'Activez ou désactivez chaque vérification librement :',
                        'Choose which verification steps are required to unlock:'
                      )}
                    </p>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {(
                      [
                        {
                          key: 'requirePostalCode' as const,
                          active: needPostalCode,
                          label: pickLang(effectiveLang, 'الرمز البريدي', 'Code postal', 'Postal code'),
                        },
                        {
                          key: 'requirePhoneLast3' as const,
                          active: needPhoneLast3,
                          label: pickLang(
                            effectiveLang,
                            'آخر 3 أرقام من الهاتف',
                            '3 derniers chiffres téléphone',
                            'Last 3 phone digits'
                          ),
                        },
                        {
                          key: 'requireInstantCode' as const,
                          active: needInstantCode,
                          label: pickLang(
                            effectiveLang,
                            'الكود اللحظي (3 أرقام)',
                            'Code instantané (3 chiffres)',
                            'Instant 3-digit code'
                          ),
                        },
                        {
                          key: 'requirePersonalPin' as const,
                          active: needPersonalPin,
                          label: pickLang(
                            effectiveLang,
                            'كود التطبيق في الحساب الشخصي',
                            'Code personnel du profil',
                            'Personal profile code'
                          ),
                        },
                        {
                          key: 'requireSlider' as const,
                          active: needSlider,
                          label: pickLang(
                            effectiveLang,
                            'المثلث (سحب للفتح)',
                            'Glisser le triangle',
                            'Triangle drag slider'
                          ),
                        },
                      ] as const
                    ).map((item) => (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-2 py-2 first:pt-1 last:pb-0"
                      >
                        <span className="text-xs font-bold text-slate-800">
                          {item.label}
                        </span>
                        <div className="grid shrink-0 grid-cols-2 gap-1">
                          <button
                            type="button"
                            onClick={() => updateCfg({ [item.key]: true })}
                            className={`min-h-[34px] min-w-[50px] rounded-lg border px-2.5 text-[11px] font-extrabold transition-colors ${
                              item.active
                                ? 'border-[#059669] bg-[#059669] text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {pickLang(effectiveLang, 'نعم', 'Oui', 'Yes')}
                          </button>
                          <button
                            type="button"
                            onClick={() => updateCfg({ [item.key]: false })}
                            className={`min-h-[34px] min-w-[50px] rounded-lg border px-2.5 text-[11px] font-extrabold transition-colors ${
                              !item.active
                                ? 'border-slate-800 bg-slate-800 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {pickLang(effectiveLang, 'لا', 'Non', 'No')}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {!needPostalCode &&
                    !needPhoneLast3 &&
                    !needInstantCode &&
                    !needPersonalPin &&
                    !needSlider && (
                      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
                        {pickLang(
                          effectiveLang,
                          'تنبيه: جميع الشروط معطلة، سيفتح القفل بضغطة واحدة فقط.',
                          'Attention : toutes les vérifications sont désactivées, ouverture en un clic.',
                          'Note: all checks are off, so the guard unlocks with one tap.'
                        )}
                      </p>
                    )}
                </div>

                {/* GPS Safe Zone Card */}
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                    <MapPin className="h-4 w-4 text-[#059669]" />
                    <span>{cfg.locationLockEnabled ? copy.gpsOn : copy.gpsOff}</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { m: 500, label: '500 m' },
                        { m: 2000, label: '2 km' },
                        { m: 10000, label: '10 km' },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.m}
                        type="button"
                        onClick={() => updateCfg({ locationRadiusMeters: r.m })}
                        className={`min-h-[40px] rounded-xl border text-xs font-extrabold transition-colors ${
                          (cfg.locationRadiusMeters || 2000) === r.m
                            ? 'border-[#059669] bg-[#059669] text-white'
                            : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleToggleGpsFence()}
                    className="flex min-h-[46px] w-full items-center justify-center rounded-2xl bg-[#0d1829] px-4 text-xs font-extrabold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                  >
                    {cfg.locationLockEnabled ? copy.disableGpsBtn : copy.fixGpsBtn}
                  </button>
                </div>

                {/* Bottom 3 Large Mode Cards: Mode jeunes vs Mode seniors vs Code à 4 chiffres */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleChooseGuardMode('young')}
                    className="flex flex-col items-start rounded-2xl bg-[#059669] p-3.5 text-start text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <ShieldCheck className="mb-2 h-6 w-6 shrink-0" />
                    <span className="text-sm font-extrabold leading-tight">{copy.modeYoung}</span>
                    <span className="mt-1 text-[11px] leading-snug text-emerald-50">
                      {copy.modeYoungSub}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleChooseGuardMode('seniors')}
                    className="flex flex-col items-start rounded-2xl bg-[#059669] p-3.5 text-start text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Grid3x3 className="mb-2 h-6 w-6 shrink-0" />
                    <span className="text-sm font-extrabold leading-tight">{copy.modeSeniors}</span>
                    <span className="mt-1 text-[11px] leading-snug text-emerald-50">
                      {copy.modeSeniorsSub}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleChooseGuardMode('app_pin')}
                    className="flex flex-col items-start rounded-2xl bg-[#059669] p-3.5 text-start text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <KeyRound className="mb-2 h-6 w-6 shrink-0" />
                    <span className="text-sm font-extrabold leading-tight">{copy.modeAppCode}</span>
                    <span className="mt-1 text-[11px] leading-snug text-emerald-50">
                      {copy.modeAppCodeSub}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: DARK INTERACTIVE VERIFICATION CARD (Screenshot 3) */}
            {modalStep === 'verify' && (
              <div>
                {renderHeaderBadge(
                  true,
                  () => {
                    if (pendingAction === 'disable_guard') {
                      setPendingAction(null);
                      setModalStep('prompt');
                      return;
                    }
                    setModalStep('setup');
                  },
                  true
                )}
                {renderDarkVerifyCard()}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
