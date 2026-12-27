import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Delete,
  Fingerprint,
  ImageUp,
  Lock,
  MapPin,
  QrCode,
  X,
} from 'lucide-react';
import { TrustedLocation } from '../types/vault';
import { hashPin } from '../lib/vaultDb';
import {
  getCurrentCoordinates,
  haversineDistanceKm,
  verifyBiometricPasskey,
} from '../lib/proSecurity';
import {
  decodeBarcodeFromImageFile,
  decodeBarcodeFromVideoFrame,
  hashBarcodeToken,
} from '../lib/barcodePass';

interface PinLockScreenProps {
  expectedPinHash: string | null;
  biometricCredentialId?: string | null;
  trustedLocation?: TrustedLocation | null;
  requireLocationToUnlock?: boolean;
  barcodePassHash?: string | null;
  requireBarcodeToUnlock?: boolean;
  lang: 'ar' | 'fr';
  onUnlock: () => void;
}

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  expectedPinHash,
  biometricCredentialId,
  trustedLocation,
  requireLocationToUnlock,
  barcodePassHash,
  requireBarcodeToUnlock,
  lang,
  onUnlock,
}) => {
  const [digits, setDigits] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [checking, setChecking] = useState(false);

  const needsBarcode = Boolean(requireBarcodeToUnlock && barcodePassHash);

  // User Barcode state
  const [barcodeApproved, setBarcodeApproved] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const barcodeFileRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const checkLocationAndUnlock = useCallback(async () => {
    if (needsBarcode && !barcodeApproved) {
      setErrorMsg(
        lang === 'ar'
          ? 'يلزم أولاً مسح أو إدخال كود بار المستخدم الخاص بك.'
          : 'Code-barres personnel requis en premier.'
      );
      return;
    }

    if (requireLocationToUnlock && trustedLocation) {
      setChecking(true);
      try {
        const coords = await getCurrentCoordinates();
        const dist = haversineDistanceKm(
          coords.lat,
          coords.lng,
          trustedLocation.lat,
          trustedLocation.lng
        );
        if (dist > trustedLocation.radiusKm) {
          setErrorMsg(
            lang === 'ar'
              ? `أنت خارج النطاق الجغرافي المسموح (${dist.toFixed(1)} كم)`
              : `Hors de la zone de confiance (${dist.toFixed(1)} km)`
          );
          setChecking(false);
          return;
        }
      } catch {
        setErrorMsg(
          lang === 'ar'
            ? 'يتطلب فتح الخزنة السماح بالتحقق من الموقع الجغرافي (GPS)'
            : 'Vérification GPS requise pour déverrouiller'
        );
        setChecking(false);
        return;
      }
      setChecking(false);
    }

    stopCamera();
    onUnlock();
  }, [
    needsBarcode,
    barcodeApproved,
    requireLocationToUnlock,
    trustedLocation,
    lang,
    stopCamera,
    onUnlock,
  ]);

  const verifyCandidateBarcode = useCallback(
    async (candidateRaw: string) => {
      if (!barcodePassHash || !candidateRaw.trim()) return false;
      const candidateHash = await hashBarcodeToken(candidateRaw);
      if (candidateHash === barcodePassHash) {
        setBarcodeApproved(true);
        setErrorMsg('');
        stopCamera();
        if (!expectedPinHash && !biometricCredentialId) {
          if (!requireLocationToUnlock) {
            onUnlock();
          }
        }
        return true;
      }
      return false;
    },
    [
      barcodePassHash,
      stopCamera,
      expectedPinHash,
      biometricCredentialId,
      requireLocationToUnlock,
      onUnlock,
    ]
  );

  // Live QR camera scanning loop
  useEffect(() => {
    if (!cameraOpen || !needsBarcode || barcodeApproved) return;
    let cancelled = false;
    let timerId: number | null = null;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const scanFrame = async () => {
          if (cancelled) return;
          if (videoRef.current && scanCanvasRef.current) {
            const decoded = decodeBarcodeFromVideoFrame(
              videoRef.current,
              scanCanvasRef.current
            );
            if (decoded) {
              const matched = await verifyCandidateBarcode(decoded);
              if (matched) return;
            }
          }
          timerId = window.setTimeout(scanFrame, 160);
        };
        timerId = window.setTimeout(scanFrame, 250);
      } catch {
        setErrorMsg(
          lang === 'ar'
            ? 'تعذر فتح الكاميرا — يمكنك رفع صورة الكود بار أو لصق الرمز المنسوخ.'
            : 'Caméra indisponible — importez l’image QR ou collez le code.'
        );
        setCameraOpen(false);
      }
    })();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [cameraOpen, needsBarcode, barcodeApproved, lang, verifyCandidateBarcode]);

  const handleManualBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifyCandidateBarcode(barcodeInput);
    if (!ok) {
      setErrorMsg(
        lang === 'ar'
          ? 'كود بار الدخول غير صحيح، تحقق من الرمز المنسوخ.'
          : 'Code-barres invalide.'
      );
    }
  };

  const handleBarcodeImageSelect = async (file: File | undefined) => {
    if (!file) return;
    try {
      const decoded = await decodeBarcodeFromImageFile(file);
      if (!decoded) {
        setErrorMsg(
          lang === 'ar'
            ? 'لم يتم العثور على رمز QR واضح داخل الصورة.'
            : 'Aucun code QR détecté dans l’image.'
        );
        return;
      }
      const ok = await verifyCandidateBarcode(decoded);
      if (!ok) {
        setErrorMsg(
          lang === 'ar'
            ? 'بطاقة الكود بار هذه لا تطابق مفتاح الخزنة.'
            : 'Ce code-barres ne correspond pas.'
        );
      }
    } catch {
      setErrorMsg(
        lang === 'ar' ? 'تعذر قراءة صورة الكود بار.' : 'Impossible de lire l’image.'
      );
    }
  };

  const handlePress = async (digit: string) => {
    if (digits.length >= 4 || checking) return;
    const next = digits + digit;
    setDigits(next);
    setErrorMsg('');

    if (next.length === 4 && expectedPinHash) {
      const hashed = await hashPin(next);
      if (hashed === expectedPinHash) {
        await checkLocationAndUnlock();
      } else {
        setErrorMsg(lang === 'ar' ? 'الرمز غير صحيح، حاول مرة أخرى' : 'Code PIN incorrect');
        setTimeout(() => {
          setDigits('');
        }, 450);
      }
    }
  };

  const handleBiometricUnlock = async () => {
    if (!biometricCredentialId || checking) return;
    setErrorMsg('');
    setChecking(true);
    try {
      const verified = await verifyBiometricPasskey(biometricCredentialId);
      setChecking(false);
      if (verified) {
        await checkLocationAndUnlock();
      }
    } catch {
      setChecking(false);
      setErrorMsg(
        lang === 'ar'
          ? 'تعذر التحقق من البصمة، استخدم رمز الحماية.'
          : 'Échec biométrique, utilisez le code PIN.'
      );
    }
  };

  const handleBackspace = () => {
    setDigits((prev) => prev.slice(0, -1));
    setErrorMsg('');
  };

  const gatesSatisfied = !needsBarcode || barcodeApproved;

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-5 py-8 dark:bg-slate-950">
      <div className="w-full max-w-sm text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
          {lang === 'ar' ? 'الخزنة مقفلة' : 'Coffre verrouillé'}
        </h1>

        {requireLocationToUnlock && trustedLocation && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
            <MapPin className="h-3.5 w-3.5" />
            <span>
              {lang === 'ar'
                ? `قفل الموقع مفعل (نطاق ${trustedLocation.radiusKm} كم)`
                : `Verrouillage GPS actif (${trustedLocation.radiusKm} km)`}
            </span>
          </p>
        )}

        {/* User Barcode Pass Gate */}
        {needsBarcode && (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 text-right dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode
                  className={`h-5 w-5 ${barcodeApproved ? 'text-emerald-600' : 'text-teal-700 dark:text-teal-400'}`}
                />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {barcodeApproved
                    ? lang === 'ar'
                      ? 'تم التحقق من كود بار المستخدم'
                      : 'Code-barres validé'
                    : lang === 'ar'
                      ? 'امسح أو الصق كود بار الدخول'
                      : 'Scannez ou collez votre code-barres'}
                </span>
              </div>
              {barcodeApproved && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
            </div>

            {!barcodeApproved && (
              <div className="mt-3 space-y-2.5">
                <form onSubmit={handleManualBarcodeSubmit} className="flex gap-1.5">
                  <input
                    type="text"
                    dir="ltr"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="MDV-XXXX-XXXX-XXXX"
                    className="font-mono-nums min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    {lang === 'ar' ? 'دخول' : 'OK'}
                  </button>
                </form>

                <input
                  ref={barcodeFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleBarcodeImageSelect(e.target.files?.[0])}
                />

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => (cameraOpen ? stopCamera() : setCameraOpen(true))}
                    className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {cameraOpen ? <X className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                    <span>
                      {cameraOpen
                        ? lang === 'ar'
                          ? 'إغلاق الكاميرا'
                          : 'Fermer'
                        : lang === 'ar'
                          ? 'مسح بالكاميرا'
                          : 'Caméra QR'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => barcodeFileRef.current?.click()}
                    className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ImageUp className="h-4 w-4" />
                    <span>{lang === 'ar' ? 'صورة الكود بار' : 'Image QR'}</span>
                  </button>
                </div>

                {cameraOpen && (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950 dark:border-slate-700">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="h-44 w-full object-cover"
                    />
                    <canvas ref={scanCanvasRef} className="hidden" />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {errorMsg && <p className="mt-3 text-xs font-semibold text-rose-600">{errorMsg}</p>}

        {expectedPinHash && gatesSatisfied && (
          <>
            <div className="mt-5 flex items-center justify-center gap-4" dir="ltr">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={`h-3.5 w-3.5 rounded-full border transition-colors ${
                    errorMsg
                      ? 'border-rose-600 bg-rose-600'
                      : idx < digits.length
                        ? 'border-teal-700 bg-teal-700 dark:border-teal-400 dark:bg-teal-400'
                        : 'border-slate-300 bg-transparent dark:border-slate-700'
                  }`}
                />
              ))}
            </div>

            <div className="mt-6 grid grid-cols-3 gap-3" dir="ltr">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={checking}
                  onClick={() => handlePress(num)}
                  className="font-mono-nums flex h-16 items-center justify-center rounded-2xl border border-slate-200 bg-white text-xl font-semibold text-slate-900 transition-transform active:scale-95 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
                >
                  {num}
                </button>
              ))}
              <div className="flex items-center justify-center">
                {biometricCredentialId && (
                  <button
                    type="button"
                    disabled={checking}
                    onClick={handleBiometricUnlock}
                    className="flex h-16 w-full items-center justify-center rounded-2xl border border-teal-200 bg-teal-50 text-teal-700 transition-transform active:scale-95 hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-300"
                    title={lang === 'ar' ? 'فتح بالبصمة' : 'Biométrie'}
                  >
                    <Fingerprint className="h-6 w-6" />
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={checking}
                onClick={() => handlePress('0')}
                className="font-mono-nums flex h-16 items-center justify-center rounded-2xl border border-slate-200 bg-white text-xl font-semibold text-slate-900 transition-transform active:scale-95 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
              >
                0
              </button>
              <button
                type="button"
                disabled={checking}
                onClick={handleBackspace}
                className="flex h-16 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 transition-transform active:scale-95 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                aria-label="Delete"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>
          </>
        )}

        {!expectedPinHash && biometricCredentialId && gatesSatisfied && (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              disabled={checking}
              onClick={handleBiometricUnlock}
              className="flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              <Fingerprint className="h-5 w-5" />
              <span>
                {checking
                  ? lang === 'ar'
                    ? 'جاري التحقق...'
                    : 'Vérification...'
                  : lang === 'ar'
                    ? 'فتح بالبصمة / Face ID'
                    : 'Déverrouiller par biométrie'}
              </span>
            </button>
          </div>
        )}

        {!expectedPinHash && !biometricCredentialId && gatesSatisfied && (
          <div className="mt-6">
            <button
              type="button"
              disabled={checking}
              onClick={checkLocationAndUnlock}
              className="min-h-[50px] w-full rounded-2xl bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800"
            >
              {lang === 'ar' ? 'الدخول إلى الخزنة الآن' : 'Entrer dans le coffre'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
