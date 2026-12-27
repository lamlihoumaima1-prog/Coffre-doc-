import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderSync,
  HardDrive,
  Headphones,
  Image as ImageIcon,
  Layers,
  Lock,
  Mic,
  Moon,
  Pin,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Store,
  Sun,
  Upload,
  User,
  Video,
  WifiOff,
  X,
  CloudUpload,
  LogIn,
  LogOut,
} from 'lucide-react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth, loginWithGoogle, logoutFirebase } from './lib/firebase';
import {
  deleteDocumentFromCloud,
  pullCloudDocuments,
  syncDocumentToCloud,
  syncFolderToCloud,
  syncUserProfileToCloud,
} from './lib/cloudSync';
import {
  AccountProfile,
  AppLink,
  LaunchPreference,
  PendingCaptureTarget,
  StorageLocationMode,
  StorageStats,
  VaultDocument,
  VaultFolder,
  VaultLanguage,
  VaultSettings,
  VaultSpace,
  VaultWindow,
} from './types/vault';
import {
  consumeSharedInbox,
  deleteDocument,
  deleteFolderAndDocs,
  exportVaultBackup,
  getAllDocuments,
  getAllFolders,
  getStorageStats,
  hashPin,
  importVaultBackup,
  initializeVault,
  saveDocument,
  saveFolder,
  saveSettings,
  setPendingCaptureTarget,
} from './lib/vaultDb';
import { formatBytes, formatDateShort, getExpiryStatus } from './lib/formatters';
import {
  getLocalizedFolderDesc,
  getLocalizedFolderName,
  getLocalizedLinkLabel,
  pickLang,
} from './lib/i18n';
import {
  getAppLaunchHref,
  hasNativeAppSupport,
  launchNativeApp,
  launchWebLink,
} from './lib/appLauncher';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { FolderIconBadge } from './components/FolderIconBadge';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SaveDocumentSheet, SavePresetKind } from './components/SaveDocumentSheet';
import { DocumentViewerModal } from './components/DocumentViewerModal';
import { FolderEditorModal } from './components/FolderEditorModal';
import { PinLockScreen } from './components/PinLockScreen';
import { LaunchChoiceModal } from './components/LaunchChoiceModal';
import { ProSecuritySection } from './components/ProSecuritySection';
import { BarcodePassCard } from './components/BarcodePassCard';
import { CompanionVaultCard } from './components/CompanionVaultCard';
import { ScannerPdfStudio } from './components/ScannerPdfStudio';
import { DocumentEditorStudio } from './components/DocumentEditorStudio';
import {
  AccountProfileModal,
  AccountProfileSection,
} from './components/AccountProfileCard';
import { CreateDocumentModal } from './components/CreateDocumentModal';
import {
  MediaVaultWindow,
  isAudioDoc,
  isPhotoDoc,
  isVideoDoc,
} from './components/MediaVaultWindow';
import { generateUserBarcodeToken, hashBarcodeToken } from './lib/barcodePass';
import { tryAutoMirrorDocument } from './lib/companionVault';
import { suggestFolderIdFromMetadata } from './lib/folderMatcher';
import { ServiceOnboardingModal } from './components/ServiceOnboardingModal';
import { LanguageDualSelector } from './components/LanguageDualSelector';
import { SmartGuardGate } from './components/SmartGuardGate';
import { SmartGuardHeaderControl } from './components/SmartGuardHeaderControl';
import { AccountOnboardingGate } from './components/AccountOnboardingGate';
import {
  clearSessionUnlockProof,
  extractPostalDigits,
  GuardLang,
  loadGuardConfig,
  LOCK_SMART_GUARD_NOW_EVENT,
  OPEN_PROFILE_EVENT,
  OPEN_SMART_GUARD_SETTINGS_EVENT,
} from './utils/smartGuardPin';

const APP_LANGUAGE_CHANGED_EVENT = 'mydoc_language_changed_v1';

type ActiveTab = 'vault' | 'links' | 'settings';
type VaultSection = 'folders' | 'scanner' | 'editor';

interface GuardAccountSnapshot {
  lang: GuardLang;
  isSignedIn: boolean;
  profileComplete: boolean;
  fullName: string;
  phone: string;
  email: string;
  postalAddress: string;
}

