export type GuardLang = 'ar' | 'fr' | 'en' | 'es' | 'de' | 'it' | 'pt' | 'nl' | 'tr';
export type GuardMode = 'young' | 'seniors';
export type TimeoutSeconds = 30 | 40 | 50;
export type PinSymbolOrder = 'at_hash' | 'hash_at';
export type UnlockPersistenceMode = 'keep_open' | 'lock_2min';

export interface GuardConfig {
  enabled: boolean;
  mode: GuardMode;
  timeoutSeconds: TimeoutSeconds;
  pinHash: string;
  pinVersion?: number;
  pinScopeEmail?: string;
  postalCode: string;
  phone: string;
  locationLockEnabled: boolean;
  homeLat?: number;
  homeLng?: number;
  locationRadiusMeters: number;
  biometricCredId?: string;
  unlockPersistence?: UnlockPersistenceMode;
  failedAttempts?: number;
  lockoutUntil?: number;
  recoveryRequired?: boolean;
  requirePhoneLast3?: boolean;
  requirePostalCode?: boolean;
  requireInstantCode?: boolean;
  requirePersonalPin?: boolean;
  requireSlider?: boolean;
  integritySig?: string;
}

export const STORAGE_CONFIG_KEY = 'amigo_sg_config_v1';
export const STORAGE_UNLOCKED_KEY = 'amigo_sg_session_unlocked';
export const STORAGE_SESSION_NONCE_KEY = 'amigo_sg_session_nonce';
export const STORAGE_LOCK_DEADLINE_KEY = 'amigo_sg_lock_deadline';
export const STORAGE_APP_SEAL_KEY = 'amigo_app_guard_seal_v1';
export const GUARD_PIN_UPDATED_EVENT = 'amigo_sg_pin_updated';
export const OPEN_PROFILE_EVENT = 'amigo_open_profile';
export const OPEN_SMART_GUARD_SETTINGS_EVENT = 'amigo_open_smart_guard_settings';
export const LOCK_SMART_GUARD_NOW_EVENT = 'amigo_lock_smart_guard_now';
export const CONFIRM_DISABLE_GUARD_EVENT = 'amigo_confirm_disable_guard';
export const STORAGE_PATTERN_KEY = 'amigo_sg_pattern_v1';

export function loadSavedPattern(): string | null {
  try {
    return localStorage.getItem(STORAGE_PATTERN_KEY);
  } catch {
    return null;
  }
}

export function saveGuardPattern(pattern: string): void {
  try {
    localStorage.setItem(STORAGE_PATTERN_KEY, pattern);
  } catch {
    // ignore
  }
}

export function verifyGuardPattern(attempt: string): boolean {
  const saved = loadSavedPattern();
  if (!saved) {
    saveGuardPattern(attempt);
    return true;
  }
  return saved === attempt;
}

export const DEFAULT_GUARD_CONFIG: GuardConfig = {
  enabled: false,
  mode: 'young',
  timeoutSeconds: 30,
  pinHash: '',
  postalCode: '',
  phone: '',
  locationLockEnabled: false,
  locationRadiusMeters: 2000,
  unlockPersistence: 'keep_open',
  failedAttempts: 0,
  lockoutUntil: 0,
  requirePhoneLast3: true,
  requirePostalCode: true,
  requireInstantCode: true,
  requirePersonalPin: true,
  requireSlider: true,
};

