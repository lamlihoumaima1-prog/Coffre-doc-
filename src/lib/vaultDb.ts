import { DEFAULT_FOLDERS } from '../data/defaultFolders';
import { DEFAULT_PRO_FOLDERS } from '../data/defaultProFolders';
import {
  AccountProfile,
  PendingCaptureTarget,
  SharedInboxItem,
  StorageStats,
  VaultDocument,
  VaultFolder,
  VaultSettings,
} from '../types/vault';

const DB_NAME = 'mydoc-vault-db';
const DB_VERSION = 1;
const SHARE_DB_NAME = 'mydoc-vault-share-inbox';

const DEFAULT_SETTINGS: VaultSettings = {
  pinHash: null,
  darkMode: false,
  language: 'ar',
  launchPreference: 'ask',
  activeSpace: 'personal',
  autoLockMinutes: 3,
  storageMode: 'phone',
  accountProfile: {
    fullName: '',
    avatarDataUrl: '',
    phone: '',
    email: '',
    country: '',
    address: '',
  },
};

function openVaultDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('folders')) {
        db.createObjectStore('folders', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('documents')) {
        const docStore = db.createObjectStore('documents', { keyPath: 'id' });
        docStore.createIndex('folderId', 'folderId', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txPromise<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openVaultDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      })
  );
}

export async function initializeVault(): Promise<{
  folders: VaultFolder[];
  documents: VaultDocument[];
  settings: VaultSettings;
  pendingCapture: PendingCaptureTarget | null;
}> {
  const initialized = await txPromise<{ key: string; value: boolean } | undefined>(
    'meta',
    'readonly',
    (s) => s.get('initialized')
  );

  if (!initialized?.value) {
    const db = await openVaultDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['folders', 'meta'], 'readwrite');
      const folderStore = tx.objectStore('folders');
      for (const folder of DEFAULT_FOLDERS) {
        folderStore.put({ ...folder, space: 'personal' });
      }
      for (const proFolder of DEFAULT_PRO_FOLDERS) {
        folderStore.put({ ...proFolder, space: 'pro' });
      }
      tx.objectStore('meta').put({ key: 'initialized', value: true });
      tx.objectStore('meta').put({ key: 'settings', value: DEFAULT_SETTINGS });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  }

  // Request persistent storage on the phone so browser does not auto-evict documents
  if (navigator.storage && navigator.storage.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // Ignore on browsers that restrict storage.persist
    }
  }

  const [rawFolders, documents, settingsRec, pendingRec] = await Promise.all([
    getAllFolders(),
    getAllDocuments(),
    txPromise<{ key: string; value: VaultSettings } | undefined>('meta', 'readonly', (s) =>
      s.get('settings')
    ),
    txPromise<{ key: string; value: PendingCaptureTarget | null } | undefined>(
      'meta',
      'readonly',
      (s) => s.get('pendingCapture')
    ),
  ]);

  // Auto-seed Pro folders for existing vaults that didn't have them yet
  let seededRawFolders = rawFolders;
  let needsReload = false;
  if (!rawFolders.some((f) => f.space === 'pro')) {
    await Promise.all(DEFAULT_PRO_FOLDERS.map((pf) => saveFolder({ ...pf, space: 'pro' })));
    needsReload = true;
  }

  // Auto-seed newly added default folders (Home, Admin Requests, Consumption, Transport, Fuel) once
  const seededExtra = await txPromise<{ key: string; value: boolean } | undefined>(
    'meta',
    'readonly',
    (s) => s.get('seeded_extra_personal_folders_v1')
  );
  if (!seededExtra?.value) {
    const existingIds = new Set(rawFolders.map((f) => f.id));
    const missingDefaults = DEFAULT_FOLDERS.filter((df) => !existingIds.has(df.id));
    if (missingDefaults.length > 0) {
      await Promise.all(missingDefaults.map((mf) => saveFolder({ ...mf, space: 'personal' })));
      needsReload = true;
    }
    await txPromise('meta', 'readwrite', (s) =>
      s.put({ key: 'seeded_extra_personal_folders_v1', value: true })
    );
  }

  // Auto-seed administration folders (Taxes, France Travail, Retraite, Mairie, Education, Justice, La Poste, Consulat, Assurances, Pro Chambers/Inspection/Mairie) once
  const seededAdminsV2 = await txPromise<{ key: string; value: boolean } | undefined>(
    'meta',
    'readonly',
    (s) => s.get('seeded_admin_folders_v2')
  );
  if (!seededAdminsV2?.value) {
    const currentSnapshot = needsReload ? await getAllFolders() : rawFolders;
    const existingIds = new Set(currentSnapshot.map((f) => f.id));
    const missingPersonal = DEFAULT_FOLDERS.filter((df) => !existingIds.has(df.id)).map((f) => ({
      ...f,
      space: 'personal' as const,
    }));
    const missingPro = DEFAULT_PRO_FOLDERS.filter((pf) => !existingIds.has(pf.id)).map((f) => ({
      ...f,
      space: 'pro' as const,
    }));
    const toAdd = [...missingPersonal, ...missingPro];
    if (toAdd.length > 0) {
      await Promise.all(toAdd.map((f) => saveFolder(f)));
      needsReload = true;
    }
    await txPromise('meta', 'readwrite', (s) =>
      s.put({ key: 'seeded_admin_folders_v2', value: true })
    );
  }

  if (needsReload) {
    seededRawFolders = await getAllFolders();
  }

  // Enrich default links with any newly added androidPackage IDs without overwriting custom links
  const defaultLinkMap = new Map(
    [...DEFAULT_FOLDERS, ...DEFAULT_PRO_FOLDERS].flatMap((df) =>
      df.links.map((l) => [l.id, l] as const)
    )
  );
  const folders = await Promise.all(
    seededRawFolders.map(async (folder) => {
      let changed = false;
      const space = folder.space ?? (folder.id.startsWith('pro-folder-') ? 'pro' : 'personal');
      if (folder.space !== space) {
        changed = true;
      }
      const updatedLinks = folder.links.map((lnk) => {
        const def = defaultLinkMap.get(lnk.id);
        if (def && !lnk.androidPackage && def.androidPackage) {
          changed = true;
          return { ...lnk, androidPackage: def.androidPackage };
        }
        return lnk;
      });
      if (changed) {
        const nextFolder = { ...folder, space, links: updatedLinks };
        await saveFolder(nextFolder);
        return nextFolder;
      }
      return { ...folder, space };
    })
  );

  return {
    folders: folders.sort((a, b) => a.order - b.order),
    documents: documents.sort((a, b) => b.createdAt - a.createdAt),
    settings: { ...DEFAULT_SETTINGS, ...(settingsRec?.value ?? {}) },
    pendingCapture: pendingRec?.value ?? null,
  };
}

