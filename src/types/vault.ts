export type FolderIconKey =
  | 'health'
  | 'caf'
  | 'mutuelle'
  | 'police'
  | 'bank'
  | 'car'
  | 'travel'
  | 'electricity'
  | 'internet'
  | 'home'
  | 'work'
  | 'taxes'
  | 'store'
  | 'users'
  | 'transport'
  | 'fuel'
  | 'school'
  | 'justice'
  | 'mail'
  | 'city'
  | 'retirement'
  | 'folder';

export type VaultSpace = 'personal' | 'pro';
export type VaultWindow = 'documents' | 'photos' | 'video' | 'audio';
export type StorageLocationMode = 'phone' | 'cloud' | 'both';

export type FolderColorKey =
  | 'teal'
  | 'sky'
  | 'indigo'
  | 'slate'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'cyan'
  | 'violet';

export type LaunchPreference = 'ask' | 'app' | 'web';

export interface AppLink {
  id: string;
  labelAr: string;
  labelFr: string;
  url: string;
  androidPackage?: string;
  appScheme?: string;
  note?: string;
}

export interface VaultFolder {
  id: string;
  space?: VaultSpace;
  nameAr: string;
  nameFr: string;
  description: string;
  icon: FolderIconKey;
  color: FolderColorKey;
  links: AppLink[];
  order: number;
  createdAt: number;
}

export interface VaultDocument {
  id: string;
  folderId: string;
  title: string;
  fileName: string;
  mimeType: string;
  mediaKind?: 'document' | 'photo' | 'video' | 'audio';
  size: number;
  blob: Blob;
  notes?: string;
  expiryDate?: string;
  pinned?: boolean;
  sourceAppName?: string;
  storageLocation?: StorageLocationMode;
  createdAt: number;
  updatedAt: number;
}

export interface PendingCaptureTarget {
  folderId: string;
  appName: string;
  openedAt: number;
}

export interface SharedInboxItem {
  id: number;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  shareTitle?: string;
  shareText?: string;
  receivedAt: number;
}

export interface TrustedLocation {
  lat: number;
  lng: number;
  radiusKm: number;
  savedAt: number;
}

export interface AccountProfile {
  fullName?: string;
  avatarDataUrl?: string;
  phone: string;
  email: string;
  country: string;
  address: string;
  updatedAt?: number;
}

export type VaultLanguage = 'ar' | 'fr' | 'en' | 'es' | 'de' | 'it' | 'pt' | 'nl' | 'tr';

export interface VaultSettings {
  pinHash: string | null;
  darkMode: boolean;
  language: VaultLanguage;
  launchPreference?: LaunchPreference;
  biometricCredentialId?: string | null;
  trustedLocation?: TrustedLocation | null;
  requireLocationToUnlock?: boolean;
  deviceKeyFingerprint?: string | null;
  providersConfigured?: boolean;
  activeSpace?: VaultSpace;
  proBusinessName?: string;
  autoLockMinutes?: number;
  barcodePassHash?: string | null;
  barcodePassToken?: string | null;
  requireBarcodeToUnlock?: boolean;
  companionFolderName?: string | null;
  lastCompanionSyncAt?: number | null;
  storageMode?: StorageLocationMode;
  accountProfile?: AccountProfile;
}

export interface StorageStats {
  usedBytes: number;
  quotaBytes: number;
  isPersisted: boolean;
}