export function formatPersonalCode(digits4: string, order: PinSymbolOrder): string {
  return order === 'at_hash' ? `@${digits4}#` : `#${digits4}@`;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const buffer = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function pbkdf2Hex(secret: string, saltHex: string, iterations = 120_000): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = new Uint8Array(
    (saltHex.match(/.{1,2}/g) ?? []).map((b) => parseInt(b, 16))
  );
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(byteLength = 16): string {
  const rnd = new Uint8Array(byteLength);
  window.crypto.getRandomValues(rnd);
  return Array.from(rnd)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// 128-bit 4-lane synchronous seal for localStorage/sessionStorage tamper detection
function fastKeyedDigest(payload: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x243f6a88;
  let h4 = 0xb7e15162;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'local';
  const full = `vv_sg_shield_v3|${origin}|${payload}`;
  for (let i = 0; i < full.length; i += 1) {
    const ch = full.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + (i & 0xff)), 0x85ebca6b);
    h3 = Math.imul(h3 ^ (ch * 31 + i), 0xc2b2ae35);
    h4 = Math.imul(h4 ^ (ch + (h1 >>> 16)), 0x27d4eb2f);
  }
  return [h1, h2, h3, h4]
    .map((n) => (n >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

export function computeGuardIntegritySig(cfg: GuardConfig): string {
  const core = [
    cfg.enabled ? '1' : '0',
    cfg.mode,
    String(cfg.timeoutSeconds),
    cfg.pinHash || '',
    String(cfg.pinVersion ?? 0),
    cfg.pinScopeEmail || '',
    cfg.postalCode || '',
    cfg.phone || '',
    cfg.locationLockEnabled ? '1' : '0',
    cfg.homeLat != null ? cfg.homeLat.toFixed(5) : '',
    cfg.homeLng != null ? cfg.homeLng.toFixed(5) : '',
    String(cfg.locationRadiusMeters ?? 2000),
    cfg.biometricCredId || '',
    cfg.unlockPersistence ?? 'keep_open',
    String(cfg.failedAttempts ?? 0),
    String(cfg.lockoutUntil ?? 0),
    cfg.requirePhoneLast3 !== false ? '1' : '0',
    cfg.requirePostalCode !== false ? '1' : '0',
    cfg.requireInstantCode !== false ? '1' : '0',
    cfg.requirePersonalPin !== false ? '1' : '0',
    cfg.requireSlider !== false ? '1' : '0',
  ].join('|');
  return fastKeyedDigest(cfg.recoveryRequired ? `${core}|rec:1` : core);
}

export function isGuardConfigTampered(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<GuardConfig>;
    // Deleting integritySig while guard is enabled counts as tampering
    if (typeof parsed.integritySig !== 'string' || !parsed.integritySig) {
      return Boolean(parsed.enabled || parsed.pinHash);
    }
    const merged: GuardConfig = { ...DEFAULT_GUARD_CONFIG, ...parsed };
    const expected = computeGuardIntegritySig(merged);
    return !timingSafeEqualHex(parsed.integritySig, expected);
  } catch {
    return true;
  }
}

export function writeSessionUnlockProof(cfg: GuardConfig): string {
  try {
    let nonce = sessionStorage.getItem(STORAGE_SESSION_NONCE_KEY) || '';
    if (!nonce || nonce.length < 16) {
      nonce = randomHex(16);
      sessionStorage.setItem(STORAGE_SESSION_NONCE_KEY, nonce);
    }
    const proof = fastKeyedDigest(
      `unlock|${nonce}|${cfg.enabled ? '1' : '0'}|${cfg.mode}|${cfg.pinHash}|${cfg.biometricCredId || ''}`
    );
    sessionStorage.setItem(STORAGE_UNLOCKED_KEY, proof);
    return proof;
  } catch {
    return '';
  }
}

export function hasValidSessionUnlockProof(cfg: GuardConfig): boolean {
  try {
    const stored = sessionStorage.getItem(STORAGE_UNLOCKED_KEY) || '';
    const nonce = sessionStorage.getItem(STORAGE_SESSION_NONCE_KEY) || '';
    if (!stored || !nonce) return false;
    const expected = fastKeyedDigest(
      `unlock|${nonce}|${cfg.enabled ? '1' : '0'}|${cfg.mode}|${cfg.pinHash}|${cfg.biometricCredId || ''}`
    );
    return timingSafeEqualHex(stored, expected);
  } catch {
    return false;
  }
}

export function clearSessionUnlockProof(): void {
  try {
    sessionStorage.removeItem(STORAGE_UNLOCKED_KEY);
    sessionStorage.removeItem(STORAGE_LOCK_DEADLINE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function extractPostalDigits(rawPostal?: string, rawAddress?: string): string {
  if (rawPostal) {
    const clean = rawPostal.replace(/\D/g, '');
    if (clean.length >= 4) return clean;
  }
  if (rawAddress) {
    const match = rawAddress.match(/\b\d{4,6}\b/);
    if (match) return match[0];
  }
  return '';
}

export function writeAppGuardSeal(cfg: GuardConfig, appName = 'App'): void {
  try {
    const sealed = {
      appName,
      guardEnabled: cfg.enabled,
      pinVersion: cfg.pinVersion ?? 0,
      mode: cfg.mode,
      configSig: cfg.integritySig || computeGuardIntegritySig(cfg),
      updatedAt: Date.now(),
    };
    const appSig = fastKeyedDigest(
      `app_guard_v1|${sealed.appName}|${sealed.guardEnabled ? '1' : '0'}|${sealed.pinVersion}|${sealed.mode}|${sealed.configSig}`
    );
    localStorage.setItem(STORAGE_APP_SEAL_KEY, JSON.stringify({ ...sealed, appSig }));
  } catch {
    // ignore storage errors
  }
}

export function isAppGuardTampered(cfg: GuardConfig, appName = 'App'): boolean {
  if (!cfg.enabled) return false;
  try {
    const raw = localStorage.getItem(STORAGE_APP_SEAL_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as {
      appName?: string;
      guardEnabled?: boolean;
      pinVersion?: number;
      mode?: string;
      configSig?: string;
      appSig?: string;
    };
    if (!parsed.appSig || !parsed.configSig) return true;
    const expectedConfigSig = cfg.integritySig || computeGuardIntegritySig(cfg);
    if (!timingSafeEqualHex(parsed.configSig, expectedConfigSig)) return true;
    const expectedAppSig = fastKeyedDigest(
      `app_guard_v1|${parsed.appName || appName}|${parsed.guardEnabled ? '1' : '0'}|${parsed.pinVersion ?? 0}|${parsed.mode || cfg.mode}|${parsed.configSig}`
    );
    return !timingSafeEqualHex(parsed.appSig, expectedAppSig);
  } catch {
    return true;
  }
}

export function saveGuardConfig(next: GuardConfig, appName = 'App'): void {
  try {
    const sealed: GuardConfig = {
      ...next,
      failedAttempts: next.failedAttempts ?? 0,
      lockoutUntil: next.lockoutUntil ?? 0,
    };
    sealed.integritySig = computeGuardIntegritySig(sealed);
    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(sealed));
    writeAppGuardSeal(sealed, appName);
  } catch {
    // ignore storage errors
  }
}

export function loadGuardConfig(): GuardConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GuardConfig>;
      const merged = { ...DEFAULT_GUARD_CONFIG, ...parsed };
      if (!merged.integritySig && !merged.enabled && !merged.pinHash) {
        saveGuardConfig(merged);
      }
      return merged;
    }
  } catch {
    // ignore parse error
  }
  return DEFAULT_GUARD_CONFIG;
}

export function hasRegisteredPersonalPin(config?: GuardConfig): boolean {
  const cfg = config ?? loadGuardConfig();
  return Boolean(cfg.pinHash && (cfg.pinVersion === 2 || cfg.pinVersion === 3));
}

export async function savePersonalPinFromProfile(params: {
  phone: string;
  email: string;
  postalAddress?: string;
  digits4: string;
  order: PinSymbolOrder;
}): Promise<GuardConfig> {
  const last3 = params.phone.replace(/\D/g, '').slice(-3);
  const scopeEmail = params.email.trim().toLowerCase();
  const cleanDigits = params.digits4.replace(/\D/g, '').slice(0, 4);
  const formattedPin = formatPersonalCode(cleanDigits, params.order);
  const saltHex = randomHex(16);
  const derived = await pbkdf2Hex(`${last3}|${scopeEmail}|${formattedPin}`, saltHex, 120_000);
  const pinHash = `pbkdf2_v3:${saltHex}:${derived}`;
  const current = loadGuardConfig();
  const extractedPostal = extractPostalDigits(undefined, params.postalAddress);
  const next: GuardConfig = {
    ...current,
    phone: params.phone.trim() || current.phone,
    postalCode: extractedPostal || current.postalCode,
    pinHash,
    pinVersion: 3,
    pinScopeEmail: scopeEmail,
    failedAttempts: 0,
    lockoutUntil: 0,
  };
  saveGuardConfig(next);
  try {
    window.dispatchEvent(new CustomEvent(GUARD_PIN_UPDATED_EVENT));
  } catch {
    // ignore
  }
  return next;
}

export async function verifyPersonalPin(params: {
  digits4: string;
  order: PinSymbolOrder;
  email?: string;
  phone?: string;
}): Promise<boolean> {
  const cfg = loadGuardConfig();
  if (!hasRegisteredPersonalPin(cfg)) return false;
  const cleanDigits = params.digits4.replace(/\D/g, '').slice(0, 4);
  if (cleanDigits.length !== 4) return false;
  const last3 = (cfg.phone || params.phone || '').replace(/\D/g, '').slice(-3);
  const scopeEmail = (cfg.pinScopeEmail || params.email || '').trim().toLowerCase();
  const formattedPin = formatPersonalCode(cleanDigits, params.order);
  const payload = `${last3}|${scopeEmail}|${formattedPin}`;

  if (cfg.pinVersion === 3 && cfg.pinHash.startsWith('pbkdf2_v3:')) {
    const parts = cfg.pinHash.split(':');
    if (parts.length !== 3) return false;
    const [, saltHex, storedHex] = parts;
    const candidateHex = await pbkdf2Hex(payload, saltHex, 120_000);
    return timingSafeEqualHex(candidateHex, storedHex);
  }

  // Legacy v2 SHA-256 compatibility
  const candidateHash = await sha256Hex(payload);
  return timingSafeEqualHex(candidateHash, cfg.pinHash);
}
