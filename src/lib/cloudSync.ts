import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { VaultDocument, VaultFolder } from '../types/vault';

const MAX_FIRESTORE_DATA_URL_BYTES = 800 * 1024; // 800 KB safe margin for 1MB Firestore limit

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string, fallbackMime: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  if (!blob.type && fallbackMime) {
    return new Blob([blob], { type: fallbackMime });
  }
  return blob;
}

export async function syncUserProfileToCloud(
  userId: string,
  email: string | null,
  fullName: string,
  storageMode: 'phone' | 'cloud' | 'both'
): Promise<void> {
  const path = `users/${userId}`;
  try {
    await setDoc(
      doc(db, 'users', userId),
      {
        uid: userId,
        email: email || '',
        fullName: fullName || '',
        storageMode,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncFolderToCloud(userId: string, folder: VaultFolder): Promise<void> {
  const path = `users/${userId}/folders/${folder.id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'folders', folder.id), {
      id: folder.id,
      userId,
      nameAr: folder.nameAr || '',
      nameFr: folder.nameFr || '',
      icon: folder.icon || 'folder',
      color: folder.color || 'blue',
      space: folder.space || 'personal',
      order: folder.order || 0,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFolderFromCloud(userId: string, folderId: string): Promise<void> {
  const path = `users/${userId}/folders/${folderId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'folders', folderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncDocumentToCloud(
  userId: string,
  document: VaultDocument
): Promise<boolean> {
  const path = `users/${userId}/documents/${document.id}`;
  try {
    let dataUrl: string | undefined = undefined;
    if (document.size <= MAX_FIRESTORE_DATA_URL_BYTES) {
      dataUrl = await blobToDataUrl(document.blob);
    }

    await setDoc(doc(db, 'users', userId, 'documents', document.id), {
      id: document.id,
      userId,
      folderId: document.folderId,
      title: document.title,
      fileName: document.fileName,
      mimeType: document.mimeType,
      mediaKind: document.mediaKind || 'document',
      size: document.size,
      storageLocation: document.storageLocation || 'cloud',
      pinned: Boolean(document.pinned),
      expiryDate: document.expiryDate || '',
      notes: document.notes || '',
      sourceAppName: document.sourceAppName || '',
      ...(dataUrl ? { dataUrl } : {}),
      updatedAt: new Date().toISOString(),
      createdAt: new Date(document.createdAt).toISOString(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return false;
  }
}

export async function deleteDocumentFromCloud(userId: string, docId: string): Promise<void> {
  const path = `users/${userId}/documents/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'documents', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pullCloudDocuments(
  userId: string
): Promise<Array<Omit<VaultDocument, 'blob'> & { dataUrl?: string }>> {
  const path = `users/${userId}/documents`;
  try {
    const q = query(collection(db, 'users', userId, 'documents'), limit(150));
    const snapshot = await getDocs(q);
    const results: Array<Omit<VaultDocument, 'blob'> & { dataUrl?: string }> = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      results.push({
        id: data.id || docSnap.id,
        folderId: data.folderId,
        title: data.title,
        fileName: data.fileName,
        mimeType: data.mimeType,
        mediaKind: data.mediaKind,
        size: data.size || 0,
        storageLocation: data.storageLocation || 'cloud',
        pinned: Boolean(data.pinned),
        expiryDate: data.expiryDate || undefined,
        notes: data.notes || undefined,
        sourceAppName: data.sourceAppName || undefined,
        dataUrl: data.dataUrl,
        createdAt: data.createdAt ? new Date(data.createdAt).getTime() : Date.now(),
        updatedAt: data.updatedAt ? new Date(data.updatedAt).getTime() : Date.now(),
      });
    });
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}