export async function getAllFolders(): Promise<VaultFolder[]> {
  const list = await txPromise<VaultFolder[]>('folders', 'readonly', (s) => s.getAll());
  return list.sort((a, b) => a.order - b.order);
}

export async function saveFolder(folder: VaultFolder): Promise<void> {
  await txPromise('folders', 'readwrite', (s) => s.put(folder));
}

export async function deleteFolderAndDocs(folderId: string): Promise<void> {
  const docs = await getAllDocuments();
  const db = await openVaultDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['folders', 'documents'], 'readwrite');
    tx.objectStore('folders').delete(folderId);
    const docStore = tx.objectStore('documents');
    for (const d of docs) {
      if (d.folderId === folderId) {
        docStore.delete(d.id);
      }
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function getAllDocuments(): Promise<VaultDocument[]> {
  const docs = await txPromise<VaultDocument[]>('documents', 'readonly', (s) => s.getAll());
  return docs.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveDocument(doc: VaultDocument): Promise<void> {
  await txPromise('documents', 'readwrite', (s) => s.put(doc));
}

export async function deleteDocument(docId: string): Promise<void> {
  await txPromise('documents', 'readwrite', (s) => s.delete(docId));
}

export async function saveSettings(settings: VaultSettings): Promise<void> {
  await txPromise('meta', 'readwrite', (s) => s.put({ key: 'settings', value: settings }));
}

export async function setPendingCaptureTarget(target: PendingCaptureTarget | null): Promise<void> {
  await txPromise('meta', 'readwrite', (s) => s.put({ key: 'pendingCapture', value: target }));
}

export async function getStorageStats(): Promise<StorageStats> {
  let usedBytes = 0;
  let quotaBytes = 0;
  let isPersisted = false;

  if (navigator.storage) {
    try {
      if (navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        usedBytes = est.usage ?? 0;
        quotaBytes = est.quota ?? 0;
      }
      if (navigator.storage.persisted) {
        isPersisted = await navigator.storage.persisted();
      }
    } catch {
      // Ignore estimation failures
    }
  }

  return { usedBytes, quotaBytes, isPersisted };
}

export async function consumeSharedInbox(): Promise<SharedInboxItem[]> {
  return new Promise((resolve) => {
    const req = indexedDB.open(SHARE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('inbox')) {
        db.createObjectStore('inbox', { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('inbox')) {
        db.close();
        resolve([]);
        return;
      }
      const tx = db.transaction('inbox', 'readwrite');
      const store = tx.objectStore('inbox');
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const items = (getAllReq.result as SharedInboxItem[]) ?? [];
        if (items.length > 0) {
          store.clear();
        }
        tx.oncomplete = () => {
          db.close();
          resolve(items);
        };
      };
      getAllReq.onerror = () => {
        db.close();
        resolve([]);
      };
    };
    req.onerror = () => resolve([]);
  });
}

export async function hashPin(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`mydoc-vault:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

interface SerializedBackup {
  version: number;
  exportedAt: number;
  folders: VaultFolder[];
  documents: Array<Omit<VaultDocument, 'blob'> & { base64: string }>;
  accountProfile?: AccountProfile;
}

export async function exportVaultBackup(): Promise<Blob> {
  const [folders, documents, settingsMeta] = await Promise.all([
    getAllFolders(),
    getAllDocuments(),
    txPromise<{ key: string; value: VaultSettings } | undefined>('meta', 'readonly', (s) =>
      s.get('settings')
    ),
  ]);
  const serializedDocs = await Promise.all(
    documents.map(async (doc) => {
      const { blob, ...rest } = doc;
      const base64 = await blobToBase64(blob);
      return { ...rest, base64 };
    })
  );

  const payload: SerializedBackup = {
    version: 1,
    exportedAt: Date.now(),
    folders,
    documents: serializedDocs,
    accountProfile: settingsMeta?.value?.accountProfile,
  };

  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

export async function importVaultBackup(file: File): Promise<{
  foldersCount: number;
  documentsCount: number;
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as SerializedBackup;
  if (!parsed || !Array.isArray(parsed.folders) || !Array.isArray(parsed.documents)) {
    throw new Error('Invalid backup format');
  }

  const currentSettingsMeta = await txPromise<
    { key: string; value: VaultSettings } | undefined
  >('meta', 'readonly', (s) => s.get('settings'));

  const db = await openVaultDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['folders', 'documents', 'meta'], 'readwrite');
    const folderStore = tx.objectStore('folders');
    const docStore = tx.objectStore('documents');
    const metaStore = tx.objectStore('meta');

    for (const folder of parsed.folders) {
      folderStore.put(folder);
    }

    for (const doc of parsed.documents) {
      const { base64, ...rest } = doc;
      const blob = base64ToBlob(base64, rest.mimeType || 'application/octet-stream');
      docStore.put({ ...rest, blob });
    }

    if (parsed.accountProfile) {
      const mergedSettings: VaultSettings = {
        ...(currentSettingsMeta?.value ?? DEFAULT_SETTINGS),
        accountProfile: parsed.accountProfile,
      };
      metaStore.put({ key: 'settings', value: mergedSettings });
    }

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });

  return {
    foldersCount: parsed.folders.length,
    documentsCount: parsed.documents.length,
  };
}

export async function restoreVaultData(
  folders: VaultFolder[],
  documents: VaultDocument[]
): Promise<{ foldersCount: number; documentsCount: number }> {
  const db = await openVaultDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['folders', 'documents'], 'readwrite');
    const folderStore = tx.objectStore('folders');
    const docStore = tx.objectStore('documents');

    for (const folder of folders) {
      folderStore.put(folder);
    }
    for (const doc of documents) {
      docStore.put(doc);
    }

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });

  return {
    foldersCount: folders.length,
    documentsCount: documents.length,
  };
}
