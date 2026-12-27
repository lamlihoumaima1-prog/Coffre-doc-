import { VaultDocument, VaultFolder } from '../types/vault';
import { exportVaultBackup, getAllDocuments, getAllFolders, restoreVaultData } from './vaultDb';
import { exportEncryptedArchive } from './proSecurity';

export interface CompanionDirHandle {
  kind: 'directory';
  name: string;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<CompanionDirHandle>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<CompanionFileHandle>;
  values?: () => AsyncIterable<CompanionDirHandle | CompanionFileHandle>;
}

export interface CompanionFileHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<{
    write: (data: Blob | string) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

interface CompanionIndexEntry {
  docId: string;
  folderId: string;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  notes?: string;
  expiryDate?: string;
  pinned?: boolean;
  sourceAppName?: string;
  createdAt: number;
  updatedAt: number;
  relPath: string[];
}

interface CompanionIndexFile {
  format: 'mydoc-companion-index-v1';
  syncedAt: number;
  folders: VaultFolder[];
  entries: CompanionIndexEntry[];
}

const HANDLE_DB_NAME = 'mydoc-companion-handles';
const HANDLE_STORE = 'handles';
const HANDLE_KEY = 'mes-documents-dir';
const INDEX_FILE_NAME = 'mydoc-companion-index.json';

function openHandleDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getStoredHandle(): Promise<CompanionDirHandle | null> {
  const db = await openHandleDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HANDLE_STORE, 'readonly');
    const req = tx.objectStore(HANDLE_STORE).get(HANDLE_KEY);
    req.onsuccess = () => resolve((req.result as CompanionDirHandle | undefined) ?? null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function storeHandle(handle: CompanionDirHandle | null): Promise<void> {
  const db = await openHandleDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HANDLE_STORE, 'readwrite');
    const store = tx.objectStore(HANDLE_STORE);
    if (handle) {
      store.put(handle, HANDLE_KEY);
    } else {
      store.delete(HANDLE_KEY);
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

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

function sanitizeSegment(raw: string, fallback = 'Document'): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 80) || fallback;
}

function buildFolderSegments(folder?: VaultFolder): [string, string] {
  const isPro = folder?.space === 'pro';
  const rootName = isPro ? 'Professionnel-Pro' : 'Particulier-Perso';
  const folderLabel = folder
    ? sanitizeSegment(folder.nameFr || folder.nameAr, folder.id)
    : 'Divers';
  return [rootName, folderLabel];
}

function buildSafeDocFileName(doc: VaultDocument, usedNames: Set<string>): string {
  const original = sanitizeSegment(doc.fileName || doc.title, 'document.bin');
  if (!usedNames.has(original.toLowerCase())) {
    usedNames.add(original.toLowerCase());
    return original;
  }
  const dotIdx = original.lastIndexOf('.');
  const base = dotIdx > 0 ? original.slice(0, dotIdx) : original;
  const ext = dotIdx > 0 ? original.slice(dotIdx) : '';
  const suffix = doc.id.slice(-4);
  const candidate = `${base}-${suffix}${ext}`;
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

export async function getCompanionHandleStatus(): Promise<{
  supported: boolean;
  linked: boolean;
  folderName: string | null;
  permission: 'granted' | 'prompt' | 'denied' | 'unsupported';
  handle: CompanionDirHandle | null;
}> {
  const supported = isDirectoryPickerSupported();
  if (!supported) {
    return {
      supported: false,
      linked: false,
      folderName: null,
      permission: 'unsupported',
      handle: null,
    };
  }
  try {
    const handle = await getStoredHandle();
    if (!handle) {
      return {
        supported: true,
        linked: false,
        folderName: null,
        permission: 'prompt',
        handle: null,
      };
    }
    let permission: 'granted' | 'prompt' | 'denied' = 'granted';
    if (handle.queryPermission) {
      permission = await handle.queryPermission({ mode: 'readwrite' });
    }
    return {
      supported: true,
      linked: true,
      folderName: handle.name,
      permission,
      handle,
    };
  } catch {
    return {
      supported: true,
      linked: false,
      folderName: null,
      permission: 'prompt',
      handle: null,
    };
  }
}

export async function ensureCompanionPermission(
  handle: CompanionDirHandle,
  mode: 'read' | 'readwrite' = 'readwrite'
): Promise<boolean> {
  if (handle.queryPermission) {
    const current = await handle.queryPermission({ mode });
    if (current === 'granted') return true;
  }
  if (handle.requestPermission) {
    const next = await handle.requestPermission({ mode });
    return next === 'granted';
  }
  return true;
}

export async function linkCompanionDirectory(): Promise<CompanionDirHandle> {
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: {
        id?: string;
        mode?: 'read' | 'readwrite';
        startIn?: 'documents' | 'desktop' | 'downloads';
      }) => Promise<CompanionDirHandle>;
    }
  ).showDirectoryPicker;

  const handle = await picker({
    id: 'mydoc-companion-vault',
    mode: 'readwrite',
    startIn: 'documents',
  });

  const granted = await ensureCompanionPermission(handle, 'readwrite');
  if (!granted) {
    throw new Error('Permission denied for companion folder');
  }

  await storeHandle(handle);
  return handle;
}