function VaultApp({
  onGuardAccountChange,
}: {
  onGuardAccountChange?: (account: GuardAccountSnapshot) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [settings, setSettings] = useState<VaultSettings>({
    pinHash: null,
    darkMode: false,
    language: 'ar',
    launchPreference: 'ask',
    storageMode: 'phone',
  });
  const [isUnlocked, setIsUnlocked] = useState(true);
  const [pendingCapture, setPendingCapture] = useState<PendingCaptureTarget | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats>({
    usedBytes: 0,
    quotaBytes: 0,
    isPersisted: false,
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('vault');
  const [vaultWindow, setVaultWindow] = useState<VaultWindow>('documents');
  const [vaultSection, setVaultSection] = useState<VaultSection>('folders');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & sheets
  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [saveTargetFolderId, setSaveTargetFolderId] = useState<string>('');
  const [saveSourceApp, setSaveSourceApp] = useState<string | undefined>(undefined);
  const [saveInitialFile, setSaveInitialFile] = useState<File | null>(null);
  const [savePresetKind, setSavePresetKind] = useState<SavePresetKind | undefined>(undefined);

  const [viewingDoc, setViewingDoc] = useState<VaultDocument | null>(null);
  const [folderEditorOpen, setFolderEditorOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<VaultFolder | null>(null);
  const [launchPrompt, setLaunchPrompt] = useState<{
    folder: VaultFolder;
    link: AppLink;
  } | null>(null);
  const [providerPickerOpen, setProviderPickerOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [companionModalOpen, setCompanionModalOpen] = useState(false);
  const [createDocOpen, setCreateDocOpen] = useState(false);
  const [scannerInitialFolderId, setScannerInitialFolderId] = useState<string | undefined>(
    undefined
  );
  const [editorInitialConfig, setEditorInitialConfig] = useState<{
    mode: 'word' | 'pdf';
    folderId: string;
  } | null>(null);

  // Cloud Sync state
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // Settings local UI state
  const [newPin, setNewPin] = useState('');
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const restoreInputRef = useRef<HTMLInputElement>(null);
  const isOnline = useOnlineStatus();
  const lang = settings.language;

  const refreshStorage = useCallback(async () => {
    const stats = await getStorageStats();
    setStorageStats(stats);
  }, []);

  const checkSharedInbox = useCallback(
    async (
      fallbackFolderId: string,
      pending: PendingCaptureTarget | null,
      allFoldersList: VaultFolder[]
    ) => {
      const sharedItems = await consumeSharedInbox();
      if (sharedItems.length > 0) {
        const first = sharedItems[0];
        const sharedFile = new File([first.blob], first.name, { type: first.type });
        const suggestedFolder = pending?.folderId
          ? pending.folderId
          : suggestFolderIdFromMetadata(
              allFoldersList,
              `${first.name} ${first.shareTitle ?? ''} ${first.shareText ?? ''}`,
              fallbackFolderId
            );
        setSaveInitialFile(sharedFile);
        setSaveTargetFolderId(suggestedFolder);
        setSaveSourceApp(
          pending?.appName ||
            first.shareTitle ||
            pickLang(
              settings.language,
              'مشاركة من الإيميل / الهاتف',
              'Partagé depuis e-mail / appareil',
              'Shared from email / device'
            )
        );
        setSaveSheetOpen(true);
      }
    },
    [settings.language]
  );

  // Initial load from IndexedDB
  useEffect(() => {
    let active = true;
    (async () => {
      const data = await initializeVault();
      if (!active) return;

      let currentSettings = data.settings;
      let settingsDirty = false;

      if (!currentSettings.barcodePassToken || !currentSettings.barcodePassHash) {
        const token = generateUserBarcodeToken();
        const hash = await hashBarcodeToken(token);
        currentSettings = {
          ...currentSettings,
          barcodePassToken: token,
          barcodePassHash: hash,
        };
        settingsDirty = true;
      }

      if (settingsDirty) {
        await saveSettings(currentSettings);
      }

      setFolders(data.folders);
      setDocuments(data.documents);
      setSettings(currentSettings);
      setPendingCapture(data.pendingCapture);

      const hasLock = Boolean(
        currentSettings.pinHash ||
          currentSettings.biometricCredentialId ||
          (currentSettings.requireBarcodeToUnlock && currentSettings.barcodePassHash)
      );
      if (hasLock) {
        setIsUnlocked(false);
      }

      setLoading(false);
      await refreshStorage();
      await checkSharedInbox(data.folders[0]?.id ?? '', data.pendingCapture, data.folders);
    })();
    return () => {
      active = false;
    };
  }, [refreshStorage, checkSharedInbox]);

  // Listen to Firebase Auth state for real Cloud Sync
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void syncUserProfileToCloud(
          user.uid,
          user.email,
          user.displayName || settings.accountProfile?.fullName || '',
          settings.storageMode || 'phone'
        );
      }
    });
    return unsubscribe;
  }, [settings.storageMode, settings.accountProfile?.fullName]);

  const isPersonalAccountComplete = Boolean(
    settings.accountProfile?.fullName?.trim() &&
      settings.accountProfile?.phone?.replace(/\D/g, '').length &&
      settings.accountProfile.phone.replace(/\D/g, '').length >= 4 &&
      (settings.accountProfile?.email?.trim() || firebaseUser?.email)
  );

  const enforceActiveLocks = useCallback((targetSettings: VaultSettings) => {
    const hasVaultLock = Boolean(
      targetSettings.pinHash ||
        targetSettings.biometricCredentialId ||
        (targetSettings.requireBarcodeToUnlock && targetSettings.barcodePassHash)
    );
    if (hasVaultLock) {
      setIsUnlocked(false);
    }
    const guardCfg = loadGuardConfig();
    if (guardCfg.enabled) {
      clearSessionUnlockProof();
      window.dispatchEvent(new CustomEvent(LOCK_SMART_GUARD_NOW_EVENT));
    }
  }, []);

  const prevAuthenticatedRef = useRef(false);
  useEffect(() => {
    const isNowAuthenticated = Boolean(firebaseUser && isPersonalAccountComplete);
    if (!loading && authReady && isNowAuthenticated && !prevAuthenticatedRef.current) {
      enforceActiveLocks(settings);
    }
    if (!loading && authReady) {
      prevAuthenticatedRef.current = isNowAuthenticated;
    }
  }, [loading, authReady, firebaseUser, isPersonalAccountComplete, settings, enforceActiveLocks]);

  // Sync account snapshot with SmartGuardGate
  useEffect(() => {
    if (!onGuardAccountChange) return;
    onGuardAccountChange({
      lang: settings.language,
      isSignedIn: Boolean(firebaseUser),
      profileComplete: isPersonalAccountComplete,
      fullName: settings.accountProfile?.fullName || firebaseUser?.displayName || '',
      phone: settings.accountProfile?.phone || '',
      email: settings.accountProfile?.email || firebaseUser?.email || '',
      postalAddress: settings.accountProfile?.address || '',
    });
  }, [
    onGuardAccountChange,
    settings.language,
    settings.accountProfile?.fullName,
    settings.accountProfile?.phone,
    settings.accountProfile?.email,
    settings.accountProfile?.address,
    firebaseUser,
    isPersonalAccountComplete,
  ]);

  useEffect(() => {
    const onOpenProfile = () => setAccountModalOpen(true);
    window.addEventListener(OPEN_PROFILE_EVENT, onOpenProfile);
    return () => window.removeEventListener(OPEN_PROFILE_EVENT, onOpenProfile);
  }, []);

  useEffect(() => {
    const onLanguageEvent = (event: Event) => {
      const nextLang = (event as CustomEvent<VaultLanguage>).detail;
      if (!nextLang) return;
      setSettings((prev) => (prev.language === nextLang ? prev : { ...prev, language: nextLang }));
    };
    window.addEventListener(APP_LANGUAGE_CHANGED_EVENT, onLanguageEvent);
    return () => window.removeEventListener(APP_LANGUAGE_CHANGED_EVENT, onLanguageEvent);
  }, []);

  // Handle "Open with -> MyDoc Vault" (PWA File Handling API)
  useEffect(() => {
    if (folders.length === 0) return;
    const win = window as Window & {
      launchQueue?: {
        setConsumer: (
          consumer: (launchParams: {
            files?: Array<{ getFile: () => Promise<File> }>;
          }) => void
        ) => void;
      };
    };
    if (!win.launchQueue?.setConsumer) return;

    win.launchQueue.setConsumer(async (launchParams) => {
      const firstHandle = launchParams.files?.[0];
      if (!firstHandle) return;
      try {
        const openedFile = await firstHandle.getFile();
        const fallbackId = selectedFolderId || folders[0]?.id || '';
        const suggested = suggestFolderIdFromMetadata(
          folders,
          openedFile.name,
          fallbackId
        );
        setSaveInitialFile(openedFile);
        setSaveTargetFolderId(suggested);
        setSaveSourceApp(
          pickLang(
            lang,
            'فتح مباشر من ملفات الجهاز',
            'Ouvert depuis vos fichiers',
            'Opened from device files'
          )
        );
        setSaveSheetOpen(true);
      } catch {
        // Ignore unreadable file handle
      }
    });
  }, [folders, selectedFolderId, lang]);

  // Apply Dark Mode & RTL/LTR
  useEffect(() => {
    const root = document.documentElement;
    if (settings.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.lang = settings.language;
    root.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
  }, [settings.darkMode, settings.language]);

  // Re-check shared inbox when user returns to app
  useEffect(() => {
    const onFocus = () => {
      checkSharedInbox(selectedFolderId || folders[0]?.id || '', pendingCapture, folders);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [checkSharedInbox, selectedFolderId, folders, pendingCapture]);

  // Auto-lock after inactivity when lock protection is enabled
  useEffect(() => {
    const lockActive = Boolean(
      settings.pinHash ||
        settings.biometricCredentialId ||
        (settings.requireBarcodeToUnlock && settings.barcodePassHash)
    );
    const minutes = settings.autoLockMinutes ?? 0;
    if (!isUnlocked || !lockActive || minutes <= 0) return;

    const timeoutMs = minutes * 60 * 1000;
    let timerId = window.setTimeout(() => {
      setIsUnlocked(false);
    }, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        setIsUnlocked(false);
      }, timeoutMs);
    };

    window.addEventListener('pointerdown', resetTimer, { passive: true });
    window.addEventListener('keydown', resetTimer);
    window.addEventListener('touchstart', resetTimer, { passive: true });

    return () => {
      window.clearTimeout(timerId);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
      window.removeEventListener('touchstart', resetTimer);
    };
  }, [
    isUnlocked,
    settings.pinHash,
    settings.biometricCredentialId,
    settings.requireBarcodeToUnlock,
    settings.barcodePassHash,
    settings.autoLockMinutes,
  ]);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setStatusMessage({ type, text });
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const markPendingCapture = (folder: VaultFolder, link: AppLink) => {
    const target: PendingCaptureTarget = {
      folderId: folder.id,
      appName: getLocalizedLinkLabel(link, lang),
      openedAt: Date.now(),
    };
    setPendingCapture(target);
    void setPendingCaptureTarget(target);
  };

  const handleOpenExternalApp = (folder: VaultFolder, link: AppLink) => {
    if (!link.url) {
      handleOpenSaveSheet(folder.id, getLocalizedLinkLabel(link, lang));
      return;
    }

    markPendingCapture(folder, link);

    if (hasNativeAppSupport(link)) {
      const pref = settings.launchPreference ?? 'ask';
      if (pref === 'app') {
        launchNativeApp(link);
        return;
      }
      if (pref === 'web') {
        launchWebLink(link);
        return;
      }
      setLaunchPrompt({ folder, link });
      return;
    }

    launchWebLink(link);
  };

  const getDirectLinkProps = (folder: VaultFolder, link: AppLink) => {
    if (!link.url) {
      return null;
    }
    const pref = settings.launchPreference ?? 'ask';
    if (hasNativeAppSupport(link) && pref === 'ask') {
      return null;
    }
    if (hasNativeAppSupport(link) && pref === 'app') {
      const targetInfo = getAppLaunchHref(link);
      return {
        href: targetInfo.href,
        target: targetInfo.target,
        rel: targetInfo.target === '_blank' ? 'noopener noreferrer' : undefined,
        onClick: () => markPendingCapture(folder, link),
      };
    }
    return {
      href: link.url,
      target: '_blank' as const,
      rel: 'noopener noreferrer',
      onClick: () => markPendingCapture(folder, link),
    };
  };

  const handleLaunchChoice = (
    mode: 'app' | 'web',
    rememberPreference?: LaunchPreference,
    skipNavigate?: boolean
  ) => {
    if (!launchPrompt) return;
    const { link } = launchPrompt;
    setLaunchPrompt(null);

    if (!skipNavigate) {
      if (mode === 'app') {
        launchNativeApp(link);
      } else {
        launchWebLink(link);
      }
    }

    if (rememberPreference) {
      const nextSettings = { ...settings, launchPreference: rememberPreference };
      setSettings(nextSettings);
      void saveSettings(nextSettings);
    }
  };

  const handleChangeLaunchPreference = async (pref: LaunchPreference) => {
    const nextSettings = { ...settings, launchPreference: pref };
    setSettings(nextSettings);
    await saveSettings(nextSettings);
  };

  const handleOpenSaveSheet = (
    folderId?: string,
    sourceApp?: string,
    initialFile?: File | null,
    presetKind?: SavePresetKind
  ) => {
    setSaveTargetFolderId(folderId || selectedFolderId || folders[0]?.id || '');
    setSaveSourceApp(sourceApp);
    setSaveInitialFile(initialFile ?? null);
    setSavePresetKind(presetKind);
    setSaveSheetOpen(true);
  };

  const handleRefreshRestoredData = useCallback(async () => {
    const [updatedFolders, updatedDocs] = await Promise.all([
      getAllFolders(),
      getAllDocuments(),
    ]);
    setFolders(updatedFolders);
    setDocuments(updatedDocs);
    await refreshStorage();
  }, [refreshStorage]);

  const getStorageLabel = (mode: StorageLocationMode | undefined) => {
    const resolved = mode ?? settings.storageMode ?? 'phone';
    if (resolved === 'cloud') {
      return pickLang(lang, 'سحابية', 'Cloud', 'Cloud');
    }
    if (resolved === 'both') {
      return pickLang(lang, 'الهاتف + السحابة', 'Téléphone + Cloud', 'Phone + Cloud');
    }
    return pickLang(lang, 'في الهاتف', 'Téléphone', 'Phone');
  };

  const handleChangeStorageMode = async (mode: StorageLocationMode) => {
    const next: VaultSettings = { ...settings, storageMode: mode };
    setSettings(next);
    await saveSettings(next);
    if ((mode === 'cloud' || mode === 'both') && !firebaseUser) {
      showToast(
        'ok',
        pickLang(
          lang,
          'تم تفعيل وضع السحابة! سجل دخولك بحساب Google لمزامنة الوثائق سحابياً.',
          'Mode Cloud sélectionné ! Connectez-vous avec Google pour synchroniser.',
          'Cloud mode selected! Sign in with Google to sync your documents.'
        )
      );
    } else {
      const label =
        mode === 'cloud'
          ? pickLang(lang, 'سحابية', 'Cloud', 'Cloud')
          : mode === 'both'
            ? pickLang(lang, 'الهاتف + السحابة معاً', 'Téléphone + Cloud', 'Phone + Cloud')
            : pickLang(lang, 'في الهاتف فقط', 'Téléphone uniquement', 'Phone only');
      showToast(
        'ok',
        pickLang(
          lang,
          `تم ضبط خانة الذاكرة على: ${label}`,
          `Mode de stockage réglé sur : ${label}`,
          `Storage mode set to: ${label}`
        )
      );
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      const user = await loginWithGoogle();
      showToast(
        'ok',
        pickLang(
          lang,
          `تم ربط حساب السحابة بنجاح: ${user.email || user.displayName}`,
          `Connecté au Cloud : ${user.email || user.displayName}`,
          `Connected to Cloud: ${user.email || user.displayName}`
        )
      );
    } catch {
      showToast(
        'err',
        pickLang(lang, 'تعذر تسجيل الدخول بحساب Google', 'Connexion Google échouée', 'Google sign-in failed')
      );
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      prevAuthenticatedRef.current = false;
      setIsUnlocked(false);
      clearSessionUnlockProof();
      await logoutFirebase();
      showToast(
        'ok',
        pickLang(lang, 'تم تسجيل الخروج من السحابة', 'Déconnecté du Cloud', 'Signed out from Cloud')
      );
    } catch {
      showToast('err', pickLang(lang, 'فشل تسجيل الخروج', 'Déconnexion échouée', 'Sign-out failed'));
    }
  };

  const handleSyncAllToCloud = async () => {
    if (!firebaseUser) {
      await handleGoogleSignIn();
      return;
    }
    setIsSyncingCloud(true);
    try {
      for (const f of folders) {
        await syncFolderToCloud(firebaseUser.uid, f);
      }
      let syncedCount = 0;
      for (const d of documents) {
        if (
          d.storageLocation === 'cloud' ||
          d.storageLocation === 'both' ||
          settings.storageMode === 'cloud' ||
          settings.storageMode === 'both'
        ) {
          const ok = await syncDocumentToCloud(firebaseUser.uid, d);
          if (ok) syncedCount++;
        }
      }
      showToast(
        'ok',
        pickLang(
          lang,
          `تمت مزامنة ${syncedCount} وثيقة سحابياً مع حساب ${firebaseUser.email}`,
          `${syncedCount} documents synchronisés sur le Cloud (${firebaseUser.email})`,
          `${syncedCount} documents synced to Cloud (${firebaseUser.email})`
        )
      );
    } catch {
      showToast(
        'err',
        pickLang(
          lang,
          'حدث خطأ أثناء المزامنة السحابية',
          'Erreur de synchronisation Cloud',
          'Cloud sync error'
        )
      );
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handlePullFromCloud = async () => {
    if (!firebaseUser) {
      await handleGoogleSignIn();
      return;
    }
    setIsSyncingCloud(true);
    try {
      const cloudDocs = await pullCloudDocuments(firebaseUser.uid);
      if (cloudDocs.length === 0) {
        showToast(
          'ok',
          pickLang(
            lang,
            'لا توجد وثائق في السحابة حالياً',
            'Aucun document sur le Cloud',
            'No documents found on Cloud'
          )
        );
        return;
      }
      let imported = 0;
      const currentDocIds = new Set(documents.map((d) => d.id));
      for (const cd of cloudDocs) {
        if (!currentDocIds.has(cd.id)) {
          let blob: Blob;
          if (cd.dataUrl) {
            const res = await fetch(cd.dataUrl);
            blob = await res.blob();
          } else {
            blob = new Blob([`Document ${cd.title}`], { type: cd.mimeType || 'text/plain' });
          }
          const newDoc: VaultDocument = {
            id: cd.id,
            folderId: cd.folderId || folders[0]?.id || '',
            title: cd.title,
            fileName: cd.fileName,
            mimeType: cd.mimeType,
            mediaKind: cd.mediaKind,
            size: cd.size,
            blob,
            pinned: cd.pinned,
            expiryDate: cd.expiryDate,
            notes: cd.notes,
            sourceAppName: cd.sourceAppName,
            storageLocation: cd.storageLocation,
            createdAt: cd.createdAt,
            updatedAt: cd.updatedAt,
          };
          await saveDocument(newDoc);
          imported++;
        }
      }
      const updatedDocs = await getAllDocuments();
      setDocuments(updatedDocs);
      await refreshStorage();
      showToast(
        'ok',
        pickLang(
          lang,
          `تم استيراد ${imported} وثيقة من السحابة بنجاح`,
          `${imported} documents importés depuis le Cloud`,
          `${imported} documents imported from Cloud`
        )
      );
    } catch {
      showToast(
        'err',
        pickLang(
          lang,
          'فشل استيراد الوثائق من السحابة',
          'Échec d’import Cloud',
          'Cloud import failed'
        )
      );
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const shareDocumentToCloud = async (doc: VaultDocument) => {
    try {
      const file = new File([doc.blob], doc.fileName, {
        type: doc.mimeType || 'application/octet-stream',
      });
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
        await nav.share({
          files: [file],
          title: doc.title,
        });
        return;
      }
      const url = URL.createObjectURL(doc.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
    }
  };

  const handleSaveDocument = async (
    doc: VaultDocument,
    shareToCloudAfterSave?: boolean
  ) => {
    const docToSave: VaultDocument = {
      ...doc,
      storageLocation: doc.storageLocation ?? settings.storageMode ?? 'phone',
    };
    await saveDocument(docToSave);
    const updatedDocs = await getAllDocuments();
    setDocuments(updatedDocs);
    await refreshStorage();

    // Clear pending capture once saved
    if (pendingCapture && docToSave.folderId === pendingCapture.folderId) {
      setPendingCapture(null);
      await setPendingCaptureTarget(null);
    }

    const folderObj = folders.find((f) => f.id === docToSave.folderId);
    const mirrorStatus = await tryAutoMirrorDocument(
      docToSave,
      folderObj,
      folders,
      updatedDocs
    );
    if (mirrorStatus === 'synced') {
      const nextSettings = { ...settings, lastCompanionSyncAt: Date.now() };
      setSettings(nextSettings);
      await saveSettings(nextSettings);
    }

    if (shareToCloudAfterSave) {
      await shareDocumentToCloud(docToSave);
    }

    let cloudSynced = false;
    if (
      (docToSave.storageLocation === 'cloud' || docToSave.storageLocation === 'both') &&
      firebaseUser
    ) {
      try {
        cloudSynced = await syncDocumentToCloud(firebaseUser.uid, docToSave);
      } catch (err) {
        console.warn('Auto cloud sync failed:', err);
      }
    }

    const folderDisplayName = folderObj ? getLocalizedFolderName(folderObj, lang) : '';
    showToast(
      'ok',
      cloudSynced
        ? pickLang(
            lang,
            `تم حفظ "${docToSave.title}" في الهاتف وتمت مزامنته سحابياً بنجاح!`,
            `"${docToSave.title}" enregistré et synchronisé sur le Cloud !`,
            `"${docToSave.title}" saved and synced to Cloud!`
          )
        : (docToSave.storageLocation === 'cloud' || docToSave.storageLocation === 'both') && !firebaseUser
          ? pickLang(
              lang,
              `تم حفظ "${docToSave.title}" في الهاتف. سجل دخولك بـ Google لتفعيل المزامنة السحابية.`,
              `"${docToSave.title}" enregistré localement. Connectez-vous avec Google pour synchroniser.`,
              `"${docToSave.title}" saved locally. Sign in with Google to sync.`
            )
          : mirrorStatus === 'synced'
            ? pickLang(
                lang,
                `تم حفظ "${docToSave.title}" في ملف ${folderDisplayName} + نسخة في Mes Documents`,
                `"${docToSave.title}" enregistré dans ${folderDisplayName} + copié dans Mes Documents`,
                `"${docToSave.title}" saved in ${folderDisplayName} + copied to Mes Documents`
              )
            : pickLang(
                lang,
                `تم حفظ "${docToSave.title}" في ملف ${folderDisplayName}`,
                `"${docToSave.title}" enregistré dans ${folderDisplayName}`,
                `"${docToSave.title}" saved in ${folderDisplayName}`
              )
    );
  };

  const handleUpdateDocument = async (updated: VaultDocument) => {
    await saveDocument(updated);
    const updatedDocs = await getAllDocuments();
    setDocuments(updatedDocs);
    setViewingDoc(updated);

    if (
      (updated.storageLocation === 'cloud' || updated.storageLocation === 'both') &&
      firebaseUser
    ) {
      try {
        await syncDocumentToCloud(firebaseUser.uid, updated);
      } catch (err) {
        console.warn('Auto cloud sync update failed:', err);
      }
    }

    const folderObj = folders.find((f) => f.id === updated.folderId);
    const mirrorStatus = await tryAutoMirrorDocument(updated, folderObj, folders, updatedDocs);
    if (mirrorStatus === 'synced') {
      const nextSettings = { ...settings, lastCompanionSyncAt: Date.now() };
      setSettings(nextSettings);
      await saveSettings(nextSettings);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    await deleteDocument(docId);
    if (firebaseUser) {
      try {
        await deleteDocumentFromCloud(firebaseUser.uid, docId);
      } catch (err) {
        console.warn('Cloud delete error:', err);
      }
    }
    const updatedDocs = await getAllDocuments();
    setDocuments(updatedDocs);
    await refreshStorage();
    showToast(
      'ok',
      pickLang(lang, 'تم حذف الوثيقة من الخزنة', 'Document supprimé', 'Document deleted')
    );
  };

  const handleSaveFolder = async (folder: VaultFolder) => {
    await saveFolder(folder);
    const updatedFolders = await getAllFolders();
    setFolders(updatedFolders);
    showToast('ok', pickLang(lang, 'تم حفظ الملف بنجاح', 'Dossier enregistré', 'Folder saved'));
  };

  const handleApplyProviderSelection = async (
    updates: Array<{ folderId: string; links: AppLink[] }>
  ) => {
    for (const u of updates) {
      const existing = folders.find((f) => f.id === u.folderId);
      if (!existing) continue;
      await saveFolder({ ...existing, links: u.links });
    }
    const updatedFolders = await getAllFolders();
    setFolders(updatedFolders);

    const nextSettings: VaultSettings = {
      ...settings,
      providersConfigured: true,
    };
    setSettings(nextSettings);
    await saveSettings(nextSettings);

    showToast(
      'ok',
      pickLang(
        lang,
        'تم تحديث قائمة بنوكك ومؤسساتك بنجاح',
        'Vos banques et organismes ont été mis à jour',
        'Your banks and providers have been updated'
      )
    );
  };

  const handleDeleteFolder = async (folderId: string) => {
    await deleteFolderAndDocs(folderId);
    const [updatedFolders, updatedDocs] = await Promise.all([
      getAllFolders(),
      getAllDocuments(),
    ]);
    setFolders(updatedFolders);
    setDocuments(updatedDocs);
    if (selectedFolderId === folderId) {
      setSelectedFolderId(null);
    }
    await refreshStorage();
    showToast('ok', pickLang(lang, 'تم حذف الملف', 'Dossier supprimé', 'Folder deleted'));
  };

  const handleDismissPending = async () => {
    setPendingCapture(null);
    await setPendingCaptureTarget(null);
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(newPin)) {
      showToast(
        'err',
        pickLang(
          lang,
          'يرجى إدخال 4 أرقام فقط',
          'Veuillez saisir exactement 4 chiffres',
          'Please enter exactly 4 digits'
        )
      );
      return;
    }
    const pinHash = await hashPin(newPin);
    const next = { ...settings, pinHash };
    setSettings(next);
    await saveSettings(next);
    setNewPin('');
    showToast('ok', pickLang(lang, 'تم تفعيل رمز القفل بنجاح', 'Code PIN activé', 'PIN enabled'));
  };

  const handleRemovePin = async () => {
    const next = { ...settings, pinHash: null };
    setSettings(next);
    await saveSettings(next);
    showToast('ok', pickLang(lang, 'تم إلغاء رمز القفل', 'Code PIN désactivé', 'PIN disabled'));
  };

  const handleToggleDarkMode = async () => {
    const next = { ...settings, darkMode: !settings.darkMode };
    setSettings(next);
    await saveSettings(next);
  };

  const handleSelectLanguage = async (nextLang: VaultLanguage) => {
    if (nextLang === settings.language) return;
    const next: VaultSettings = {
      ...settings,
      language: nextLang,
    };
    setSettings(next);
    await saveSettings(next);
  };

  const handleExportBackup = async () => {
    try {
      const blob = await exportVaultBackup();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `mydoc-vault-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(
        'ok',
        pickLang(lang, 'تم تنزيل النسخة الاحتياطية', 'Sauvegarde téléchargée', 'Backup downloaded')
      );
    } catch {
      showToast(
        'err',
        pickLang(lang, 'فشل تصدير النسخة الاحتياطية', 'Échec de l’export', 'Backup export failed')
      );
    }
  };

  const handleImportBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      const res = await importVaultBackup(file);
      const init = await initializeVault();
      setFolders(init.folders);
      setDocuments(init.documents);
      setSettings(init.settings);
      await refreshStorage();
      showToast(
        'ok',
        pickLang(
          lang,
          `تمت استعادة ${res.foldersCount} ملف و ${res.documentsCount} وثيقة`,
          `${res.foldersCount} dossiers et ${res.documentsCount} documents restaurés`,
          `Restored ${res.foldersCount} folders and ${res.documentsCount} documents`
        )
      );
    } catch {
      showToast(
        'err',
        pickLang(lang, 'ملف النسخة الاحتياطية غير صالح', 'Fichier invalide', 'Invalid backup file')
      );
    }
  };

  const handleSaveAccountProfile = async (nextProfile: AccountProfile) => {
    const next: VaultSettings = {
      ...settings,
      accountProfile: nextProfile,
    };
    setSettings(next);
    await saveSettings(next);
    showToast(
      'ok',
      pickLang(
        lang,
        'تم حفظ بيانات الحساب بنجاح',
        'Profil du compte enregistré',
        'Account profile saved'
      )
    );
  };

  const activeSpace: VaultSpace = settings.activeSpace ?? 'personal';

  const handleSwitchSpace = async (space: VaultSpace) => {
    if (space === activeSpace) return;
    setSelectedFolderId(null);
    setSearchQuery('');
    const next = { ...settings, activeSpace: space };
    setSettings(next);
    await saveSettings(next);
  };

  const handleUpdateProBusinessName = async (proBusinessName: string) => {
    const next = { ...settings, proBusinessName };
    setSettings(next);
    await saveSettings(next);
  };

  // Derived data isolated by activeSpace
  const spaceFolders = useMemo(
    () => folders.filter((f) => (f.space ?? 'personal') === activeSpace),
    [folders, activeSpace]
  );

  const spaceFolderIds = useMemo(
    () => new Set(spaceFolders.map((f) => f.id)),
    [spaceFolders]
  );

  const spaceDocuments = useMemo(
    () => documents.filter((d) => spaceFolderIds.has(d.folderId)),
    [documents, spaceFolderIds]
  );

  const spaceStats = useMemo(() => {
    const personalIds = new Set(
      folders.filter((f) => (f.space ?? 'personal') === 'personal').map((f) => f.id)
    );
    let personalCount = 0;
    let personalBytes = 0;
    let proCount = 0;
    let proBytes = 0;
    for (const doc of documents) {
      if (personalIds.has(doc.folderId)) {
        personalCount += 1;
        personalBytes += doc.size;
      } else {
        proCount += 1;
        proBytes += doc.size;
      }
    }
    return {
      personal: { count: personalCount, bytes: personalBytes },
      pro: { count: proCount, bytes: proBytes },
    };
  }, [folders, documents]);

  const storageCounts = useMemo(() => {
    let phone = 0;
    let cloud = 0;
    let both = 0;
    for (const doc of documents) {
      const loc = doc.storageLocation ?? 'phone';
      if (loc === 'cloud') cloud += 1;
      else if (loc === 'both') both += 1;
      else phone += 1;
    }
    return { phone, cloud, both };
  }, [documents]);

  const vaultWindowCounts = useMemo(() => {
    let photos = 0;
    let video = 0;
    let audio = 0;
    let docs = 0;
    for (const doc of documents) {
      if (isPhotoDoc(doc)) photos += 1;
      else if (isVideoDoc(doc)) video += 1;
      else if (isAudioDoc(doc)) audio += 1;
      else docs += 1;
    }
    return { documents: docs, photos, video, audio };
  }, [documents]);

  const docsByFolder = useMemo(() => {
    const map = new Map<string, VaultDocument[]>();
    for (const doc of documents) {
      const arr = map.get(doc.folderId) ?? [];
      arr.push(doc);
      map.set(doc.folderId, arr);
    }
    return map;
  }, [documents]);

  const selectedFolder = useMemo(
    () => folders.find((f) => f.id === selectedFolderId) ?? null,
    [folders, selectedFolderId]
  );

  const pendingFolder = useMemo(
    () => (pendingCapture ? folders.find((f) => f.id === pendingCapture.folderId) ?? null : null),
    [pendingCapture, folders]
  );

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return spaceDocuments.filter((doc) => {
      const folder = spaceFolders.find((f) => f.id === doc.folderId);
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.fileName.toLowerCase().includes(q) ||
        (doc.notes && doc.notes.toLowerCase().includes(q)) ||
        (folder &&
          (folder.nameAr.toLowerCase().includes(q) ||
            folder.nameFr.toLowerCase().includes(q) ||
            getLocalizedFolderName(folder, lang).toLowerCase().includes(q)))
      );
    });
  }, [searchQuery, spaceDocuments, spaceFolders, lang]);

  const pinnedOrExpiringDocs = useMemo(() => {
    return spaceDocuments.filter((d) => {
      if (d.pinned) return true;
      const exp = getExpiryStatus(d.expiryDate);
      return exp.state === 'expired' || exp.state === 'soon';
    });
  }, [spaceDocuments]);

  // Drag & Drop directly into current folder or vault
  const handleDropFile = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      handleOpenSaveSheet(selectedFolderId || spaceFolders[0]?.id || folders[0]?.id, undefined, dropped);
    }
  };

  if (loading || !authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-slate-200 border-t-teal-700" />
          <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-400">
            {pickLang(lang, 'جاري فتح الخزنة...', 'Ouverture du coffre...', 'Opening vault...')}
          </p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !isPersonalAccountComplete) {
    return (
      <AccountOnboardingGate
        firebaseUser={firebaseUser}
        settings={settings}
        lang={lang}
        onSelectLanguage={(nextLang) => void handleSelectLanguage(nextLang)}
        onGoogleSignIn={async () => {
          await loginWithGoogle();
        }}
        onSignOut={async () => {
          prevAuthenticatedRef.current = false;
          setIsUnlocked(false);
          clearSessionUnlockProof();
          await logoutFirebase();
        }}
        onSaveProfile={async (nextProfile) => {
          await handleSaveAccountProfile(nextProfile);
          enforceActiveLocks({ ...settings, accountProfile: nextProfile });
        }}
        onUpdateSettings={async (next) => {
          setSettings(next);
          await saveSettings(next);
        }}
        onChangeStorageMode={handleChangeStorageMode}
        onNotify={showToast}
      />
    );
  }

  const vaultLockConfigured = Boolean(
    settings.pinHash ||
      settings.biometricCredentialId ||
      (settings.requireBarcodeToUnlock && settings.barcodePassHash)
  );

  if (!isUnlocked && vaultLockConfigured) {
    return (
      <PinLockScreen
        expectedPinHash={settings.pinHash}
        biometricCredentialId={settings.biometricCredentialId}
        trustedLocation={settings.trustedLocation}
        requireLocationToUnlock={settings.requireLocationToUnlock}
        barcodePassHash={settings.barcodePassHash}
        requireBarcodeToUnlock={settings.requireBarcodeToUnlock}
        userEmail={settings.accountProfile?.email || firebaseUser?.email || ''}
        onRequestGoogleSignIn={async () => {
          const user = await loginWithGoogle();
          return { email: user.email };
        }}
        onResetBarcode={async (newToken, newHash) => {
          const next = {
            ...settings,
            barcodePassToken: newToken,
            barcodePassHash: newHash,
          };
          setSettings(next);
          await saveSettings(next);
        }}
        lang={lang}
        onUnlock={() => {
          setIsUnlocked(true);
        }}
      />
    );
  }

  return (
    <div
      className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={handleDropFile}
    >
      {/* Sticky Top Header: Row 1 (Brand + Account + Language + Actions) & Row 2 (4 Fixed Horizontal Quick-Add Buttons) */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto max-w-7xl px-3 sm:px-6">
          {/* Row 1: Brand Title + Account + Language + Desktop Nav + Lock/Install */}
          <div className="flex flex-wrap items-center justify-between gap-2 py-2">
            {/* Start Group: App Name + Account + Language Selector right next to each other */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('vault');
                  setSelectedFolderId(null);
                }}
                className="flex shrink-0 items-center gap-2 whitespace-nowrap text-right focus-visible:outline-2 focus-visible:outline-teal-700"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <span className="font-display text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  {pickLang(lang, 'My Document', 'My Document', 'My Document')}
                </span>
              </button>

              {/* Fixed Account Button next to app name */}
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                aria-label={pickLang(lang, 'حسابي', 'Mon compte', 'My account')}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-bold text-slate-900 transition-colors hover:border-teal-600 hover:bg-teal-50/60 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:border-teal-500"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-md bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                  {settings.accountProfile?.avatarDataUrl ? (
                    <img
                      src={settings.accountProfile.avatarDataUrl}
                      alt={
                        settings.accountProfile.fullName ||
                        pickLang(lang, 'حسابي', 'Mon compte', 'My account')
                      }
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <User className="h-3.5 w-3.5" />
                  )}
                </span>
                <span className="max-w-[90px] truncate whitespace-nowrap">
                  {settings.accountProfile?.fullName?.trim() ||
                    pickLang(lang, 'حسابي', 'Mon compte', 'Account')}
                </span>
              </button>

              {/* Compact Sign In / Sign Out slot right next to Account */}
              <button
                type="button"
                onClick={() =>
                  void (firebaseUser ? handleGoogleSignOut() : handleGoogleSignIn())
                }
                aria-label={
                  firebaseUser
                    ? pickLang(lang, 'تسجيل الخروج من التطبيق', 'Se déconnecter', 'Sign out')
                    : pickLang(lang, 'تسجيل الدخول إلى التطبيق', 'Se connecter', 'Sign in')
                }
                title={
                  firebaseUser
                    ? pickLang(lang, 'تسجيل الخروج', 'Déconnexion', 'Sign out')
                    : pickLang(lang, 'تسجيل الدخول', 'Connexion', 'Sign in')
                }
                className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border px-2 text-[11px] font-bold transition-colors whitespace-nowrap ${
                  firebaseUser
                    ? 'border-slate-200 bg-slate-50 text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-rose-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-300'
                    : 'border-teal-600 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                }`}
              >
                {firebaseUser ? (
                  <>
                    <LogOut className="h-3.5 w-3.5 shrink-0" />
                    <span>{pickLang(lang, 'خروج', 'Sortir', 'Sign out')}</span>
                  </>
                ) : (
                  <>
                    <LogIn className="h-3.5 w-3.5 shrink-0" />
                    <span>{pickLang(lang, 'دخول', 'Entrer', 'Sign in')}</span>
                  </>
                )}
              </button>

              {/* Fixed Collapsible Guard Pill right next to Account */}
              <SmartGuardHeaderControl lang={lang} appName="MyDoc Vault" />

              {/* Fixed Dual Language Selector next to Account & App Name */}
              <LanguageDualSelector
                lang={lang}
                onSelectLanguage={(nextLang) => void handleSelectLanguage(nextLang)}
                compact
              />
            </div>

            {/* Desktop Navigation Links (5-section contract) */}
            <nav className="hidden items-center gap-4 text-xs font-semibold text-slate-600 xl:flex dark:text-slate-300">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('vault');
                  setVaultWindow('documents');
                  setVaultSection('folders');
                  setSelectedFolderId(null);
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-white ${
                  activeTab === 'vault' && vaultWindow === 'documents'
                    ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                    : ''
                }`}
              >
                {pickLang(lang, 'وثائقي', 'Mes Documents', 'My Documents')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('vault');
                  setVaultWindow('photos');
                  setSelectedFolderId(null);
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-white ${
                  activeTab === 'vault' && vaultWindow === 'photos'
                    ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                    : ''
                }`}
              >
                {pickLang(lang, 'صوري', 'Mes Photos', 'My Photos')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('vault');
                  setVaultWindow('video');
                  setSelectedFolderId(null);
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-white ${
                  activeTab === 'vault' && vaultWindow === 'video'
                    ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                    : ''
                }`}
              >
                {pickLang(lang, 'فيديوهاتي', 'Mes Vidéos', 'My Videos')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('vault');
                  setVaultWindow('audio');
                  setSelectedFolderId(null);
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-white ${
                  activeTab === 'vault' && vaultWindow === 'audio'
                    ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                    : ''
                }`}
              >
                {pickLang(lang, 'صوتياتي', 'Mes Audios', 'My Audios')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('settings');
                  setSelectedFolderId(null);
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-white ${
                  activeTab === 'settings'
                    ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                    : ''
                }`}
              >
                {pickLang(lang, 'الإعدادات', 'Réglages', 'Settings')}
              </button>
            </nav>

            {/* Right Controls: Install + Lock */}
            <div className="flex shrink-0 items-center gap-1.5">
              <PWAInstallButton lang={lang} />
              {vaultLockConfigured && (
                <button
                  type="button"
                  onClick={() => setIsUnlocked(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  title={pickLang(lang, 'قفل الخزنة الآن', 'Verrouiller', 'Lock vault')}
                >
                  <Lock className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Row 2: 4 Fixed Horizontal Quick-Add Buttons (Documents / Photos / Video / Audio) */}
          <div
            aria-label={pickLang(
              lang,
              'إضافة وتسجيل سريع في الملفات',
              'Ajout rapide et enregistrement par dossier',
              'Quick add & record into folder'
            )}
            className="grid grid-cols-4 gap-1.5 border-t border-slate-100 py-2 dark:border-slate-800/80"
          >
            {(
              [
                {
                  kind: 'doc' as SavePresetKind,
                  icon: FileText,
                  ar: 'إضافة وثيقة',
                  fr: 'Ajouter doc',
                  en: 'Add doc',
                },
                {
                  kind: 'photo' as SavePresetKind,
                  icon: Camera,
                  ar: 'إضافة صورة',
                  fr: 'Ajouter photo',
                  en: 'Add photo',
                },
                {
                  kind: 'video' as SavePresetKind,
                  icon: Video,
                  ar: 'إضافة فيديو',
                  fr: 'Ajouter vidéo',
                  en: 'Add video',
                },
                {
                  kind: 'audio' as SavePresetKind,
                  icon: Mic,
                  ar: 'إضافة صوت',
                  fr: 'Ajouter audio',
                  en: 'Add audio',
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() =>
                    handleOpenSaveSheet(
                      selectedFolderId || spaceFolders[0]?.id || folders[0]?.id,
                      undefined,
                      null,
                      item.kind
                    )
                  }
                  className="flex min-h-[42px] flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-slate-50 px-1 py-1 text-center text-[10px] font-bold leading-tight text-slate-800 transition-colors hover:border-teal-600 hover:bg-teal-50/80 hover:text-teal-900 sm:flex-row sm:gap-1.5 sm:px-2 sm:text-xs dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-teal-950/50"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-teal-700 sm:h-4 sm:w-4 dark:text-teal-400" />
                  <span className="truncate">{pickLang(lang, item.ar, item.fr, item.en)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-4 sm:px-6 lg:pb-16">
        {/* Compact Companion Vault & Desktop Nav row (for lg-xl screens) */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setCompanionModalOpen(true)}
            aria-label={pickLang(
              lang,
              'خزنة مرافقة دائمة (Mes Documents)',
              'Coffre compagnon permanent (Mes Documents)',
              'Permanent companion vault (Mes Documents)'
            )}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition-colors ${
              settings.companionFolderName
                ? 'border-teal-700/50 bg-teal-50 text-teal-900 hover:bg-teal-100/70 dark:border-teal-500/50 dark:bg-teal-950/60 dark:text-teal-200'
                : 'border-slate-200 bg-white text-slate-900 hover:border-teal-600 hover:bg-teal-50/60 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:border-teal-500'
            }`}
          >
            <FolderSync className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
            <span className="max-w-[180px] truncate">
              {settings.companionFolderName
                ? settings.companionFolderName
                : pickLang(lang, 'خزنة مرافقة', 'Coffre compagnon', 'Companion vault')}
            </span>
          </button>

          <nav className="hidden items-center gap-4 text-xs font-semibold text-slate-600 lg:flex xl:hidden dark:text-slate-300">
            <button
              type="button"
              onClick={() => {
                setActiveTab('vault');
                setVaultWindow('documents');
                setVaultSection('folders');
                setSelectedFolderId(null);
              }}
              className={`whitespace-nowrap shrink-0 py-1 ${
                activeTab === 'vault' && vaultWindow === 'documents'
                  ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : ''
              }`}
            >
              {pickLang(lang, 'وثائقي', 'Mes Documents', 'My Documents')}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('vault');
                setVaultWindow('photos');
                setSelectedFolderId(null);
              }}
              className={`whitespace-nowrap shrink-0 py-1 ${
                activeTab === 'vault' && vaultWindow === 'photos'
                  ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : ''
              }`}
            >
              {pickLang(lang, 'صوري', 'Mes Photos', 'My Photos')}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('vault');
                setVaultWindow('video');
                setSelectedFolderId(null);
              }}
              className={`whitespace-nowrap shrink-0 py-1 ${
                activeTab === 'vault' && vaultWindow === 'video'
                  ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : ''
              }`}
            >
              {pickLang(lang, 'فيديوهاتي', 'Mes Vidéos', 'My Videos')}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('vault');
                setVaultWindow('audio');
                setSelectedFolderId(null);
              }}
              className={`whitespace-nowrap shrink-0 py-1 ${
                activeTab === 'vault' && vaultWindow === 'audio'
                  ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : ''
              }`}
            >
              {pickLang(lang, 'صوتياتي', 'Mes Audios', 'My Audios')}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('settings');
                setSelectedFolderId(null);
              }}
              className={`whitespace-nowrap shrink-0 py-1 ${
                activeTab === 'settings'
                  ? 'border-b-2 border-teal-700 font-bold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : ''
              }`}
            >
              {pickLang(lang, 'الإعدادات', 'Réglages', 'Settings')}
            </button>
          </nav>
        </div>

        {!isOnline && (
          <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <span>{pickLang(lang, 'بدون إنترنت', 'Hors ligne', 'Offline')}</span>
          </div>
        )}

        {(settings.storageMode === 'cloud' || settings.storageMode === 'both') && !firebaseUser && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-teal-200/80 bg-teal-50/90 px-3 py-2 text-xs dark:border-teal-900/60 dark:bg-teal-950/50">
            <span className="flex items-center gap-2 font-semibold text-teal-900 dark:text-teal-200">
              <Cloud className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              {pickLang(lang, 'السحابة غير متصلة', 'Cloud non connecté', 'Cloud disconnected')}
            </span>
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              className="shrink-0 rounded-xl bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-800"
            >
              {pickLang(lang, 'دخول Google', 'Connexion Google', 'Google Sign-in')}
            </button>
          </div>
        )}

        {/* Toast Feedback */}
        {statusMessage && (
          <div
            className={`mb-4 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-semibold ${
              statusMessage.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
            }`}
          >
            <span>{statusMessage.text}</span>
            <button type="button" onClick={() => setStatusMessage(null)} className="p-1">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Smart Return & Auto-Route Capture Banner */}
        {pendingCapture && pendingFolder && (
          <div className="mb-5 flex flex-col justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/90 p-4 sm:flex-row sm:items-center dark:border-teal-800 dark:bg-teal-950/50">
            <div className="flex items-center gap-3">
              <FolderIconBadge icon={pendingFolder.icon} color={pendingFolder.color} size="md" />
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {pickLang(
                    lang,
                    `هل قمت بتحميل شهادة من ${pendingCapture.appName}؟`,
                    `Vous avez téléchargé un document depuis ${pendingCapture.appName} ?`,
                    `Did you download a document from ${pendingCapture.appName}?`
                  )}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {pickLang(
                    lang,
                    `سيتم حفظها تلقائياً داخل ملف "${getLocalizedFolderName(pendingFolder, lang)}" في ذاكرة الهاتف.`,
                    `Il sera classé directement dans "${getLocalizedFolderName(pendingFolder, lang)}".`,
                    `It will be saved directly into "${getLocalizedFolderName(pendingFolder, lang)}".`
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleOpenSaveSheet(pendingFolder.id, pendingCapture.appName)
                }
                className="min-h-[44px] flex-1 whitespace-nowrap rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 sm:flex-initial"
              >
                {pickLang(
                  lang,
                  `حفظ في ملف ${getLocalizedFolderName(pendingFolder, lang)}`,
                  `Enregistrer dans ${getLocalizedFolderName(pendingFolder, lang)}`,
                  `Save to ${getLocalizedFolderName(pendingFolder, lang)}`
                )}
              </button>
              <button
                type="button"
                onClick={handleDismissPending}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-teal-800 dark:bg-slate-900 dark:text-slate-300"
                aria-label="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* 3 Action Buttons above folders: Scanner / Create Word / Create PDF */}
        {activeTab === 'vault' && vaultSection === 'folders' && !selectedFolder && (
          <div
            aria-label={pickLang(lang, 'إنشاء ومسح الوثائق', 'Scanner & création', 'Scan & create')}
            className="mb-4 grid grid-cols-3 gap-2"
          >
            <button
              type="button"
              onClick={() => {
                setScannerInitialFolderId(spaceFolders[0]?.id || folders[0]?.id);
                setVaultWindow('documents');
                setVaultSection('scanner');
              }}
              className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-2xl bg-teal-700 px-2 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-800 sm:flex-row sm:gap-2"
            >
              <Camera className="h-4 w-4 shrink-0" />
              <span className="max-w-full truncate">
                {pickLang(lang, 'سكانير', 'Scanner', 'Scanner')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditorInitialConfig({
                  mode: 'word',
                  folderId: spaceFolders[0]?.id || folders[0]?.id || '',
                });
                setVaultWindow('documents');
                setVaultSection('editor');
              }}
              className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-2xl border border-slate-200 bg-white px-2 py-2 text-xs font-bold text-slate-900 transition-colors hover:border-teal-600 hover:bg-teal-50/60 sm:flex-row sm:gap-2 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-teal-950/40"
            >
              <FileText className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <span className="max-w-full truncate">
                {pickLang(lang, 'إنشاء Word', 'Créer Word', 'Create Word')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditorInitialConfig({
                  mode: 'pdf',
                  folderId: spaceFolders[0]?.id || folders[0]?.id || '',
                });
                setVaultWindow('documents');
                setVaultSection('editor');
              }}
              className="flex min-h-[50px] flex-col items-center justify-center gap-1 rounded-2xl border border-slate-200 bg-white px-2 py-2 text-xs font-bold text-slate-900 transition-colors hover:border-teal-600 hover:bg-teal-50/60 sm:flex-row sm:gap-2 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-teal-500 dark:hover:bg-teal-950/40"
            >
              <FilePlus2 className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span className="max-w-full truncate">
                {pickLang(lang, 'إنشاء PDF', 'Créer PDF', 'Create PDF')}
              </span>
            </button>
          </div>
        )}

        {/* Back button when in Scanner or Editor */}
        {activeTab === 'vault' &&
          !selectedFolder &&
          vaultWindow === 'documents' &&
          vaultSection !== 'folders' && (
            <div className="mb-4">
              <button
                type="button"
                onClick={() => setVaultSection('folders')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {lang === 'ar' ? (
                  <ArrowRight className="h-4 w-4" />
                ) : (
                  <ArrowLeft className="h-4 w-4" />
                )}
                <span>{pickLang(lang, 'رجوع للملفات', 'Retour aux dossiers', 'Back to folders')}</span>
              </button>
            </div>
          )}

        {/* VAULT WINDOWS 2, 3, 4: PHOTOS / VIDEO / AUDIO */}
        {activeTab === 'vault' && !selectedFolder && vaultWindow !== 'documents' && (
          <MediaVaultWindow
            kind={vaultWindow}
            documents={documents}
            folders={folders}
            storageMode={settings.storageMode ?? 'phone'}
            lang={lang}
            onSaveToVault={handleSaveDocument}
            onOpenDocument={(doc) => setViewingDoc(doc)}
            onDeleteDocument={handleDeleteDocument}
            onNotify={showToast}
          />
        )}

        {/* VAULT SECTION 2: OFFLINE SCANNER & PDF */}
        {activeTab === 'vault' &&
          !selectedFolder &&
          vaultWindow === 'documents' &&
          vaultSection === 'scanner' && (
          <ScannerPdfStudio
            folders={folders}
            initialFolderId={scannerInitialFolderId}
            lang={lang}
            onSaveToVault={handleSaveDocument}
            onNotify={showToast}
          />
        )}

        {/* VAULT SECTION 3: OFFLINE DOCUMENT EDITOR (WORD / EXCEL / PDF) */}
        {activeTab === 'vault' &&
          !selectedFolder &&
          vaultWindow === 'documents' &&
          vaultSection === 'editor' && (
          <DocumentEditorStudio
            folders={folders}
            documents={documents}
            deviceFingerprint={settings.deviceKeyFingerprint}
            initialMode={editorInitialConfig?.mode}
            initialFolderId={editorInitialConfig?.folderId}
            lang={lang}
            onSaveToVault={handleSaveDocument}
            onNotify={showToast}
          />
        )}

        {/* TAB 1: VAULT (SIMPLE FOLDERS & DOCUMENTS) */}
        {activeTab === 'vault' &&
          !selectedFolder &&
          vaultWindow === 'documents' &&
          vaultSection === 'folders' && (
          <div className="space-y-5">
            {/* Search Input */}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={pickLang(lang, 'بحث...', 'Rechercher...', 'Search...')}
                className="min-h-[46px] w-full rounded-2xl border border-slate-200 bg-white pr-10 pl-4 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
              />
            </div>

            {/* Search Results View */}
            {searchQuery.trim() ? (
              <section>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {pickLang(
                      lang,
                      `نتائج البحث (${filteredDocuments.length})`,
                      `Résultats (${filteredDocuments.length})`,
                      `Results (${filteredDocuments.length})`
                    )}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    {pickLang(lang, 'مسح البحث', 'Effacer', 'Clear')}
                  </button>
                </div>

                {filteredDocuments.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
                    <p className="text-sm text-slate-500">
                      {pickLang(
                        lang,
                        'لم يتم العثور على أي وثيقة مطابقة.',
                        'Aucun document trouvé.',
                        'No matching documents found.'
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                    {filteredDocuments.map((doc) => {
                      const folder = folders.find((f) => f.id === doc.folderId);
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => setViewingDoc(doc)}
                          className="flex min-h-[64px] w-full items-center justify-between gap-4 px-4 py-3 text-right transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {doc.mimeType.startsWith('image/') ? (
                              <ImageIcon className="h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400" />
                            ) : (
                              <FileText className="h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400" />
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                {doc.title}
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span>{folder ? getLocalizedFolderName(folder, lang) : ''}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-nums">{formatBytes(doc.size)}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-nums">
                                  {formatDateShort(doc.createdAt, lang)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{getStorageLabel(doc.storageLocation)}</span>
                              </p>
                            </div>
                          </div>
                          {lang === 'ar' ? (
                            <ArrowLeft className="h-4 w-4 shrink-0 text-slate-400" />
                          ) : (
                            <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            ) : (
              <>
                {/* Pinned or Expiring Documents Strip */}
                {pinnedOrExpiringDocs.length > 0 && (
                  <section>
                    <h2 className="mb-3 text-sm font-bold text-slate-800 dark:text-slate-200">
                      {pickLang(
                        lang,
                        'وثائق مثبتة أو قريبة الانتهاء',
                        'Documents épinglés ou à renouveler',
                        'Pinned or expiring documents'
                      )}
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {pinnedOrExpiringDocs.slice(0, 6).map((doc) => {
                        const folder = folders.find((f) => f.id === doc.folderId);
                        const exp = getExpiryStatus(doc.expiryDate);
                        return (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => setViewingDoc(doc)}
                            className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-right transition-colors hover:border-teal-600 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-500"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              {folder && (
                                <FolderIconBadge
                                  icon={folder.icon}
                                  color={folder.color}
                                  size="sm"
                                />
                              )}
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                  {doc.title}
                                </p>
                                <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                                  {exp.state === 'expired' ? (
                                    <span className="flex items-center gap-1 font-semibold text-rose-600">
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                      {pickLang(lang, 'منتهية', 'Expiré', 'Expired')}
                                    </span>
                                  ) : exp.state === 'soon' ? (
                                    <span className="flex items-center gap-1 font-semibold text-amber-600">
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                      {pickLang(
                                        lang,
                                        `باقي ${exp.daysLeft} يوم`,
                                        `Dans ${exp.daysLeft} j`,
                                        `${exp.daysLeft} d left`
                                      )}
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1 text-teal-700 dark:text-teal-400">
                                      <Pin className="h-3.5 w-3.5" />
                                      {folder ? getLocalizedFolderName(folder, lang) : ''}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Folders Grid (Simple & Calm) */}
                <section id="vault-folders-section">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {/* Empty Folder Slot matching Ameli folder card */}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFolder(null);
                        setFolderEditorOpen(true);
                      }}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-teal-500/70 bg-white p-3.5 text-start transition-colors hover:border-teal-600 hover:bg-teal-50/50 dark:border-teal-700 dark:bg-slate-900 dark:hover:border-teal-500 dark:hover:bg-teal-950/30"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-dashed border-teal-400 bg-teal-50/70 text-teal-700 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                          <FolderPlus className="h-6 w-6" strokeWidth={1.9} />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-base font-bold text-slate-900 dark:text-white">
                            {pickLang(lang, 'إضافة ملف', 'Ajouter dossier', 'Add folder')}
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {pickLang(lang, 'ملف فارغ جديد', 'Dossier vide', 'Empty folder')}
                          </p>
                        </div>
                      </div>
                      <span
                        aria-hidden="true"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dashed border-teal-400 text-teal-700 dark:border-teal-700 dark:text-teal-400"
                      >
                        <Plus className="h-5 w-5" />
                      </span>
                    </button>

                    {spaceFolders.map((folder) => {
                      const folderDocs = docsByFolder.get(folder.id) ?? [];
                      const folderLabel = getLocalizedFolderName(folder, lang);
                      return (
                        <div
                          key={folder.id}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-teal-600/60 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-500/60"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedFolderId(folder.id)}
                            className="flex min-w-0 flex-1 items-center gap-3.5 text-start"
                          >
                            <FolderIconBadge
                              icon={folder.icon}
                              color={folder.color}
                              size="lg"
                            />
                            <div className="min-w-0">
                              <h3 className="truncate text-base font-bold text-slate-900 dark:text-white">
                                {folderLabel}
                              </h3>
                              <p className="font-mono-nums mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {pickLang(
                                  lang,
                                  `${folderDocs.length} ملف`,
                                  `${folderDocs.length} fichier${folderDocs.length > 1 ? 's' : ''}`,
                                  `${folderDocs.length} file${folderDocs.length === 1 ? '' : 's'}`
                                )}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenSaveSheet(folder.id)}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-teal-700 transition-colors hover:bg-teal-50 dark:border-slate-700 dark:text-teal-400 dark:hover:bg-teal-950/60"
                            aria-label={pickLang(
                              lang,
                              `إضافة إلى ${folderLabel}`,
                              `Ajouter à ${folderLabel}`,
                              `Add to ${folderLabel}`
                            )}
                          >
                            <Plus className="h-5 w-5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        {/* SINGLE FOLDER WORKSPACE */}
        {activeTab === 'vault' && selectedFolder && (
          <div className="space-y-6">
            {/* Back + Folder Header */}
            <div className="flex flex-col justify-between gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-center dark:border-slate-800">
              <div className="flex items-start gap-3.5">
                <button
                  type="button"
                  onClick={() => setSelectedFolderId(null)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  aria-label="Back"
                >
                  {lang === 'ar' ? (
                    <ArrowRight className="h-5 w-5" />
                  ) : (
                    <ArrowLeft className="h-5 w-5" />
                  )}
                </button>
                <FolderIconBadge
                  icon={selectedFolder.icon}
                  color={selectedFolder.color}
                  size="lg"
                />
                <div>
                  <h1 className="font-display text-xl font-bold text-slate-900 sm:text-2xl dark:text-white">
                    {getLocalizedFolderName(selectedFolder, lang)}
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {getLocalizedFolderDesc(selectedFolder, lang) ||
                      getLocalizedFolderName(selectedFolder, lang)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingFolder(selectedFolder);
                    setFolderEditorOpen(true);
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  {pickLang(lang, 'تعديل الملف والروابط', 'Modifier', 'Edit')}
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenSaveSheet(selectedFolder.id)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Plus className="h-4 w-4" />
                  <span>{pickLang(lang, 'إضافة وثيقة هنا', 'Ajouter ici', 'Add here')}</span>
                </button>
              </div>
            </div>

            {/* Associated App Links (Auto-Route Back Here) */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {pickLang(
                      lang,
                      `تطبيقات ومواقع ${getLocalizedFolderName(selectedFolder, lang)}`,
                      `Portails & Apps ${getLocalizedFolderName(selectedFolder, lang)}`,
                      `Portals & Apps · ${getLocalizedFolderName(selectedFolder, lang)}`
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {pickLang(
                      lang,
                      'عند فتح الرابط وتحميل الشهادة والعودة، سيتم تجهيز الحفظ داخل هذا الملف مباشرة.',
                      'Ouvrez le portail puis revenez ici pour classer automatiquement votre attestation.',
                      'Open the portal, then return here to save your certificate straight into this folder.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingFolder(selectedFolder);
                    setFolderEditorOpen(true);
                  }}
                  className="whitespace-nowrap text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                >
                  {pickLang(lang, '+ إضافة رابط', '+ Ajouter lien', '+ Add link')}
                </button>
              </div>

              {selectedFolder.links.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {pickLang(
                    lang,
                    'لا توجد روابط مضافة لهذا الملف بعد.',
                    'Aucun lien configuré pour ce dossier.',
                    'No links configured for this folder yet.'
                  )}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {selectedFolder.links.map((link) => {
                    const linkLabel = getLocalizedLinkLabel(link, lang);
                    if (!link.url) {
                      return (
                        <button
                          key={link.id}
                          type="button"
                          onClick={() =>
                            handleOpenSaveSheet(selectedFolder.id, linkLabel)
                          }
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-600 hover:bg-teal-50/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <Plus className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                          <span>{linkLabel}</span>
                        </button>
                      );
                    }
                    const direct = getDirectLinkProps(selectedFolder, link);
                    if (direct) {
                      return (
                        <a
                          key={link.id}
                          href={direct.href}
                          target={direct.target}
                          rel={direct.rel}
                          onClick={direct.onClick}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2 text-xs font-semibold text-teal-900 transition-colors hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-900/70"
                        >
                          <ExternalLink className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                          <span>{linkLabel}</span>
                        </a>
                      );
                    }
                    return (
                      <button
                        key={link.id}
                        type="button"
                        onClick={() => handleOpenExternalApp(selectedFolder, link)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2 text-xs font-semibold text-teal-900 transition-colors hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-900/70"
                      >
                        <ExternalLink className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                        <span>{linkLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Documents inside this folder */}
            <section>
              <h2 className="mb-3 text-sm font-bold text-slate-800 dark:text-slate-200">
                {pickLang(
                  lang,
                  `الوثائق المحفوظة (${(docsByFolder.get(selectedFolder.id) ?? []).length})`,
                  `Documents enregistrés (${(docsByFolder.get(selectedFolder.id) ?? []).length})`,
                  `Saved documents (${(docsByFolder.get(selectedFolder.id) ?? []).length})`
                )}
              </h2>

              {(docsByFolder.get(selectedFolder.id) ?? []).length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
                  <FileText className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {pickLang(
                      lang,
                      `ملف ${getLocalizedFolderName(selectedFolder, lang)} فارغ حالياً`,
                      `Le dossier ${getLocalizedFolderName(selectedFolder, lang)} est vide`,
                      `${getLocalizedFolderName(selectedFolder, lang)} is currently empty`
                    )}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {pickLang(
                      lang,
                      'ارفع ملف PDF أو التقط صورة لوثيقة ليتم حفظها في ذاكرة الهاتف.',
                      'Importez un PDF ou prenez une photo pour la conserver sur l’appareil.',
                      'Upload a PDF or capture a document photo to keep it on your device.'
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleOpenSaveSheet(selectedFolder.id)}
                    className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <Plus className="h-4 w-4" />
                    <span>
                      {pickLang(lang, 'حفظ أول شهادة', 'Enregistrer un document', 'Save first document')}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                  {(docsByFolder.get(selectedFolder.id) ?? []).map((doc) => {
                    const exp = getExpiryStatus(doc.expiryDate);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => setViewingDoc(doc)}
                        className="flex min-h-[68px] w-full items-center justify-between gap-4 px-4 py-3 text-right transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            {doc.mimeType.startsWith('image/') ? (
                              <ImageIcon className="h-5 w-5" />
                            ) : (
                              <FileText className="h-5 w-5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                                {doc.title}
                              </p>
                              {doc.pinned && (
                                <Pin className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono-nums">{formatBytes(doc.size)}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-nums">
                                {formatDateShort(doc.createdAt, lang)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{getStorageLabel(doc.storageLocation)}</span>
                              {exp.state === 'expired' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-rose-600">
                                    {pickLang(lang, 'منتهية الصلاحية', 'Expiré', 'Expired')}
                                  </span>
                                </>
                              )}
                              {exp.state === 'soon' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-amber-600">
                                    {pickLang(
                                      lang,
                                      `تنتهي خلال ${exp.daysLeft} يوم`,
                                      `Expire dans ${exp.daysLeft} j`,
                                      `Expires in ${exp.daysLeft} d`
                                    )}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {lang === 'ar' ? (
                          <ArrowLeft className="h-4 w-4 shrink-0 text-slate-400" />
                        ) : (
                          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: ALL APP LINKS LAUNCHER */}
        {activeTab === 'links' && (
          <div className="space-y-6">
            <div className="flex flex-col justify-between gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end dark:border-slate-800">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  {pickLang(
                    lang,
                    'دليل التطبيقات والخدمات المرتبطة',
                    'Lanceur d’applications & portails',
                    'Connected apps & portals'
                  )}
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {pickLang(
                    lang,
                    'افتح حسابك في أي إدارة أو بنك، وعند عودتك بشهادة ستُحفظ مباشرة في ملفها المخصص.',
                    'Ouvrez votre banque ou administration : à votre retour, le certificat est orienté vers son dossier.',
                    'Open your bank or agency portal: when you return, your document goes right into its folder.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (activeSpace === 'pro') {
                    setEditingFolder(null);
                    setFolderEditorOpen(true);
                  } else {
                    setProviderPickerOpen(true);
                  }
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-teal-200 bg-teal-50/80 px-4 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-900/70"
              >
                <Building2 className="h-4 w-4" />
                <span>
                  {activeSpace === 'pro'
                    ? pickLang(lang, 'إضافة بوابة أو ملف عمل', 'Ajouter un portail Pro', 'Add a Pro portal')
                    : pickLang(lang, 'تغيير البنك والشركات', 'Changer mes organismes', 'Change my providers')}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {spaceFolders.map((folder) => {
                const folderName = getLocalizedFolderName(folder, lang);
                return (
                  <div
                    key={folder.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <FolderIconBadge icon={folder.icon} color={folder.color} size="md" />
                        <div>
                          <h2 className="text-base font-bold text-slate-900 dark:text-white">
                            {folderName}
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {pickLang(
                              lang,
                              `الحفظ التلقائي في ملف ${folderName}`,
                              `Classement auto : ${folderName}`,
                              `Auto-route: ${folderName}`
                            )}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFolder(folder);
                          setFolderEditorOpen(true);
                        }}
                        className="min-h-[38px] rounded-xl px-3 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950/50"
                      >
                        {pickLang(lang, 'تعديل', 'Éditer', 'Edit')}
                      </button>
                    </div>

                    <div className="mt-4 space-y-2">
                      {folder.links.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          {pickLang(lang, 'لا توجد روابط بعد', 'Aucun lien', 'No links yet')}
                        </p>
                      ) : (
                        folder.links.map((link) => {
                          const linkLabel = getLocalizedLinkLabel(link, lang);
                          if (!link.url) {
                            return (
                              <button
                                key={link.id}
                                type="button"
                                onClick={() => handleOpenSaveSheet(folder.id, linkLabel)}
                                className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 text-right transition-colors hover:border-teal-600 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-teal-500"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                    {linkLabel}
                                  </p>
                                  <p className="truncate text-xs text-slate-500">
                                    {pickLang(
                                      lang,
                                      'اضغط لحفظ وثيقة أو شهادة لهذا الحساب',
                                      'Enregistrer un document pour ce compte',
                                      'Save a document for this account'
                                    )}
                                  </p>
                                </div>
                                <Plus className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                              </button>
                            );
                          }
                          const direct = getDirectLinkProps(folder, link);
                          if (direct) {
                            return (
                              <a
                                key={link.id}
                                href={direct.href}
                                target={direct.target}
                                rel={direct.rel}
                                onClick={direct.onClick}
                                className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 text-right transition-colors hover:border-teal-600 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-teal-500"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                    {linkLabel}
                                  </p>
                                  <p className="font-mono-nums truncate text-xs text-slate-500">
                                    {link.url.replace(/^https?:\/\//, '')}
                                  </p>
                                </div>
                                <ExternalLink className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                              </a>
                            );
                          }
                          return (
                            <button
                              key={link.id}
                              type="button"
                              onClick={() => handleOpenExternalApp(folder, link)}
                              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 text-right transition-colors hover:border-teal-600 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-teal-500"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                  {linkLabel}
                                </p>
                                <p className="font-mono-nums truncate text-xs text-slate-500">
                                  {link.url.replace(/^https?:\/\//, '')}
                                </p>
                              </div>
                              <ExternalLink className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: PROTECTION SYSTEM, STORAGE & BACKUP */}
        {activeTab === 'settings' && (
          <div className="mx-auto max-w-3xl space-y-6">
            <div className="border-b border-slate-200/80 pb-5 dark:border-slate-800">
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {pickLang(
                  lang,
                  'نظام الحماية والذاكرة الثابتة',
                  'Système de protection & Mémoire persistante',
                  'Protection System & Persistent Storage'
                )}
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {pickLang(
                  lang,
                  'جميع وثائق البارتيكلي والبروفيسيونال مخزنة محلياً داخل جهازك مع تشفير وكود بار شخصي.',
                  'Vos documents Particulier et Pro restent stockés localement avec chiffrement et code-barres.',
                  'Your Personal and Pro documents stay stored locally with encryption and personal pass.'
                )}
              </p>
            </div>

            {/* Account Profile Card (Photo, Phone, Email, Country, Address) */}
            <AccountProfileSection
              profile={settings.accountProfile}
              settings={settings}
              onUpdateSettings={async (next) => {
                setSettings(next);
                await saveSettings(next);
              }}
              storageMode={settings.storageMode ?? 'phone'}
              onChangeStorageMode={handleChangeStorageMode}
              lang={lang}
              onSave={handleSaveAccountProfile}
              onNotify={showToast}
            />

            {/* Companion Mes Documents Permanent Folder Vault */}
            <CompanionVaultCard
              settings={settings}
              folders={folders}
              documents={documents}
              lang={lang}
              onUpdateSettings={async (next) => {
                setSettings(next);
                await saveSettings(next);
              }}
              onRestoredData={handleRefreshRestoredData}
              onNotify={showToast}
            />

            {/* Storage Location Mode Boxes (Phone / Cloud / Both) */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                  <Layers className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {pickLang(
                      lang,
                      'خانات اختيار مكان الذاكرة',
                      'Choix de l’emplacement de mémoire',
                      'Storage location preference'
                    )}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {pickLang(
                      lang,
                      'حدد أين تُحفظ وثائقك افتراضياً: في الهاتف، سحابية، أو في الهاتف والسحابة معاً.',
                      'Choisissez où enregistrer vos documents par défaut : téléphone, cloud ou les deux.',
                      'Choose where to save documents by default: phone, cloud, or both.'
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {(
                  [
                    {
                      mode: 'phone' as StorageLocationMode,
                      icon: Smartphone,
                      titleAr: 'في الهاتف',
                      titleFr: 'Dans le téléphone',
                      titleEn: 'On device',
                      descAr: 'حفظ 100% محلي في الهاتف و Mes Documents بدون نت',
                      descFr: '100 % local sur l’appareil & Mes Documents sans internet',
                      descEn: '100% local on phone & Mes Documents offline',
                      count: storageCounts.phone,
                    },
                    {
                      mode: 'cloud' as StorageLocationMode,
                      icon: Cloud,
                      titleAr: 'سحابية',
                      titleFr: 'Stockage Cloud',
                      titleEn: 'Cloud storage',
                      descAr: 'تجهيز وإرسال مشفّر إلى سحابتك (Google Drive / iCloud / OneDrive)',
                      descFr: 'Prépare l’envoi chiffré vers Google Drive / iCloud / OneDrive',
                      descEn: 'Encrypted sync to Google Drive / iCloud / OneDrive',
                      count: storageCounts.cloud,
                    },
                    {
                      mode: 'both' as StorageLocationMode,
                      icon: Layers,
                      titleAr: 'الهاتف + السحابة معاً',
                      titleFr: 'Téléphone + Cloud',
                      titleEn: 'Phone + Cloud',
                      descAr: 'نسخة دائمة في الهاتف + نسخة للسحابة للحماية من الضياع',
                      descFr: 'Copie locale permanente + sauvegarde vers votre Cloud',
                      descEn: 'Permanent phone copy + cloud backup',
                      count: storageCounts.both,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = (settings.storageMode ?? 'phone') === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      onClick={() => void handleChangeStorageMode(item.mode)}
                      aria-pressed={active}
                      className={`flex min-h-[112px] flex-col justify-between rounded-xl border p-3.5 text-start transition-colors ${
                        active
                          ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-700 dark:border-teal-400 dark:bg-teal-950/40 dark:ring-teal-400'
                          : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <div
                          className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                            active
                              ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950'
                              : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <span className="font-mono-nums text-xs font-bold text-slate-600 dark:text-slate-300">
                          {item.count} {pickLang(lang, 'وثيقة', 'doc', 'doc')}
                        </span>
                      </div>

                      <div className="mt-3">
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {pickLang(lang, item.titleAr, item.titleFr, item.titleEn)}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                          {pickLang(lang, item.descAr, item.descFr, item.descEn)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Persistent Storage Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    <HardDrive className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {pickLang(
                        lang,
                        'حالة الذاكرة الثابتة في الهاتف',
                        'Stockage persistant',
                        'Persistent device storage'
                      )}
                    </h2>
                    <div className="mt-0.5 flex items-center gap-2 text-xs">
                      {storageStats.isPersisted ? (
                        <span className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {pickLang(
                            lang,
                            'ذاكرة ثابتة محمية مفعّلة',
                            'Mémoire persistante active',
                            'Persistent memory active'
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          {pickLang(
                            lang,
                            'تخزين محلي على الجهاز',
                            'Stockage local sur l’appareil',
                            'Local device storage'
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-3 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {pickLang(lang, 'الوثائق المحفوظة', 'Documents', 'Documents')}
                  </p>
                  <p className="font-mono-nums mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {documents.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {pickLang(lang, 'المساحة المستخدمة', 'Espace utilisé', 'Used space')}
                  </p>
                  <p className="font-mono-nums mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {formatBytes(storageStats.usedBytes)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {pickLang(lang, 'السعة المتاحة', 'Quota disponible', 'Available quota')}
                  </p>
                  <p className="font-mono-nums mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {storageStats.quotaBytes > 0 ? formatBytes(storageStats.quotaBytes) : '—'}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-2 dark:border-slate-800">
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/60">
                  <span className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <User className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                    {pickLang(lang, 'جهة البارتيكلي', 'Espace Particulier', 'Personal space')}
                  </span>
                  <span className="font-mono-nums text-xs font-bold text-slate-900 dark:text-white">
                    {spaceStats.personal.count} · {formatBytes(spaceStats.personal.bytes)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-amber-50/70 px-3.5 py-2.5 dark:bg-amber-950/30">
                  <span className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <Store className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                    {pickLang(lang, 'جهة البروفيسيونال', 'Espace Professionnel', 'Pro space')}
                  </span>
                  <span className="font-mono-nums text-xs font-bold text-amber-950 dark:text-amber-100">
                    {spaceStats.pro.count} · {formatBytes(spaceStats.pro.bytes)}
                  </span>
                </div>
              </div>
            </section>

            {/* Real Cloud Sync (Firebase Firestore) Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    <Cloud className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {pickLang(
                        lang,
                        'التخزين السحابي والمزامنة (Cloud Sync)',
                        'Synchronisation Cloud (Firebase)',
                        'Cloud Storage & Sync (Firebase)'
                      )}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {pickLang(
                        lang,
                        'مزامنة مشفّرة لملفاتك ووثائقك عبر خوادم Google Cloud للوصول إليها من أي جهاز آخر.',
                        'Synchronisation chiffrée de vos dossiers et documents via Google Cloud.',
                        'Encrypted sync for your folders and documents via Google Cloud.'
                      )}
                    </p>
                  </div>
                </div>

                {firebaseUser ? (
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignOut()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 px-3.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{pickLang(lang, 'تسجيل الخروج', 'Déconnexion', 'Sign out')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignIn()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>
                      {pickLang(lang, 'تسجيل الدخول بـ Google', 'Connexion Google', 'Sign in with Google')}
                    </span>
                  </button>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-2 dark:border-slate-800">
                <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/60">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {pickLang(lang, 'حالة الاتصال بالسحابة', 'État de connexion Cloud', 'Cloud status')}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-slate-900 dark:text-white">
                    {firebaseUser ? (
                      <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{firebaseUser.email || firebaseUser.displayName}</span>
                      </span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400">
                        {pickLang(
                          lang,
                          'غير متصل (اضغط زر تسجيل الدخول أعلاه)',
                          'Non connecté',
                          'Disconnected'
                        )}
                      </span>
                    )}
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/60">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {pickLang(lang, 'الوثائق المؤهلة للسحابة', 'Documents Cloud', 'Cloud documents')}
                  </p>
                  <p className="font-mono-nums mt-0.5 text-xs font-bold text-slate-900 dark:text-white">
                    {storageCounts.cloud + storageCounts.both}{' '}
                    {pickLang(lang, 'وثيقة محددة للسحابة', 'documents marqués', 'marked documents')}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={isSyncingCloud}
                  onClick={() => void handleSyncAllToCloud()}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <CloudUpload className="h-4 w-4" />
                  <span>
                    {isSyncingCloud
                      ? pickLang(lang, 'جاري المزامنة...', 'Synchronisation...', 'Syncing...')
                      : pickLang(
                          lang,
                          'مزامنة جميع الوثائق مع السحابة الآن',
                          'Synchroniser tout avec le Cloud',
                          'Sync all documents now'
                        )}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isSyncingCloud}
                  onClick={() => void handlePullFromCloud()}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {pickLang(
                      lang,
                      'استيراد الوثائق من السحابة',
                      'Importer depuis le Cloud',
                      'Import from Cloud'
                    )}
                  </span>
                </button>
              </div>
            </section>

            {/* Unified Smart Guard (Portable across apps) */}
            <section className="rounded-2xl border border-teal-200/80 bg-white p-5 dark:border-teal-900/60 dark:bg-slate-900">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {pickLang(
                        lang,
                        'الحارس الذكي الموحد (Smart Guard)',
                        'Smart Guard Unifié',
                        'Unified Smart Guard'
                      )}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {pickLang(
                        lang,
                        'نفس بوابة الحماية الموحدة (@1234#، القفل التلقائي، البصمة، GPS).',
                        'Même protection unifiée (@1234#, délai auto, biométrie, GPS).',
                        'Unified security shield (@1234#, auto lock, biometrics, GPS).'
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent(OPEN_SMART_GUARD_SETTINGS_EVENT))
                    }
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>{pickLang(lang, 'إعدادات الحارس', 'Configurer', 'Configure')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent(LOCK_SMART_GUARD_NOW_EVENT))
                    }
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Lock className="h-4 w-4" />
                    <span>{pickLang(lang, 'قفل الآن', 'Verrouiller', 'Lock now')}</span>
                  </button>
                </div>
              </div>
            </section>

            {/* PIN Security Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {pickLang(
                      lang,
                      'قفل الخزنة برمز سري (PIN)',
                      'Verrouillage par code PIN',
                      'Vault PIN lock'
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {settings.pinHash
                      ? pickLang(
                          lang,
                          'القفل مفعّل عند فتح التطبيق.',
                          'Le code PIN est activé.',
                          'PIN lock is active.'
                        )
                      : pickLang(
                          lang,
                          'أضف رمزاً من 4 أرقام لحماية وثائقك.',
                          'Ajoutez un code à 4 chiffres pour protéger vos documents.',
                          'Add a 4-digit PIN code to protect your documents.'
                        )}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSetPin} className="mt-4 flex flex-wrap items-center gap-2.5">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder={pickLang(
                    lang,
                    'أدخل 4 أرقام (مثال: 1234)',
                    '4 chiffres',
                    '4 digits'
                  )}
                  className="font-mono-nums min-h-[44px] w-48 rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  {settings.pinHash
                    ? pickLang(lang, 'تغيير الرمز', 'Modifier PIN', 'Change PIN')
                    : pickLang(lang, 'تفعيل القفل', 'Activer PIN', 'Enable PIN')}
                </button>
                {settings.pinHash && (
                  <button
                    type="button"
                    onClick={handleRemovePin}
                    className="min-h-[44px] rounded-xl border border-rose-200 px-4 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                  >
                    {pickLang(lang, 'إلغاء القفل', 'Désactiver', 'Disable')}
                  </button>
                )}
              </form>
            </section>

            {/* Backup & Restore */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {pickLang(
                  lang,
                  'النسخ الاحتياطي ونقل الهاتف',
                  'Sauvegarde & Restauration',
                  'Backup & Restore'
                )}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'احفظ نسخة كاملة من جميع ملفاتك ووثائقك في ملف واحد لنقله إلى هاتف جديد عند الحاجة.',
                  'Exportez tous vos dossiers et documents dans un fichier unique.',
                  'Export all your folders and documents into a single backup file.'
                )}
              </p>

              <input
                ref={restoreInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => handleImportBackup(e.target.files?.[0])}
              />

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <Download className="h-4 w-4" />
                  <span>
                    {pickLang(
                      lang,
                      'تصدير نسخة احتياطية',
                      'Exporter une sauvegarde',
                      'Export backup'
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Upload className="h-4 w-4" />
                  <span>
                    {pickLang(lang, 'استعادة من ملف', 'Importer une sauvegarde', 'Import backup')}
                  </span>
                </button>
              </div>
            </section>

            {/* Pro Security & Zero-Knowledge Encrypted Cloud Archive */}
            <ProSecuritySection
              settings={settings}
              lang={lang}
              onUpdateSettings={async (next) => {
                setSettings(next);
                await saveSettings(next);
              }}
              onRestoredData={async () => {
                const [updatedFolders, updatedDocs] = await Promise.all([
                  getAllFolders(),
                  getAllDocuments(),
                ]);
                setFolders(updatedFolders);
                setDocuments(updatedDocs);
                await refreshStorage();
              }}
              onNotify={showToast}
            />

            {/* Customize Banks & Providers Card */}
            <section className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {pickLang(
                      lang,
                      'البنوك والشركات المرتبطة',
                      'Banques & organismes choisis',
                      'Connected banks & providers'
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {pickLang(
                      lang,
                      'غيّر في أي وقت البنك أو لاميتيل أو شركة الكهرباء والإنترنت الظاهرة في تطبيقك.',
                      'Modifiez à tout moment votre banque, mutuelle, énergie ou opérateur.',
                      'Update your bank, health insurance, utility or telecom providers anytime.'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProviderPickerOpen(true)}
                className="min-h-[44px] shrink-0 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {pickLang(
                  lang,
                  'تغيير الشركة / الاختيارات',
                  'Changer mes organismes',
                  'Change my providers'
                )}
              </button>
            </section>

            {/* Launch Mode Preference */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {pickLang(
                      lang,
                      'طريقة فتح التطبيقات والروابط',
                      'Ouverture des applications & liens',
                      'App & link opening behavior'
                    )}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {pickLang(
                      lang,
                      'اختر هل تفضل فتح التطبيق المثبت على الهاتف أم الموقع أم السؤال في كل مرة.',
                      'Choisissez entre ouvrir l’app installée, le site web, ou demander à chaque fois.',
                      'Choose whether to open the installed app, website, or ask every time.'
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(
                  [
                    {
                      key: 'ask',
                      labelAr: 'السؤال في كل مرة',
                      labelFr: 'Demander à chaque fois',
                      labelEn: 'Ask every time',
                    },
                    {
                      key: 'app',
                      labelAr: 'فتح التطبيق مباشرة',
                      labelFr: 'Ouvrir l’app directement',
                      labelEn: 'Open app directly',
                    },
                    {
                      key: 'web',
                      labelAr: 'فتح الرابط في المتصفح',
                      labelFr: 'Ouvrir le lien web',
                      labelEn: 'Open in browser',
                    },
                  ] as const
                ).map((opt) => {
                  const active = (settings.launchPreference ?? 'ask') === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleChangeLaunchPreference(opt.key)}
                      className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {pickLang(lang, opt.labelAr, opt.labelFr, opt.labelEn)}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Preferences */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleToggleDarkMode}
                className="flex min-h-[56px] items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <span className="flex items-center gap-2.5">
                  {settings.darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  {settings.darkMode
                    ? pickLang(lang, 'التبديل للوضع النهاري', 'Mode clair', 'Switch to light mode')
                    : pickLang(lang, 'التبديل للوضع الليلي', 'Mode sombre', 'Switch to dark mode')}
                </span>
              </button>

              <div className="flex min-h-[56px] items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900">
                <LanguageDualSelector
                  lang={lang}
                  onSelectLanguage={(nextLang) => void handleSelectLanguage(nextLang)}
                />
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar: Mes Documents / Mes Photos / Mes Vidéos / Mes Audios / Réglages */}
      <nav className="pb-safe fixed right-0 bottom-0 left-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        <div className="grid h-[62px] grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => {
              setActiveTab('vault');
              setVaultWindow('documents');
              setVaultSection('folders');
              setSelectedFolderId(null);
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 px-1 ${
              activeTab === 'vault' && vaultWindow === 'documents'
                ? 'font-bold text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <FolderOpen className="h-4 w-4 shrink-0" />
            <span className="max-w-full truncate text-[10px]">
              {pickLang(lang, 'وثائقي', 'Mes Docs', 'My Docs')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('vault');
              setVaultWindow('photos');
              setSelectedFolderId(null);
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 px-1 ${
              activeTab === 'vault' && vaultWindow === 'photos'
                ? 'font-bold text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ImageIcon className="h-4 w-4 shrink-0" />
            <span className="max-w-full truncate text-[10px]">
              {pickLang(lang, 'صوري', 'Mes Photos', 'My Photos')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('vault');
              setVaultWindow('video');
              setSelectedFolderId(null);
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 px-1 ${
              activeTab === 'vault' && vaultWindow === 'video'
                ? 'font-bold text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Video className="h-4 w-4 shrink-0" />
            <span className="max-w-full truncate text-[10px]">
              {pickLang(lang, 'فيديوهاتي', 'Mes Vidéos', 'My Videos')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('vault');
              setVaultWindow('audio');
              setSelectedFolderId(null);
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 px-1 ${
              activeTab === 'vault' && vaultWindow === 'audio'
                ? 'font-bold text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Headphones className="h-4 w-4 shrink-0" />
            <span className="max-w-full truncate text-[10px]">
              {pickLang(lang, 'صوتياتي', 'Mes Audios', 'My Audios')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('settings');
              setSelectedFolderId(null);
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 px-1 ${
              activeTab === 'settings'
                ? 'font-bold text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span className="max-w-full truncate text-[10px]">
              {pickLang(lang, 'الإعدادات', 'Réglages', 'Settings')}
            </span>
          </button>
        </div>
      </nav>

      {/* Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-teal-900/25 backdrop-blur-xs">
          <div className="rounded-3xl border-2 border-dashed border-teal-700 bg-white px-8 py-6 text-center shadow-xl dark:bg-slate-900">
            <Sparkles className="mx-auto h-8 w-8 text-teal-700" />
            <p className="mt-2 text-base font-bold text-slate-900 dark:text-white">
              {pickLang(
                lang,
                'أفلت الوثيقة هنا لحفظها في الخزنة',
                'Déposez le document ici pour l’enregistrer',
                'Drop your document here to save'
              )}
            </p>
          </div>
        </div>
      )}

      {/* Modals */}
      <SaveDocumentSheet
        isOpen={saveSheetOpen}
        onClose={() => {
          setSaveSheetOpen(false);
          setSaveInitialFile(null);
          setSaveSourceApp(undefined);
          setSavePresetKind(undefined);
        }}
        folders={saveInitialFile ? folders : spaceFolders.length > 0 ? spaceFolders : folders}
        defaultFolderId={saveTargetFolderId || spaceFolders[0]?.id || ''}
        defaultStorageMode={settings.storageMode ?? 'phone'}
        sourceAppName={saveSourceApp}
        initialFile={saveInitialFile}
        presetKind={savePresetKind}
        lang={lang}
        onSave={handleSaveDocument}
      />

      <DocumentViewerModal
        doc={viewingDoc}
        folders={folders}
        lang={lang}
        onClose={() => setViewingDoc(null)}
        onUpdate={handleUpdateDocument}
        onDelete={handleDeleteDocument}
      />

      <FolderEditorModal
        isOpen={folderEditorOpen}
        folder={editingFolder}
        defaultSpace={activeSpace}
        nextOrder={spaceFolders.length + 1}
        lang={lang}
        onClose={() => setFolderEditorOpen(false)}
        onSave={handleSaveFolder}
        onDelete={editingFolder ? handleDeleteFolder : undefined}
      />

      <LaunchChoiceModal
        isOpen={Boolean(launchPrompt)}
        folder={launchPrompt?.folder ?? null}
        link={launchPrompt?.link ?? null}
        lang={lang}
        onClose={() => setLaunchPrompt(null)}
        onChoose={handleLaunchChoice}
      />

      <ServiceOnboardingModal
        isOpen={providerPickerOpen}
        folders={folders}
        lang={lang}
        onClose={() => setProviderPickerOpen(false)}
        onApplySelection={handleApplyProviderSelection}
      />

      <AccountProfileModal
        isOpen={accountModalOpen}
        profile={settings.accountProfile}
        settings={settings}
        onUpdateSettings={async (next) => {
          setSettings(next);
          await saveSettings(next);
        }}
        storageMode={settings.storageMode ?? 'phone'}
        onChangeStorageMode={handleChangeStorageMode}
        lang={lang}
        onClose={() => setAccountModalOpen(false)}
        onSave={handleSaveAccountProfile}
        onNotify={showToast}
      />

      <CreateDocumentModal
        isOpen={createDocOpen}
        folders={folders}
        defaultFolderId={selectedFolderId || spaceFolders[0]?.id || folders[0]?.id || ''}
        storageMode={settings.storageMode ?? 'phone'}
        accountProfile={settings.accountProfile}
        businessName={settings.proBusinessName}
        lang={lang}
        onClose={() => setCreateDocOpen(false)}
        onSaveToVault={handleSaveDocument}
        onOpenFullEditor={(mode, targetFolderId) => {
          setEditorInitialConfig({ mode, folderId: targetFolderId });
          setActiveTab('vault');
          setVaultWindow('documents');
          setSelectedFolderId(null);
          setVaultSection('editor');
        }}
        onOpenFullScanner={(targetFolderId) => {
          setScannerInitialFolderId(targetFolderId);
          setActiveTab('vault');
          setVaultWindow('documents');
          setSelectedFolderId(null);
          setVaultSection('scanner');
        }}
        onNotify={showToast}
      />


      {companionModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setCompanionModalOpen(false)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-slate-50 p-4 shadow-2xl sm:rounded-3xl dark:bg-slate-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between px-1">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {pickLang(
                  lang,
                  'خزنة مرافقة دائمة (Mes Documents)',
                  'Coffre compagnon permanent (Mes Documents)',
                  'Permanent companion vault (Mes Documents)'
                )}
              </h2>
              <button
                type="button"
                onClick={() => setCompanionModalOpen(false)}
                aria-label={pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <CompanionVaultCard
              settings={settings}
              folders={folders}
              documents={documents}
              lang={lang}
              onUpdateSettings={async (next) => {
                setSettings(next);
                await saveSettings(next);
              }}
              onRestoredData={handleRefreshRestoredData}
              onNotify={showToast}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function App() {
  const [guardAccount, setGuardAccount] = useState<GuardAccountSnapshot>({
    lang: 'ar',
    isSignedIn: false,
    profileComplete: false,
    fullName: '',
    phone: '',
    email: '',
    postalAddress: '',
  });

  useEffect(() => {
    void initializeVault()
      .then((init) => {
        const p = init.settings.accountProfile;
        setGuardAccount((prev) => ({
          ...prev,
          lang: init.settings.language ?? prev.lang,
          fullName: p?.fullName || prev.fullName,
          phone: p?.phone || prev.phone,
          email: p?.email || prev.email,
          postalAddress: p?.address || prev.postalAddress,
        }));
      })
      .catch(() => {});

    const unsub = onAuthStateChanged(auth, (user) => {
      setGuardAccount((prev) => ({
        ...prev,
        isSignedIn: Boolean(user),
        fullName: prev.fullName || user?.displayName || '',
        email: prev.email || user?.email || '',
      }));
    });
    return () => unsub();
  }, []);

  const handleRequestGoogleSignIn = useCallback(async () => {
    const user = await loginWithGoogle();
    setGuardAccount((prev) => ({
      ...prev,
      isSignedIn: true,
      email: user.email || prev.email,
      fullName: prev.fullName || user.displayName || '',
    }));
    return {
      email: user.email ?? undefined,
      name: user.displayName ?? undefined,
    };
  }, []);

  const handleSaveRecoveryProfile = useCallback(
    async (profile: {
      fullName: string;
      phone: string;
      email: string;
      postalCode: string;
    }) => {
      const init = await initializeVault();
      const existing = init.settings.accountProfile;
      const nextProfile: AccountProfile = {
        fullName: profile.fullName,
        avatarDataUrl: existing?.avatarDataUrl || '',
        phone: profile.phone,
        email: profile.email,
        country: existing?.country || '',
        address: profile.postalCode,
        updatedAt: Date.now(),
      };
      await saveSettings({
        ...init.settings,
        accountProfile: nextProfile,
      });
      setGuardAccount((prev) => ({
        ...prev,
        fullName: nextProfile.fullName || prev.fullName,
        phone: nextProfile.phone,
        email: nextProfile.email,
        postalAddress: nextProfile.address,
      }));
    },
    []
  );

  const handleGuardSelectLanguage = useCallback(async (nextLang: VaultLanguage) => {
    setGuardAccount((prev) => ({ ...prev, lang: nextLang }));
    document.documentElement.lang = nextLang;
    document.documentElement.dir = nextLang === 'ar' ? 'rtl' : 'ltr';
    window.dispatchEvent(new CustomEvent(APP_LANGUAGE_CHANGED_EVENT, { detail: nextLang }));
    try {
      const init = await initializeVault();
      if (init.settings.language !== nextLang) {
        await saveSettings({ ...init.settings, language: nextLang });
      }
    } catch {
      // ignore IndexedDB sync error during lock screen switch
    }
  }, []);

  return (
    <SmartGuardGate
      lang={guardAccount.lang}
      isSignedIn={guardAccount.isSignedIn}
      userName={guardAccount.fullName}
      userPhone={guardAccount.phone}
      userEmail={guardAccount.email}
      postalAddress={guardAccount.postalAddress}
      postalCode={extractPostalDigits(undefined, guardAccount.postalAddress)}
      onRequestGoogleSignIn={handleRequestGoogleSignIn}
      onSaveRecoveryProfile={handleSaveRecoveryProfile}
      onSelectLanguage={(nextLang) => void handleGuardSelectLanguage(nextLang)}
      appName="MyDoc Vault"
      hideBottomDock
      gateSuspended={!guardAccount.isSignedIn || !guardAccount.profileComplete}
    >
      <VaultApp onGuardAccountChange={setGuardAccount} />
    </SmartGuardGate>
  );
}

export default App;
