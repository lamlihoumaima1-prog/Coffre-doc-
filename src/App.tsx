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
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderSync,
  HardDrive,
  Headphones,
  Image as ImageIcon,
  Languages,
  Layers,
  Lock,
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
  getAppLaunchHref,
  hasNativeAppSupport,
  launchNativeApp,
  launchWebLink,
} from './lib/appLauncher';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { FolderIconBadge } from './components/FolderIconBadge';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SaveDocumentSheet } from './components/SaveDocumentSheet';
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
import {
  ProviderSetupContent,
  ServiceOnboardingModal,
} from './components/ServiceOnboardingModal';

type ActiveTab = 'vault' | 'links' | 'settings';
type VaultSection = 'folders' | 'scanner' | 'editor';

function VaultApp() {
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
            (settings.language === 'ar'
              ? 'مشاركة من الإيميل / الهاتف'
              : 'Partagé depuis e-mail / appareil')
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
          lang === 'ar' ? 'فتح مباشر من ملفات الجهاز' : 'Ouvert depuis vos fichiers'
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
      appName: lang === 'ar' ? link.labelAr : link.labelFr,
      openedAt: Date.now(),
    };
    setPendingCapture(target);
    void setPendingCaptureTarget(target);
  };

  const handleOpenExternalApp = (folder: VaultFolder, link: AppLink) => {
    if (!link.url) {
      handleOpenSaveSheet(folder.id, lang === 'ar' ? link.labelAr : link.labelFr);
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

  const handleOpenSaveSheet = (folderId?: string, sourceApp?: string, initialFile?: File | null) => {
    setSaveTargetFolderId(folderId || selectedFolderId || folders[0]?.id || '');
    setSaveSourceApp(sourceApp);
    setSaveInitialFile(initialFile ?? null);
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
      return lang === 'ar' ? 'سحابية' : 'Cloud';
    }
    if (resolved === 'both') {
      return lang === 'ar' ? 'الهاتف + السحابة' : 'Téléphone + Cloud';
    }
    return lang === 'ar' ? 'في الهاتف' : 'Téléphone';
  };

  const handleChangeStorageMode = async (mode: StorageLocationMode) => {
    const next: VaultSettings = { ...settings, storageMode: mode };
    setSettings(next);
    await saveSettings(next);
    if ((mode === 'cloud' || mode === 'both') && !firebaseUser) {
      showToast(
        'ok',
        lang === 'ar'
          ? 'تم تفعيل وضع السحابة! سجل دخولك بحساب Google لمزامنة الوثائق سحابياً.'
          : 'Mode Cloud sélectionné ! Connectez-vous avec Google pour synchroniser.'
      );
    } else {
      const label =
        mode === 'cloud'
          ? lang === 'ar'
            ? 'سحابية'
            : 'Cloud'
          : mode === 'both'
            ? lang === 'ar'
              ? 'الهاتف + السحابة معاً'
              : 'Téléphone + Cloud'
            : lang === 'ar'
              ? 'في الهاتف فقط'
              : 'Téléphone uniquement';
      showToast(
        'ok',
        lang === 'ar'
          ? `تم ضبط خانة الذاكرة على: ${label}`
          : `Mode de stockage réglé sur : ${label}`
      );
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      const user = await loginWithGoogle();
      showToast(
        'ok',
        lang === 'ar'
          ? `تم ربط حساب السحابة بنجاح: ${user.email || user.displayName}`
          : `Connecté au Cloud : ${user.email || user.displayName}`
      );
    } catch {
      showToast(
        'err',
        lang === 'ar' ? 'تعذر تسجيل الدخول بحساب Google' : 'Connexion Google échouée'
      );
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await logoutFirebase();
      showToast(
        'ok',
        lang === 'ar' ? 'تم تسجيل الخروج من السحابة' : 'Déconnecté du Cloud'
      );
    } catch {
      showToast('err', lang === 'ar' ? 'فشل تسجيل الخروج' : 'Déconnexion échouée');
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
        lang === 'ar'
          ? `تمت مزامنة ${syncedCount} وثيقة سحابياً مع حساب ${firebaseUser.email}`
          : `${syncedCount} documents synchronisés sur le Cloud (${firebaseUser.email})`
      );
    } catch {
      showToast(
        'err',
        lang === 'ar' ? 'حدث خطأ أثناء المزامنة السحابية' : 'Erreur de synchronisation Cloud'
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
          lang === 'ar' ? 'لا توجد وثائق في السحابة حالياً' : 'Aucun document sur le Cloud'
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
        lang === 'ar'
          ? `تم استيراد ${imported} وثيقة من السحابة بنجاح`
          : `${imported} documents importés depuis le Cloud`
      );
    } catch {
      showToast(
        'err',
        lang === 'ar' ? 'فشل استيراد الوثائق من السحابة' : 'Échec d’import Cloud'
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

    showToast(
      'ok',
      cloudSynced
        ? lang === 'ar'
          ? `تم حفظ "${docToSave.title}" في الهاتف وتمت مزامنته سحابياً بنجاح!`
          : `"${docToSave.title}" enregistré et synchronisé sur le Cloud !`
        : (docToSave.storageLocation === 'cloud' || docToSave.storageLocation === 'both') && !firebaseUser
          ? lang === 'ar'
            ? `تم حفظ "${docToSave.title}" في الهاتف. سجل دخولك بـ Google لتفعيل المزامنة السحابية.`
            : `"${docToSave.title}" enregistré localement. Connectez-vous avec Google pour synchroniser.`
          : mirrorStatus === 'synced'
            ? lang === 'ar'
              ? `تم حفظ "${docToSave.title}" في ملف ${folderObj?.nameAr ?? ''} + نسخة في Mes Documents`
              : `"${docToSave.title}" enregistré dans ${folderObj?.nameFr ?? ''} + copié dans Mes Documents`
            : lang === 'ar'
              ? `تم حفظ "${docToSave.title}" في ملف ${folderObj?.nameAr ?? ''}`
              : `"${docToSave.title}" enregistré dans ${folderObj?.nameFr ?? ''}`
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
    showToast('ok', lang === 'ar' ? 'تم حذف الوثيقة من الخزنة' : 'Document supprimé');
  };

  const handleSaveFolder = async (folder: VaultFolder) => {
    await saveFolder(folder);
    const updatedFolders = await getAllFolders();
    setFolders(updatedFolders);
    showToast('ok', lang === 'ar' ? 'تم حفظ الملف بنجاح' : 'Dossier enregistré');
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
      lang === 'ar'
        ? 'تم تحديث قائمة بنوكك ومؤسساتك بنجاح'
        : 'Vos banques et organismes ont été mis à jour'
    );
  };

  const handleSkipProviderSetup = async () => {
    const legacyDefaults = new Set([
      'link-mutuelle-alan',
      'link-mutuelle-harmonie',
      'link-bank-ca',
      'link-bank-bnp',
      'link-bank-lbp',
      'link-bank-bourso',
      'link-edf',
      'link-engie',
      'link-free',
      'link-orange',
      'link-sfr',
      'link-bouygues',
    ]);

    let foldersChanged = false;
    for (const folder of folders) {
      const cleaned = folder.links.filter((l) => !legacyDefaults.has(l.id));
      if (cleaned.length !== folder.links.length) {
        await saveFolder({ ...folder, links: cleaned });
        foldersChanged = true;
      }
    }
    if (foldersChanged) {
      setFolders(await getAllFolders());
    }

    const nextSettings: VaultSettings = {
      ...settings,
      providersConfigured: true,
    };
    setSettings(nextSettings);
    await saveSettings(nextSettings);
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
    showToast('ok', lang === 'ar' ? 'تم حذف الملف' : 'Dossier supprimé');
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
        lang === 'ar' ? 'يرجى إدخال 4 أرقام فقط' : 'Veuillez saisir exactement 4 chiffres'
      );
      return;
    }
    const pinHash = await hashPin(newPin);
    const next = { ...settings, pinHash };
    setSettings(next);
    await saveSettings(next);
    setNewPin('');
    showToast('ok', lang === 'ar' ? 'تم تفعيل رمز القفل بنجاح' : 'Code PIN activé');
  };

  const handleRemovePin = async () => {
    const next = { ...settings, pinHash: null };
    setSettings(next);
    await saveSettings(next);
    showToast('ok', lang === 'ar' ? 'تم إلغاء رمز القفل' : 'Code PIN désactivé');
  };

  const handleToggleDarkMode = async () => {
    const next = { ...settings, darkMode: !settings.darkMode };
    setSettings(next);
    await saveSettings(next);
  };

  const handleToggleLanguage = async () => {
    const next: VaultSettings = {
      ...settings,
      language: settings.language === 'ar' ? 'fr' : 'ar',
    };
    setSettings(next);
    await saveSettings(next);
  };

  const handleSelectLanguage = async (nextLang: 'ar' | 'fr') => {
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
      showToast('ok', lang === 'ar' ? 'تم تنزيل النسخة الاحتياطية' : 'Sauvegarde téléchargée');
    } catch {
      showToast('err', lang === 'ar' ? 'فشل تصدير النسخة الاحتياطية' : 'Échec de l’export');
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
        lang === 'ar'
          ? `تمت استعادة ${res.foldersCount} ملف و ${res.documentsCount} وثيقة`
          : `${res.foldersCount} dossiers et ${res.documentsCount} documents restaurés`
      );
    } catch {
      showToast('err', lang === 'ar' ? 'ملف النسخة الاحتياطية غير صالح' : 'Fichier invalide');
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
      lang === 'ar' ? 'تم حفظ بيانات الحساب بنجاح' : 'Profil du compte enregistré'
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
          (folder.nameAr.toLowerCase().includes(q) || folder.nameFr.toLowerCase().includes(q)))
      );
    });
  }, [searchQuery, spaceDocuments, spaceFolders]);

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

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-slate-200 border-t-teal-700" />
          <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-400">
            جاري فتح الخزنة...
          </p>
        </div>
      </div>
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
      {/* Top Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Brand Title */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('vault');
              setSelectedFolderId(null);
            }}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-right focus-visible:outline-2 focus-visible:outline-teal-700"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
              {lang === 'ar' ? 'خزنة وثائقي' : 'MyDoc Vault'}
            </span>
          </button>

          {/* Zone 2: Desktop Navigation Links */}
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 lg:flex dark:text-slate-300">
            <button
              type="button"
              onClick={() => {
                setActiveTab('vault');
                setVaultWindow('documents');
                setVaultSection('folders');
                setSelectedFolderId(null);
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-white ${
                activeTab === 'vault' && vaultSection === 'folders'
                  ? 'border-b-2 border-teal-700 font-semibold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : ''
              }`}
            >
              {lang === 'ar' ? 'ملفاتي' : 'Dossiers'}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('vault');
                setVaultWindow('documents');
                setVaultSection('scanner');
                setSelectedFolderId(null);
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-white ${
                activeTab === 'vault' && vaultSection === 'scanner'
                  ? 'border-b-2 border-teal-700 font-semibold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : ''
              }`}
            >
              {lang === 'ar' ? 'تصوير' : 'Scanner'}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('settings');
                setSelectedFolderId(null);
              }}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-slate-900 dark:hover:text-white ${
                activeTab === 'settings'
                  ? 'border-b-2 border-teal-700 font-semibold text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : ''
              }`}
            >
              {lang === 'ar' ? 'الإعدادات' : 'Réglages'}
            </button>
          </nav>

          {/* Zone 3: Primary Action + Install */}
          <div className="flex shrink-0 items-center gap-2">
            <PWAInstallButton lang={lang} />
            {vaultLockConfigured && (
              <button
                type="button"
                onClick={() => setIsUnlocked(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                title={lang === 'ar' ? 'قفل الخزنة الآن' : 'Verrouiller'}
              >
                <Lock className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                handleOpenSaveSheet(selectedFolderId || spaceFolders[0]?.id || folders[0]?.id)
              }
              className="hidden min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 sm:inline-flex dark:bg-teal-700 dark:hover:bg-teal-600"
            >
              <Plus className="h-4 w-4" />
              <span>{lang === 'ar' ? 'حفظ وثيقة' : 'Ajouter'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-5 sm:px-6 lg:pb-12">
        {/* Top Utility Strip: 100% Offline Status + Instant Language Switcher */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            aria-label={lang === 'ar' ? 'حسابي' : 'Mon compte'}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-900 transition-colors hover:border-teal-600 hover:bg-teal-50/60 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:border-teal-500"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
              {settings.accountProfile?.avatarDataUrl ? (
                <img
                  src={settings.accountProfile.avatarDataUrl}
                  alt={
                    settings.accountProfile.fullName ||
                    (lang === 'ar' ? 'حسابي' : 'Mon compte')
                  }
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <User className="h-3.5 w-3.5" />
              )}
            </span>
            <span className="max-w-[140px] truncate whitespace-nowrap">
              {settings.accountProfile?.fullName?.trim() ||
                (lang === 'ar' ? 'حسابي' : 'Mon compte')}
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex shrink-0 items-center gap-1.5">
              <Languages className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span className="sr-only">
                {lang === 'ar' ? 'لغة التطبيق' : 'Langue de l’application'}
              </span>
              <select
                aria-label={lang === 'ar' ? 'لغة التطبيق' : 'Langue de l’application'}
                value={lang}
                onChange={(e) => void handleSelectLanguage(e.target.value as 'ar' | 'fr')}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="ar">العربية</option>
                <option value="fr">Français</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => setCompanionModalOpen(true)}
              aria-label={
                lang === 'ar'
                  ? 'خزنة مرافقة دائمة (Mes Documents)'
                  : 'Coffre compagnon permanent (Mes Documents)'
              }
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-xs font-bold transition-colors ${
                settings.companionFolderName
                  ? 'border-teal-700/50 bg-teal-50 text-teal-900 hover:bg-teal-100/70 dark:border-teal-500/50 dark:bg-teal-950/60 dark:text-teal-200'
                  : 'border-slate-200 bg-slate-50 text-slate-900 hover:border-teal-600 hover:bg-teal-50/60 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:border-teal-500'
              }`}
            >
              <FolderSync className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              <span className="max-w-[150px] truncate">
                {settings.companionFolderName
                  ? settings.companionFolderName
                  : lang === 'ar'
                    ? 'خزنة مرافقة'
                    : 'Coffre compagnon'}
              </span>
            </button>
          </div>
        </div>

        {!isOnline && (
          <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <span>{lang === 'ar' ? 'بدون إنترنت' : 'Hors ligne'}</span>
          </div>
        )}

        {(settings.storageMode === 'cloud' || settings.storageMode === 'both') && !firebaseUser && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-teal-200/80 bg-teal-50/90 px-3 py-2 text-xs dark:border-teal-900/60 dark:bg-teal-950/50">
            <span className="flex items-center gap-2 font-semibold text-teal-900 dark:text-teal-200">
              <Cloud className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
              {lang === 'ar' ? 'السحابة غير متصلة' : 'Cloud non connecté'}
            </span>
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              className="shrink-0 rounded-xl bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-800"
            >
              {lang === 'ar' ? 'دخول Google' : 'Connexion Google'}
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
                  {lang === 'ar'
                    ? `هل قمت بتحميل شهادة من ${pendingCapture.appName}؟`
                    : `Vous avez téléchargé un document depuis ${pendingCapture.appName} ?`}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {lang === 'ar'
                    ? `سيتم حفظها تلقائياً داخل ملف "${pendingFolder.nameAr}" في ذاكرة الهاتف.`
                    : `Il sera classé directement dans "${pendingFolder.nameFr}".`}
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
                {lang === 'ar'
                  ? `حفظ في ملف ${pendingFolder.nameAr}`
                  : `Enregistrer dans ${pendingFolder.nameFr}`}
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

        {/* Clean 4-Tab Bar: Documents / Photos / Video / Audio */}
        {activeTab === 'vault' && vaultSection === 'folders' && !selectedFolder && (
          <div
            role="tablist"
            aria-label={lang === 'ar' ? 'الأقسام' : 'Catégories'}
            className="mb-5 grid grid-cols-4 gap-1.5 rounded-2xl border border-slate-200 bg-slate-100/90 p-1.5 dark:border-slate-800 dark:bg-slate-900"
          >
            {(
              [
                { id: 'documents' as VaultWindow, icon: FileText, ar: 'الوثائق', fr: 'Docs' },
                { id: 'photos' as VaultWindow, icon: ImageIcon, ar: 'الصور', fr: 'Photos' },
                { id: 'video' as VaultWindow, icon: Video, ar: 'الفيديو', fr: 'Vidéos' },
                { id: 'audio' as VaultWindow, icon: Headphones, ar: 'الصوت', fr: 'Audio' },
              ] as const
            ).map((win) => {
              const Icon = win.icon;
              const active = vaultWindow === win.id;
              return (
                <button
                  key={win.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setVaultWindow(win.id);
                    setSelectedFolderId(null);
                  }}
                  className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-bold transition-colors sm:flex-row sm:gap-2 ${
                    active
                      ? 'bg-white text-teal-800 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{lang === 'ar' ? win.ar : win.fr}</span>
                </button>
              );
            })}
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
                <span>{lang === 'ar' ? 'رجوع للملفات' : 'Retour aux dossiers'}</span>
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
            {/* Simple Action Row: Search + Scan + New Folder */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={lang === 'ar' ? 'بحث...' : 'Rechercher...'}
                  className="min-h-[46px] w-full rounded-2xl border border-slate-200 bg-white pr-10 pl-4 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVaultSection('scanner')}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-teal-700 px-5 text-sm font-bold text-white hover:bg-teal-800 sm:flex-initial"
                >
                  <Camera className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'تصوير' : 'Scanner'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingFolder(null);
                    setFolderEditorOpen(true);
                  }}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-800 hover:bg-slate-50 sm:flex-initial dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FolderPlus className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                  <span>{lang === 'ar' ? 'ملف جديد' : 'Nouveau'}</span>
                </button>
              </div>
            </div>



            {/* Search Results View */}
            {searchQuery.trim() ? (
              <section>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {lang === 'ar'
                      ? `نتائج البحث (${filteredDocuments.length})`
                      : `Résultats (${filteredDocuments.length})`}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    {lang === 'ar' ? 'مسح البحث' : 'Effacer'}
                  </button>
                </div>

                {filteredDocuments.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
                    <p className="text-sm text-slate-500">
                      {lang === 'ar'
                        ? 'لم يتم العثور على أي وثيقة مطابقة.'
                        : 'Aucun document trouvé.'}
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
                                <span>{folder ? (lang === 'ar' ? folder.nameAr : folder.nameFr) : ''}</span>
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
                      {lang === 'ar'
                        ? 'وثائق مثبتة أو قريبة الانتهاء'
                        : 'Documents épinglés ou à renouveler'}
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
                                      {lang === 'ar' ? 'منتهية' : 'Expiré'}
                                    </span>
                                  ) : exp.state === 'soon' ? (
                                    <span className="flex items-center gap-1 font-semibold text-amber-600">
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                      {lang === 'ar'
                                        ? `باقي ${exp.daysLeft} يوم`
                                        : `Dans ${exp.daysLeft} j`}
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1 text-teal-700 dark:text-teal-400">
                                      <Pin className="h-3.5 w-3.5" />
                                      {folder ? (lang === 'ar' ? folder.nameAr : folder.nameFr) : ''}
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
                    {spaceFolders.map((folder) => {
                      const folderDocs = docsByFolder.get(folder.id) ?? [];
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
                                {lang === 'ar' ? folder.nameAr : folder.nameFr}
                              </h3>
                              <p className="font-mono-nums mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                {lang === 'ar'
                                  ? `${folderDocs.length} ملف`
                                  : `${folderDocs.length} fichier${folderDocs.length > 1 ? 's' : ''}`}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenSaveSheet(folder.id)}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-teal-700 transition-colors hover:bg-teal-50 dark:border-slate-700 dark:text-teal-400 dark:hover:bg-teal-950/60"
                            aria-label={
                              lang === 'ar'
                                ? `إضافة إلى ${folder.nameAr}`
                                : `Ajouter à ${folder.nameFr}`
                            }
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
                    {lang === 'ar' ? selectedFolder.nameAr : selectedFolder.nameFr}
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedFolder.description || selectedFolder.nameFr}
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
                  {lang === 'ar' ? 'تعديل الملف والروابط' : 'Modifier'}
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenSaveSheet(selectedFolder.id)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Plus className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'إضافة وثيقة هنا' : 'Ajouter ici'}</span>
                </button>
              </div>
            </div>

            {/* Associated App Links (Auto-Route Back Here) */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {lang === 'ar'
                      ? `تطبيقات ومواقع ${selectedFolder.nameAr}`
                      : `Portails & Apps ${selectedFolder.nameFr}`}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar'
                      ? 'عند فتح الرابط وتحميل الشهادة والعودة، سيتم تجهيز الحفظ داخل هذا الملف مباشرة.'
                      : 'Ouvrez le portail puis revenez ici pour classer automatiquement votre attestation.'}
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
                  {lang === 'ar' ? '+ إضافة رابط' : '+ Ajouter lien'}
                </button>
              </div>

              {selectedFolder.links.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {lang === 'ar'
                    ? 'لا توجد روابط مضافة لهذا الملف بعد.'
                    : 'Aucun lien configuré pour ce dossier.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {selectedFolder.links.map((link) => {
                    if (!link.url) {
                      return (
                        <button
                          key={link.id}
                          type="button"
                          onClick={() =>
                            handleOpenSaveSheet(
                              selectedFolder.id,
                              lang === 'ar' ? link.labelAr : link.labelFr
                            )
                          }
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-600 hover:bg-teal-50/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <Plus className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                          <span>{lang === 'ar' ? link.labelAr : link.labelFr}</span>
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
                          <span>{lang === 'ar' ? link.labelAr : link.labelFr}</span>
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
                        <span>{lang === 'ar' ? link.labelAr : link.labelFr}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Documents inside this folder */}
            <section>
              <h2 className="mb-3 text-sm font-bold text-slate-800 dark:text-slate-200">
                {lang === 'ar'
                  ? `الوثائق المحفوظة (${(docsByFolder.get(selectedFolder.id) ?? []).length})`
                  : `Documents enregistrés (${(docsByFolder.get(selectedFolder.id) ?? []).length})`}
              </h2>

              {(docsByFolder.get(selectedFolder.id) ?? []).length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
                  <FileText className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {lang === 'ar'
                      ? `ملف ${selectedFolder.nameAr} فارغ حالياً`
                      : `Le dossier ${selectedFolder.nameFr} est vide`}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar'
                      ? 'ارفع ملف PDF أو التقط صورة لوثيقة ليتم حفظها في ذاكرة الهاتف.'
                      : 'Importez un PDF ou prenez une photo pour la conserver sur l’appareil.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleOpenSaveSheet(selectedFolder.id)}
                    className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{lang === 'ar' ? 'حفظ أول شهادة' : 'Enregistrer un document'}</span>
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
                                    {lang === 'ar' ? 'منتهية الصلاحية' : 'Expiré'}
                                  </span>
                                </>
                              )}
                              {exp.state === 'soon' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-semibold text-amber-600">
                                    {lang === 'ar'
                                      ? `تنتهي خلال ${exp.daysLeft} يوم`
                                      : `Expire dans ${exp.daysLeft} j`}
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
                  {lang === 'ar'
                    ? 'دليل التطبيقات والخدمات المرتبطة'
                    : 'Lanceur d’applications & portails'}
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'افتح حسابك في أي إدارة أو بنك، وعند عودتك بشهادة ستُحفظ مباشرة في ملفها المخصص.'
                    : 'Ouvrez votre banque ou administration : à votre retour, le certificat est orienté vers son dossier.'}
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
                    ? lang === 'ar'
                      ? 'إضافة بوابة أو ملف عمل'
                      : 'Ajouter un portail Pro'
                    : lang === 'ar'
                      ? 'تغيير البنك والشركات'
                      : 'Changer mes organismes'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {spaceFolders.map((folder) => (
                <div
                  key={folder.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <FolderIconBadge icon={folder.icon} color={folder.color} size="md" />
                      <div>
                        <h2 className="text-base font-bold text-slate-900 dark:text-white">
                          {lang === 'ar' ? folder.nameAr : folder.nameFr}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {lang === 'ar'
                            ? `الحفظ التلقائي في ملف ${folder.nameAr}`
                            : `Classement auto : ${folder.nameFr}`}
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
                      {lang === 'ar' ? 'تعديل' : 'Éditer'}
                    </button>
                  </div>

                  <div className="mt-4 space-y-2">
                    {folder.links.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        {lang === 'ar' ? 'لا توجد روابط بعد' : 'Aucun lien'}
                      </p>
                    ) : (
                      folder.links.map((link) => {
                        if (!link.url) {
                          return (
                            <button
                              key={link.id}
                              type="button"
                              onClick={() =>
                                handleOpenSaveSheet(
                                  folder.id,
                                  lang === 'ar' ? link.labelAr : link.labelFr
                                )
                              }
                              className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 text-right transition-colors hover:border-teal-600 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-teal-500"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                  {lang === 'ar' ? link.labelAr : link.labelFr}
                                </p>
                                <p className="truncate text-xs text-slate-500">
                                  {lang === 'ar'
                                    ? 'اضغط لحفظ وثيقة أو شهادة لهذا الحساب'
                                    : 'Enregistrer un document pour ce compte'}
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
                                  {lang === 'ar' ? link.labelAr : link.labelFr}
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
                                {lang === 'ar' ? link.labelAr : link.labelFr}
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
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: PROTECTION SYSTEM, STORAGE & BACKUP */}
        {activeTab === 'settings' && (
          <div className="mx-auto max-w-3xl space-y-6">
            <div className="border-b border-slate-200/80 pb-5 dark:border-slate-800">
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? 'نظام الحماية والذاكرة الثابتة'
                  : 'Système de protection & Mémoire persistante'}
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {lang === 'ar'
                  ? 'جميع وثائق البارتيكلي والبروفيسيونال مخزنة محلياً داخل جهازك مع تشفير وكود بار شخصي.'
                  : 'Vos documents Particulier et Pro restent stockés localement avec chiffrement et code-barres.'}
              </p>
            </div>

            {/* Account Profile Card (Photo, Phone, Email, Country, Address) */}
            <AccountProfileSection
              profile={settings.accountProfile}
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
                    {lang === 'ar'
                      ? 'خانات اختيار مكان الذاكرة'
                      : 'Choix de l’emplacement de mémoire'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar'
                      ? 'حدد أين تُحفظ وثائقك افتراضياً: في الهاتف، سحابية، أو في الهاتف والسحابة معاً.'
                      : 'Choisissez où enregistrer vos documents par défaut : téléphone, cloud ou les deux.'}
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
                      descAr: 'حفظ 100% محلي في الهاتف و Mes Documents بدون نت',
                      descFr: '100 % local sur l’appareil & Mes Documents sans internet',
                      count: storageCounts.phone,
                    },
                    {
                      mode: 'cloud' as StorageLocationMode,
                      icon: Cloud,
                      titleAr: 'سحابية',
                      titleFr: 'Stockage Cloud',
                      descAr: 'تجهيز وإرسال مشفّر إلى سحابتك (Google Drive / iCloud / OneDrive)',
                      descFr: 'Prépare l’envoi chiffré vers Google Drive / iCloud / OneDrive',
                      count: storageCounts.cloud,
                    },
                    {
                      mode: 'both' as StorageLocationMode,
                      icon: Layers,
                      titleAr: 'الهاتف + السحابة معاً',
                      titleFr: 'Téléphone + Cloud',
                      descAr: 'نسخة دائمة في الهاتف + نسخة للسحابة للحماية من الضياع',
                      descFr: 'Copie locale permanente + sauvegarde vers votre Cloud',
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
                          {item.count}{' '}
                          {lang === 'ar' ? 'وثيقة' : 'doc'}
                        </span>
                      </div>

                      <div className="mt-3">
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {lang === 'ar' ? item.titleAr : item.titleFr}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                          {lang === 'ar' ? item.descAr : item.descFr}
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
                      {lang === 'ar' ? 'حالة الذاكرة الثابتة في الهاتف' : 'Stockage persistant'}
                    </h2>
                    <div className="mt-0.5 flex items-center gap-2 text-xs">
                      {storageStats.isPersisted ? (
                        <span className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {lang === 'ar' ? 'ذاكرة ثابتة محمية مفعّلة' : 'Mémoire persistante active'}
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          {lang === 'ar' ? 'تخزين محلي على الجهاز' : 'Stockage local sur l’appareil'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-3 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'الوثائق المحفوظة' : 'Documents'}
                  </p>
                  <p className="font-mono-nums mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {documents.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'المساحة المستخدمة' : 'Espace utilisé'}
                  </p>
                  <p className="font-mono-nums mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {formatBytes(storageStats.usedBytes)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'السعة المتاحة' : 'Quota disponible'}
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
                    {lang === 'ar' ? 'جهة البارتيكلي' : 'Espace Particulier'}
                  </span>
                  <span className="font-mono-nums text-xs font-bold text-slate-900 dark:text-white">
                    {spaceStats.personal.count} · {formatBytes(spaceStats.personal.bytes)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-amber-50/70 px-3.5 py-2.5 dark:bg-amber-950/30">
                  <span className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <Store className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                    {lang === 'ar' ? 'جهة البروفيسيونال' : 'Espace Professionnel'}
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
                      {lang === 'ar'
                        ? 'التخزين السحابي والمزامنة (Cloud Sync)'
                        : 'Synchronisation Cloud (Firebase)'}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'ar'
                        ? 'مزامنة مشفّرة لملفاتك ووثائقك عبر خوادم Google Cloud للوصول إليها من أي جهاز آخر.'
                        : 'Synchronisation chiffrée de vos dossiers et documents via Google Cloud.'}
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
                    <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Déconnexion'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignIn()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>{lang === 'ar' ? 'تسجيل الدخول بـ Google' : 'Connexion Google'}</span>
                  </button>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-2 dark:border-slate-800">
                <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/60">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'حالة الاتصال بالسحابة' : 'État de connexion Cloud'}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-slate-900 dark:text-white">
                    {firebaseUser ? (
                      <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{firebaseUser.email || firebaseUser.displayName}</span>
                      </span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400">
                        {lang === 'ar'
                          ? 'غير متصل (اضغط زر تسجيل الدخول أعلاه)'
                          : 'Non connecté'}
                      </span>
                    )}
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/60">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'ar' ? 'الوثائق المؤهلة للسحابة' : 'Documents Cloud'}
                  </p>
                  <p className="font-mono-nums mt-0.5 text-xs font-bold text-slate-900 dark:text-white">
                    {storageCounts.cloud + storageCounts.both}{' '}
                    {lang === 'ar' ? 'وثيقة محددة للسحابة' : 'documents marqués'}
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
                      ? lang === 'ar'
                        ? 'جاري المزامنة...'
                        : 'Synchronisation...'
                      : lang === 'ar'
                        ? 'مزامنة جميع الوثائق مع السحابة الآن'
                        : 'Synchroniser tout avec le Cloud'}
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
                    {lang === 'ar'
                      ? 'استيراد الوثائق من السحابة'
                      : 'Importer depuis le Cloud'}
                  </span>
                </button>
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
                    {lang === 'ar' ? 'قفل الخزنة برمز سري (PIN)' : 'Verrouillage par code PIN'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {settings.pinHash
                      ? lang === 'ar'
                        ? 'القفل مفعّل عند فتح التطبيق.'
                        : 'Le code PIN est activé.'
                      : lang === 'ar'
                        ? 'أضف رمزاً من 4 أرقام لحماية وثائقك.'
                        : 'Ajoutez un code à 4 chiffres pour protéger vos documents.'}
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
                  placeholder={lang === 'ar' ? 'أدخل 4 أرقام (مثال: 1234)' : '4 chiffres'}
                  className="font-mono-nums min-h-[44px] w-48 rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  {settings.pinHash
                    ? lang === 'ar'
                      ? 'تغيير الرمز'
                      : 'Modifier PIN'
                    : lang === 'ar'
                      ? 'تفعيل القفل'
                      : 'Activer PIN'}
                </button>
                {settings.pinHash && (
                  <button
                    type="button"
                    onClick={handleRemovePin}
                    className="min-h-[44px] rounded-xl border border-rose-200 px-4 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                  >
                    {lang === 'ar' ? 'إلغاء القفل' : 'Désactiver'}
                  </button>
                )}
              </form>
            </section>

            {/* Backup & Restore */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'النسخ الاحتياطي ونقل الهاتف' : 'Sauvegarde & Restauration'}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'احفظ نسخة كاملة من جميع ملفاتك ووثائقك في ملف واحد لنقله إلى هاتف جديد عند الحاجة.'
                  : 'Exportez tous vos dossiers et documents dans un fichier unique.'}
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
                    {lang === 'ar' ? 'تصدير نسخة احتياطية' : 'Exporter une sauvegarde'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Upload className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'استعادة من ملف' : 'Importer une sauvegarde'}</span>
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
                    {lang === 'ar'
                      ? 'البنوك والشركات المرتبطة'
                      : 'Banques & organismes choisis'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar'
                      ? 'غيّر في أي وقت البنك أو لاميتيل أو شركة الكهرباء والإنترنت الظاهرة في تطبيقك.'
                      : 'Modifiez à tout moment votre banque, mutuelle, énergie ou opérateur.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProviderPickerOpen(true)}
                className="min-h-[44px] shrink-0 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {lang === 'ar' ? 'تغيير الشركة / الاختيارات' : 'Changer mes organismes'}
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
                    {lang === 'ar'
                      ? 'طريقة فتح التطبيقات والروابط'
                      : 'Ouverture des applications & liens'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar'
                      ? 'اختر هل تفضل فتح التطبيق المثبت على الهاتف أم الموقع أم السؤال في كل مرة.'
                      : 'Choisissez entre ouvrir l’app installée, le site web, ou demander à chaque fois.'}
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
                    },
                    {
                      key: 'app',
                      labelAr: 'فتح التطبيق مباشرة',
                      labelFr: 'Ouvrir l’app directement',
                    },
                    {
                      key: 'web',
                      labelAr: 'فتح الرابط في المتصفح',
                      labelFr: 'Ouvrir le lien web',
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
                      {lang === 'ar' ? opt.labelAr : opt.labelFr}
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
                  {lang === 'ar'
                    ? settings.darkMode
                      ? 'التبديل للوضع النهاري'
                      : 'التبديل للوضع الليلي'
                    : settings.darkMode
                      ? 'Mode clair'
                      : 'Mode sombre'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleLanguage}
                className="flex min-h-[56px] items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <span className="flex items-center gap-2.5">
                  <Languages className="h-4 w-4" />
                  {lang === 'ar' ? 'اللغة: العربية (تبديل للفرنسية)' : 'Langue : Français (Passer en Arabe)'}
                </span>
              </button>
            </section>
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Thumb Zone, compact height) */}
      <nav className="pb-safe fixed right-0 bottom-0 left-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        <div className="grid h-[60px] grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => {
              setActiveTab('vault');
              setVaultWindow('documents');
              setVaultSection('folders');
              setSelectedFolderId(null);
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 ${
              activeTab === 'vault' && vaultSection === 'folders'
                ? 'font-semibold text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <FolderOpen className="h-5 w-5" />
            <span className="text-[11px]">{lang === 'ar' ? 'ملفاتي' : 'Dossiers'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('vault');
              setVaultWindow('documents');
              setVaultSection('scanner');
              setSelectedFolderId(null);
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 ${
              activeTab === 'vault' && vaultSection === 'scanner'
                ? 'font-semibold text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Camera className="h-5 w-5" />
            <span className="text-[11px]">{lang === 'ar' ? 'تصوير' : 'Scanner'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleOpenSaveSheet(selectedFolderId || spaceFolders[0]?.id || folders[0]?.id)
            }
            className="flex h-full flex-col items-center justify-center gap-1 text-teal-700 dark:text-teal-400"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-700 text-white">
              <Plus className="h-4 w-4" />
            </div>
            <span className="text-[11px] font-semibold">
              {lang === 'ar' ? 'حفظ' : 'Ajouter'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('settings');
              setSelectedFolderId(null);
            }}
            className={`flex h-full flex-col items-center justify-center gap-1 ${
              activeTab === 'settings'
                ? 'font-semibold text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <SlidersHorizontal className="h-5 w-5" />
            <span className="text-[11px]">{lang === 'ar' ? 'الإعدادات' : 'Réglages'}</span>
          </button>
        </div>
      </nav>

      {/* Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-teal-900/25 backdrop-blur-xs">
          <div className="rounded-3xl border-2 border-dashed border-teal-700 bg-white px-8 py-6 text-center shadow-xl dark:bg-slate-900">
            <Sparkles className="mx-auto h-8 w-8 text-teal-700" />
            <p className="mt-2 text-base font-bold text-slate-900 dark:text-white">
              {lang === 'ar'
                ? 'أفلت الوثيقة هنا لحفظها في الخزنة'
                : 'Déposez le document ici pour l’enregistrer'}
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
        }}
        folders={saveInitialFile ? folders : spaceFolders.length > 0 ? spaceFolders : folders}
        defaultFolderId={saveTargetFolderId || spaceFolders[0]?.id || ''}
        defaultStorageMode={settings.storageMode ?? 'phone'}
        sourceAppName={saveSourceApp}
        initialFile={saveInitialFile}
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
                {lang === 'ar'
                  ? 'خزنة مرافقة دائمة (Mes Documents)'
                  : 'Coffre compagnon permanent (Mes Documents)'}
              </h2>
              <button
                type="button"
                onClick={() => setCompanionModalOpen(false)}
                aria-label={lang === 'ar' ? 'إغلاق' : 'Fermer'}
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
  return <VaultApp />;
}

export default App;