export async function unlinkCompanionDirectory(): Promise<void> {
  await storeHandle(null);
}

async function resolveNestedDir(
  root: CompanionDirHandle,
  segments: string[],
  create: boolean
): Promise<CompanionDirHandle> {
  let current = root;
  for (const seg of segments) {
    current = await current.getDirectoryHandle(seg, { create });
  }
  return current;
}

async function writeBlobFile(
  dir: CompanionDirHandle,
  fileName: string,
  content: Blob | string
): Promise<void> {
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function syncAllToCompanion(
  foldersInput?: VaultFolder[],
  documentsInput?: VaultDocument[],
  explicitHandle?: CompanionDirHandle | null
): Promise<{
  syncedDocs: number;
  folderName: string;
  syncedAt: number;
}> {
  let handle = explicitHandle ?? (await getStoredHandle());
  if (!handle) {
    handle = await linkCompanionDirectory();
  }

  const permitted = await ensureCompanionPermission(handle, 'readwrite');
  if (!permitted) {
    throw new Error('Permission required for companion folder');
  }

  const [folders, documents] = await Promise.all([
    foldersInput ? Promise.resolve(foldersInput) : getAllFolders(),
    documentsInput ? Promise.resolve(documentsInput) : getAllDocuments(),
  ]);

  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const usedNamesPerDir = new Map<string, Set<string>>();
  const entries: CompanionIndexEntry[] = [];

  for (const folder of folders) {
    const segs = buildFolderSegments(folder);
    await resolveNestedDir(handle, segs, true);
  }

  for (const doc of documents) {
    const folder = folderMap.get(doc.folderId);
    const segs = buildFolderSegments(folder);
    const dirKey = segs.join('/');
    const usedSet = usedNamesPerDir.get(dirKey) ?? new Set<string>();
    usedNamesPerDir.set(dirKey, usedSet);

    const safeFileName = buildSafeDocFileName(doc, usedSet);
    const targetDir = await resolveNestedDir(handle, segs, true);
    await writeBlobFile(targetDir, safeFileName, doc.blob);

    entries.push({
      docId: doc.id,
      folderId: doc.folderId,
      title: doc.title,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      size: doc.size,
      notes: doc.notes,
      expiryDate: doc.expiryDate,
      pinned: doc.pinned,
      sourceAppName: doc.sourceAppName,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      relPath: [...segs, safeFileName],
    });
  }

  const syncedAt = Date.now();
  const indexPayload: CompanionIndexFile = {
    format: 'mydoc-companion-index-v1',
    syncedAt,
    folders,
    entries,
  };

  await writeBlobFile(
    handle,
    INDEX_FILE_NAME,
    new Blob([JSON.stringify(indexPayload, null, 2)], { type: 'application/json' })
  );

  return {
    syncedDocs: entries.length,
    folderName: handle.name,
    syncedAt,
  };
}

export async function tryAutoMirrorDocument(
  doc: VaultDocument,
  folder: VaultFolder | undefined,
  allFolders: VaultFolder[],
  allDocuments: VaultDocument[]
): Promise<'unlinked' | 'needs-permission' | 'synced'> {
  if (!isDirectoryPickerSupported()) return 'unlinked';
  try {
    const handle = await getStoredHandle();
    if (!handle) return 'unlinked';
    if (handle.queryPermission) {
      const perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') return 'needs-permission';
    }

    const segs = buildFolderSegments(folder);
    const targetDir = await resolveNestedDir(handle, segs, true);

    // Compute collision-safe names consistently across all documents
    const folderMap = new Map(allFolders.map((f) => [f.id, f]));
    const usedNames = new Map<string, Set<string>>();
    let docSafeName = sanitizeSegment(doc.fileName || doc.title, `${doc.id}.bin`);

    const entries: CompanionIndexEntry[] = allDocuments.map((d) => {
      const dFolder = folderMap.get(d.folderId);
      const dSegs = buildFolderSegments(dFolder);
      const key = dSegs.join('/');
      const set = usedNames.get(key) ?? new Set<string>();
      usedNames.set(key, set);
      const name = buildSafeDocFileName(d, set);
      if (d.id === doc.id) {
        docSafeName = name;
      }
      return {
        docId: d.id,
        folderId: d.folderId,
        title: d.title,
        fileName: d.fileName,
        mimeType: d.mimeType,
        size: d.size,
        notes: d.notes,
        expiryDate: d.expiryDate,
        pinned: d.pinned,
        sourceAppName: d.sourceAppName,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        relPath: [...dSegs, name],
      };
    });

    await writeBlobFile(targetDir, docSafeName, doc.blob);

    const indexPayload: CompanionIndexFile = {
      format: 'mydoc-companion-index-v1',
      syncedAt: Date.now(),
      folders: allFolders,
      entries,
    };

    await writeBlobFile(
      handle,
      INDEX_FILE_NAME,
      new Blob([JSON.stringify(indexPayload, null, 2)], { type: 'application/json' })
    );

    return 'synced';
  } catch {
    return 'needs-permission';
  }
}

async function readFileAtPath(
  root: CompanionDirHandle,
  relPath: string[]
): Promise<File | null> {
  try {
    let dir = root;
    for (let i = 0; i < relPath.length - 1; i++) {
      dir = await dir.getDirectoryHandle(relPath[i], { create: false });
    }
    const fileHandle = await dir.getFileHandle(relPath[relPath.length - 1], { create: false });
    return await fileHandle.getFile();
  } catch {
    return null;
  }
}

async function walkFilesRecursively(
  dir: CompanionDirHandle,
  prefix: string[] = [],
  depth = 0
): Promise<Array<{ path: string[]; file: File }>> {
  if (depth > 4 || !dir.values) return [];
  const results: Array<{ path: string[]; file: File }> = [];
  for await (const entry of dir.values()) {
    if (entry.kind === 'file') {
      if (entry.name === INDEX_FILE_NAME || entry.name.startsWith('.')) continue;
      const file = await entry.getFile();
      results.push({ path: [...prefix, entry.name], file });
    } else if (entry.kind === 'directory') {
      const sub = await walkFilesRecursively(entry, [...prefix, entry.name], depth + 1);
      results.push(...sub);
    }
  }
  return results;
}

export async function restoreFromCompanionDirectory(
  pickNewFolder = false
): Promise<{
  foldersCount: number;
  documentsCount: number;
  folderName: string;
}> {
  let handle = !pickNewFolder ? await getStoredHandle() : null;
  if (!handle) {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: {
          id?: string;
          mode?: 'read' | 'readwrite';
          startIn?: 'documents' | 'desktop' | 'downloads';
        }) => Promise<CompanionDirHandle>;
      }
    ).showDirectoryPicker;
    handle = await picker({
      id: 'mydoc-companion-vault',
      mode: 'readwrite',
      startIn: 'documents',
    });
  }

  const permitted = await ensureCompanionPermission(handle, 'readwrite');
  if (!permitted) {
    throw new Error('Permission denied');
  }
  await storeHandle(handle);

  // Try reading structured companion index first
  const indexFile = await readFileAtPath(handle, [INDEX_FILE_NAME]);
  if (indexFile) {
    const parsed = JSON.parse(await indexFile.text()) as CompanionIndexFile;
    if (parsed.format === 'mydoc-companion-index-v1') {
      const restoredDocs: VaultDocument[] = [];
      for (const entry of parsed.entries) {
        const diskFile = await readFileAtPath(handle, entry.relPath);
        if (!diskFile) continue;
        restoredDocs.push({
          id: entry.docId,
          folderId: entry.folderId,
          title: entry.title,
          fileName: entry.fileName,
          mimeType: entry.mimeType || diskFile.type || 'application/octet-stream',
          size: diskFile.size,
          blob: diskFile,
          notes: entry.notes,
          expiryDate: entry.expiryDate,
          pinned: entry.pinned,
          sourceAppName: entry.sourceAppName,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
        });
      }
      const counts = await restoreVaultData(parsed.folders, restoredDocs);
      return { ...counts, folderName: handle.name };
    }
  }

  // Fallback: import raw folder hierarchy from Mes Documents even without index JSON
  const discovered = await walkFilesRecursively(handle);
  const existingFolders = await getAllFolders();
  const folderByKey = new Map<string, VaultFolder>();
  const newFolders: VaultFolder[] = [...existingFolders];
  const newDocs: VaultDocument[] = [];

  for (const item of discovered) {
    const space = item.path[0]?.startsWith('Professionnel') ? 'pro' : 'personal';
    const subName =
      item.path.length >= 3 ? item.path[1] : item.path.length === 2 ? item.path[0] : handle.name;
    const key = `${space}:${subName}`;
    let folder = folderByKey.get(key);
    if (!folder) {
      folder = existingFolders.find(
        (f) => f.nameFr.toLowerCase() === subName.toLowerCase() || f.nameAr === subName
      );
      if (!folder) {
        folder = {
          id: `recovered-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          space,
          nameAr: subName,
          nameFr: subName,
          description: 'مستعاد من مجلد Mes Documents',
          icon: space === 'pro' ? 'store' : 'folder',
          color: space === 'pro' ? 'amber' : 'teal',
          links: [],
          order: newFolders.length + 1,
          createdAt: Date.now(),
        };
        newFolders.push(folder);
      }
      folderByKey.set(key, folder);
    }

    newDocs.push({
      id: `doc-rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      folderId: folder.id,
      title: item.file.name.replace(/\.[^.]+$/, ''),
      fileName: item.file.name,
      mimeType: item.file.type || 'application/octet-stream',
      size: item.file.size,
      blob: item.file,
      createdAt: item.file.lastModified || Date.now(),
      updatedAt: Date.now(),
    });
  }

  const counts = await restoreVaultData(newFolders, newDocs);
  return { ...counts, folderName: handle.name };
}

