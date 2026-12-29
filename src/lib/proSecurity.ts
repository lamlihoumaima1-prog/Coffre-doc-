import { VaultDocument, VaultFolder } from '../types/vault';
import { getAllDocuments, getAllFolders } from './vaultDb';

const DEVICE_DB_NAME = 'mydoc-vault-device-keys';
const DEVICE_STORE = 'keys';

function openKeyDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DEVICE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DEVICE_STORE)) {
        db.createObjectStore(DEVICE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function bufferToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  return bufferToBase64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return base64ToUint8Array(padded);
}

/**
 * Generates or retrieves a non-extractable ECDSA P-256 device key stored in IndexedDB.
 * Private key cannot be exported off the device's storage, giving a cryptographic device ID.
 */
export async function getOrCreateDeviceFingerprint(): Promise<string> {
  const db = await openKeyDB();
  const existing = await new Promise<{ fingerprint: string } | undefined>((resolve, reject) => {
    const tx = db.transaction(DEVICE_STORE, 'readonly');
    const req = tx.objectStore(DEVICE_STORE).get('device-identity');
    req.onsuccess = () => resolve(req.result as { fingerprint: string } | undefined);
    req.onerror = () => reject(req.error);
  });

  if (existing?.fingerprint) {
    db.close();
    return existing.fingerprint;
  }

  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify']
  );

  const spki = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const hash = await crypto.subtle.digest('SHA-256', spki);
  const hex = Array.from(new Uint8Array(hash))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(':')
    .toUpperCase();

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DEVICE_STORE, 'readwrite');
    tx.objectStore(DEVICE_STORE).put(
      { privateKey: keyPair.privateKey, publicKey: keyPair.publicKey, fingerprint: hex },
      'device-identity'
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  db.close();
  return hex;
}

/**
 * WebAuthn Platform Biometric (Fingerprint / FaceID) Support
 */
export async function isBiometricAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !window.PublicKeyCredential ||
    !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerBiometricPasskey(label: string): Promise<string> {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'My Document',
        id: window.location.hostname,
      },
      user: {
        id: userId,
        name: label,
        displayName: label,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'preferred',
        residentKey: 'preferred',
      },
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Biometric registration cancelled');
  }

  return bufferToBase64Url(credential.rawId);
}

export async function verifyBiometricPasskey(credentialIdB64Url?: string): Promise<boolean> {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const rawId = credentialIdB64Url ? base64UrlToUint8Array(credentialIdB64Url) : null;

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: rawId
        ? [
            {
              id: rawId.buffer as ArrayBuffer,
              type: 'public-key',
            },
          ]
        : undefined,
      userVerification: 'preferred',
      timeout: 60000,
    },
  });

  return Boolean(assertion);
}

/**
 * Geolocation Perimeter Fence
 */
export function getCurrentCoordinates(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation not supported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  });
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Zero-Knowledge AES-256-GCM Encrypted Cloud Archive (.mydocenc)
 */
async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: 120000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(b64: string, mimeType: string): Blob {
  const bytes = base64ToUint8Array(b64);
  return new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
}

interface EncryptedEnvelope {
  format: 'mydoc-vault-aes256gcm-v1';
  salt: string;
  iv: string;
  ciphertext: string;
  deviceFingerprint?: string | null;
  spaceScope?: 'all' | 'personal' | 'pro';
  exportedAt: number;
}

export async function exportEncryptedArchive(
  passphrase: string,
  deviceFingerprint?: string | null,
  spaceScope: 'all' | 'personal' | 'pro' = 'all'
): Promise<Blob> {
  const [allFolders, allDocuments] = await Promise.all([getAllFolders(), getAllDocuments()]);

  const folders =
    spaceScope === 'all'
      ? allFolders
      : allFolders.filter((f) => (f.space ?? 'personal') === spaceScope);
  const folderIdSet = new Set(folders.map((f) => f.id));
  const documents =
    spaceScope === 'all'
      ? allDocuments
      : allDocuments.filter((d) => folderIdSet.has(d.folderId));

  const serializedDocs = await Promise.all(
    documents.map(async (doc) => {
      const { blob, ...rest } = doc;
      const base64 = await blobToBase64(blob);
      return { ...rest, base64 };
    })
  );

  const plainJson = JSON.stringify({
    version: 1,
    exportedAt: Date.now(),
    folders,
    documents: serializedDocs,
  });

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    new TextEncoder().encode(plainJson)
  );

  const envelope: EncryptedEnvelope = {
    format: 'mydoc-vault-aes256gcm-v1',
    salt: bufferToBase64(salt),
    iv: bufferToBase64(iv),
    ciphertext: bufferToBase64(cipherBuffer),
    deviceFingerprint: deviceFingerprint ?? null,
    spaceScope,
    exportedAt: Date.now(),
  };

  return new Blob([JSON.stringify(envelope)], { type: 'application/octet-stream' });
}

export async function decryptEncryptedArchive(
  file: File,
  passphrase: string
): Promise<{
  folders: VaultFolder[];
  documents: VaultDocument[];
  sourceDeviceFingerprint: string | null;
}> {
  const rawText = await file.text();
  const envelope = JSON.parse(rawText) as EncryptedEnvelope;
  if (envelope.format !== 'mydoc-vault-aes256gcm-v1') {
    throw new Error('Invalid encrypted archive format');
  }

  const salt = base64ToUint8Array(envelope.salt);
  const iv = base64ToUint8Array(envelope.iv);
  const ciphertext = base64ToUint8Array(envelope.ciphertext);

  const key = await deriveAesKey(passphrase, salt);
  const decryptedBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    ciphertext.buffer as ArrayBuffer
  );

  const parsed = JSON.parse(new TextDecoder().decode(decryptedBuf)) as {
    folders: VaultFolder[];
    documents: Array<Omit<VaultDocument, 'blob'> & { base64: string }>;
  };

  const documents: VaultDocument[] = parsed.documents.map(({ base64, ...rest }) => ({
    ...rest,
    blob: base64ToBlob(base64, rest.mimeType || 'application/octet-stream'),
  }));

  return {
    folders: parsed.folders,
    documents,
    sourceDeviceFingerprint: envelope.deviceFingerprint ?? null,
  };
}