export async function restoreFromUploadedFolderFiles(
  fileList: FileList
): Promise<{ foldersCount: number; documentsCount: number }> {
  const files = Array.from(fileList);
  const indexFile = files.find((f) => f.name === INDEX_FILE_NAME);
  if (indexFile) {
    const parsed = JSON.parse(await indexFile.text()) as CompanionIndexFile;
    if (parsed.format === 'mydoc-companion-index-v1') {
      const byRelPath = new Map<string, File>();
      for (const f of files) {
        const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
        const parts = rel.split('/');
        // Strip leading root directory segment
        const tail = parts.length > 1 ? parts.slice(1).join('/') : rel;
        byRelPath.set(tail, f);
      }
      const restoredDocs: VaultDocument[] = [];
      for (const entry of parsed.entries) {
        const matched = byRelPath.get(entry.relPath.join('/'));
        if (!matched) continue;
        restoredDocs.push({
          id: entry.docId,
          folderId: entry.folderId,
          title: entry.title,
          fileName: entry.fileName,
          mimeType: entry.mimeType || matched.type || 'application/octet-stream',
          size: matched.size,
          blob: matched,
          notes: entry.notes,
          expiryDate: entry.expiryDate,
          pinned: entry.pinned,
          sourceAppName: entry.sourceAppName,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
        });
      }
      return restoreVaultData(parsed.folders, restoredDocs);
    }
  }

  const existingFolders = await getAllFolders();
  const folderByKey = new Map<string, VaultFolder>();
  const folders: VaultFolder[] = [...existingFolders];
  const docs: VaultDocument[] = [];

  for (const f of files) {
    if (f.name === INDEX_FILE_NAME || f.name.startsWith('.')) continue;
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const parts = rel.split('/');
    const space = parts[1]?.startsWith('Professionnel') ? 'pro' : 'personal';
    const folderLabel =
      parts.length >= 4 ? parts[2] : parts.length >= 3 ? parts[1] : 'Mes Documents';
    const key = `${space}:${folderLabel}`;
    let folder = folderByKey.get(key);
    if (!folder) {
      folder = existingFolders.find(
        (ef) => ef.nameFr.toLowerCase() === folderLabel.toLowerCase() || ef.nameAr === folderLabel
      );
      if (!folder) {
        folder = {
          id: `recovered-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          space,
          nameAr: folderLabel,
          nameFr: folderLabel,
          description: 'مستعاد من مجلد الجهاز',
          icon: space === 'pro' ? 'store' : 'folder',
          color: space === 'pro' ? 'amber' : 'teal',
          links: [],
          order: folders.length + 1,
          createdAt: Date.now(),
        };
        folders.push(folder);
      }
      folderByKey.set(key, folder);
    }

    docs.push({
      id: `doc-rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      folderId: folder.id,
      title: f.name.replace(/\.[^.]+$/, ''),
      fileName: f.name,
      mimeType: f.type || 'application/octet-stream',
      size: f.size,
      blob: f,
      createdAt: f.lastModified || Date.now(),
      updatedAt: Date.now(),
    });
  }

  return restoreVaultData(folders, docs);
}

export async function saveCompanionPackageToFiles(
  passphrase?: string,
  deviceFingerprint?: string | null
): Promise<'shared' | 'downloaded'> {
  const dateStr = new Date().toISOString().slice(0, 10);
  const blob = passphrase
    ? await exportEncryptedArchive(passphrase, deviceFingerprint, 'all')
    : await exportVaultBackup();

  const fileName = passphrase
    ? `mydoc-companion-${dateStr}.mydocenc`
    : `mydoc-companion-${dateStr}.json`;

  const file = new File([blob], fileName, {
    type: passphrase ? 'application/octet-stream' : 'application/json',
  });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: 'MyDoc Vault — Mes Documents',
      });
      return 'shared';
    } catch {
      // Fallback to file download if share was cancelled or blocked
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
