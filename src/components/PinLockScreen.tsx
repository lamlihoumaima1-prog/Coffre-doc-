import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Delete,
  Fingerprint,
  ImageUp,
  Lock,
  Mail,
  MapPin,
  QrCode,
  RefreshCw,
  X,
} from 'lucide-react';
import { TrustedLocation, VaultLanguage } from '../types/vault';
import { pickLang } from '../lib/i18n';
import { hashPin } from '../lib/vaultDb';
import {
  getCurrentCoordinates,
  haversineDistanceKm,
  verifyBiometricPasskey,
} from '../lib/proSecurity';
import {
  decodeBarcodeFromImageFile,
  decodeBarcodeFromVideoFrame,
  generateUserBarcodeToken,
  hashBarcodeToken,
} from '../lib/barcodePass';

interface PinLockScreenProps {
  expectedPinHash: string | null;
  biometricCredentialId?: string | null;
  trustedLocation?: TrustedLocation | null;
  requireLocationToUnlock?: boolean;
  barcodePassHash?: string | null;
  requireBarcodeToUnlock?: boolean;
  userEmail?: string;
  onRequestGoogleSignIn?: () => Promise<{ email?: string | null } | null>;
  onResetBarcode?: (newToken: string, newHash: string) => Promise<void>;
  lang: VaultLanguage;
  onUnlock: () => void;
}

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  expectedPinHash,
  biometricCredentialId,
  trustedLocation,
  requireLocationToUnlock,
  barcodePassHash,
  requireBarcodeToUnlock,
  userEmail = '',
  onRequestGoogleSignIn,
  onResetBarcode,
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
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryErr, setRecoveryErr] = useState('');
  const [recoveredToken, setRecoveredToken] = useState('');
  const [recoveredEmail, setRecoveredEmail] = useState('');
  const [recoveredCopied, setRecoveredCopied] = useState(false);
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

  const gatesSatisfied = !needsBarcode || barcodeApproved;

  // Auto-prompt biometric verification on lock screen mount if configured
  useEffect(() => {
    if (biometricCredentialId && gatesSatisfied) {
      const timer = window.setTimeout(() => {
        void handleBiometricUnlock();
      }, 350);
      return () => window.clearTimeout(timer);
    }
  }, [biometricCredentialId, gatesSatisfied]);

  const checkLocationAndUnlock = useCallback(async () => {
    if (needsBarcode && !barcodeApproved) {
      setErrorMsg(
        pickLang(
          lang,
          'يلزم أولاً مسح أو إدخال كود بار المستخدم الخاص بك.',
          'Code-barres personnel requis en premier.',
          'Personal barcode scan or entry is required first.'
        )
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
            pickLang(
              lang,
              `أنت خارج النطاق الجغرافي المسموح (${dist.toFixed(1)} كم)`,
              `Hors de la zone de confiance (${dist.toFixed(1)} km)`,
              `Outside trusted zone (${dist.toFixed(1)} km)`
            )
          );
          setChecking(false);
          return;
        }
      } catch {
        setErrorMsg(
          pickLang(
            lang,
            'يتطلب فتح الخزنة السماح بالتحقق من الموقع الجغرافي (GPS)',
            'Vérification GPS requise pour déverrouiller',
            'GPS verification is required to unlock'
          )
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
          pickLang(
            lang,
            'تعذر فتح الكاميرا — يمكنك رفع صورة الكود بار أو لصق الرمز المنسوخ.',
            'Caméra indisponible — importez l’image QR ou collez le code.',
            'Camera unavailable — upload the QR image or paste the code.'
          )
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
        pickLang(
          lang,
          'كود بار الدخول غير صحيح، تحقق من الرمز المنسوخ.',
          'Code-barres invalide.',
          'Invalid barcode.'
        )
      );
    }
  };

  const handleBarcodeImageSelect = async (file: File | undefined) => {
    if (!file) return;
    try {
      const decoded = await decodeBarcodeFromImageFile(file);
      if (!decoded) {
        setErrorMsg(
          pickLang(
            lang,
            'لم يتم العثور على رمز QR واضح داخل الصورة.',
            'Aucun code QR détecté dans l’image.',
            'No clear QR code found in the image.'
          )
        );
        return;
      }
      const ok = await verifyCandidateBarcode(decoded);
      if (!ok) {
        setErrorMsg(
          pickLang(
            lang,
            'بطاقة الكود بار هذه لا تطابق مفتاح الخزنة.',
            'Ce code-barres ne correspond pas.',
            'This barcode card does not match the vault key.'
          )
        );
      }
    } catch {
      setErrorMsg(
        pickLang(lang, 'تعذر قراءة صورة الكود بار.', 'Impossible de lire l’image.', 'Could not read barcode image.')
      );
    }
  };

  const handleRecoverBarcodeViaGoogle = async () => {
    if (!onRequestGoogleSignIn || !onResetBarcode || recoveryBusy) return;
    setRecoveryBusy(true);
    setRecoveryErr('');
    try {
      const result = await onRequestGoogleSignIn();
      const verified = (result?.email || '').trim().toLowerCase();
      if (!verified) {
        setRecoveryErr(
          pickLang(
            lang,
            'لم يتم التحقق من حساب Google. حاول مرة أخرى.',
            'Compte Google non vérifié. Réessayez.',
            'Google account not verified. Please try again.'
          )
        );
        return;
      }
      const savedNormalized = userEmail.trim().toLowerCase();
      if (savedNormalized && verified !== savedNormalized) {
        setRecoveryErr(
          pickLang(
            lang,
            `حساب Google هذا لا يطابق الإيميل المسجل في الخزنة (${userEmail}).`,
            `Ce compte Google ne correspond pas à l’e-mail enregistré (${userEmail}).`,
            `This Google account does not match the registered email (${userEmail}).`
          )
        );
        return;
      }
      const freshToken = generateUserBarcodeToken();
      const freshHash = await hashBarcodeToken(freshToken);
      await onResetBarcode(freshToken, freshHash);
      setRecoveredToken(freshToken);
      setRecoveredEmail(result?.email || userEmail);
      setBarcodeInput(freshToken);
      setErrorMsg('');
      stopCamera();
    } catch {
      setRecoveryErr(
        pickLang(
          lang,
          'تعذر إتمام التحقق بحساب Google.',
          'Échec de la vérification Google.',
          'Google verification failed.'
        )
      );
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleCopyRecovered = async () => {
    if (!recoveredToken) return;
    try {
      await navigator.clipboard.writeText(recoveredToken);
      setRecoveredCopied(true);
      setTimeout(() => setRecoveredCopied(false), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const recoveryMailtoHref = recoveredToken
    ? `mailto:${encodeURIComponent(recoveredEmail || userEmail)}?subject=${encodeURIComponent(
        pickLang(
          lang,
          'كود بار الدخول الجديد - خزنة وثائقي',
          'Nouveau code-barres MyDoc Vault',
          'New MyDoc Vault Barcode Pass'
        )
      )}&body=${encodeURIComponent(
        pickLang(
          lang,
          `تم استرجاع وتوليد كود بار جديد لخزنتك:\n\n${recoveredToken}\n\nتم إلغاء الكود القديم تلقائياً. احتفظ بهذه الرسالة في مكان آمن.`,
          `Un nouveau code-barres a été généré pour votre coffre :\n\n${recoveredToken}\n\nL’ancien code est désactivé. Gardez cet e-mail en lieu sûr.`,
          `A new access barcode has been generated for your vault:\n\n${recoveredToken}\n\nThe old code has been revoked. Keep this email safe.`
        )
      )}`
    : '#';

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
        setErrorMsg(pickLang(lang, 'الرمز غير صحيح، حاول مرة أخرى', 'Code PIN incorrect', 'Incorrect PIN, try again'));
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
        pickLang(
          lang,
          'تعذر التحقق من البصمة، استخدم رمز الحماية.',
          'Échec biométrique, utilisez le code PIN.',
          'Biometric check failed, please use PIN.'
        )
      );
    }
  };

  const handleBackspace = () => {
    setDigits((prev) => prev.slice(0, -1));
    setErrorMsg('');
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-5 py-8 dark:bg-slate-950">
      <div className="w-full max-w-sm text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
          {pickLang(lang, 'الخزنة مقفلة', 'Coffre verrouillé', 'Vault locked')}
        </h1>

        {requireLocationToUnlock && trustedLocation && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
            <MapPin className="h-3.5 w-3.5" />
            <span>
              {pickLang(
                lang,
                `قفل الموقع مفعل (نطاق ${trustedLocation.radiusKm} كم)`,
                `Verrouillage GPS actif (${trustedLocation.radiusKm} km)`,
                `GPS lock active (${trustedLocation.radiusKm} km radius)`
              )}
            </span>
          </p>
        )}

        {/* User Barcode Pass Gate */}
        {needsBarcode && (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 text-start dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode
                  className={`h-5 w-5 ${barcodeApproved ? 'text-emerald-600' : 'text-teal-700 dark:text-teal-400'}`}
                />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {barcodeApproved
                    ? pickLang(lang, 'تم التحقق من كود بار المستخدم', 'Code-barres validé', 'Barcode verified')
                    : pickLang(lang, 'امسح أو الصق كود بار الدخول', 'Scannez ou collez votre code-barres', 'Scan or paste your access barcode')}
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
                    {pickLang(lang, 'دخول', 'OK', 'OK')}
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
                        ? pickLang(lang, 'إغلاق الكاميرا', 'Fermer', 'Close camera')
                        : pickLang(lang, 'مسح بالكاميرا', 'Caméra QR', 'QR Camera')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => barcodeFileRef.current?.click()}
                    className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ImageUp className="h-4 w-4" />
                    <span>{pickLang(lang, 'صورة الكود بار', 'Image QR', 'QR Image')}</span>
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

                {/* Lost barcode recovery via Google verification & email */}
                {onRequestGoogleSignIn && onResetBarcode && (
                  <div className="border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    {!recoveryOpen ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryOpen(true);
                          setRecoveryErr('');
                        }}
                        className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 text-[11px] font-bold text-amber-900 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        <span>
                          {pickLang(
                            lang,
                            'ضاع الكود بار؟ استرجاع وإرسال للإيميل',
                            'Code-barres perdu ? Récupérer par e-mail',
                            'Lost barcode? Recover via email'
                          )}
                        </span>
                      </button>
                    ) : !recoveredToken ? (
                      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/60 dark:bg-amber-950/40">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-950 dark:text-amber-100">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                            <span>
                              {pickLang(
                                lang,
                                userEmail
                                  ? `لتوليد كود بار جديد وإرساله لإيميلك (${userEmail})، أكّد هويتك عبر حساب Google.`
                                  : 'لتوليد كود بار جديد وإرساله لإيميلك، أكّد هويتك عبر حساب Google.',
                                userEmail
                                  ? `Pour générer un nouveau code et l’envoyer à ${userEmail}, vérifiez votre compte Google.`
                                  : 'Pour générer un nouveau code et l’envoyer par e-mail, vérifiez votre compte Google.',
                                userEmail
                                  ? `Verify your Google account (${userEmail}) to generate a new barcode and email it to yourself.`
                                  : 'Verify your Google account to generate a new barcode and email it to yourself.'
                              )}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setRecoveryOpen(false)}
                            aria-label={pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
                            className="rounded-lg p-1 text-amber-800 hover:bg-amber-100 dark:text-amber-300"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {recoveryErr && (
                          <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/70 dark:text-rose-200">
                            {recoveryErr}
                          </p>
                        )}

                        <button
                          type="button"
                          disabled={recoveryBusy}
                          onClick={() => void handleRecoverBarcodeViaGoogle()}
                          className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-700 dark:hover:bg-teal-600"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${recoveryBusy ? 'animate-spin' : ''}`} />
                          <span>
                            {pickLang(
                              lang,
                              'تحقق بـ Google وتوليد كود جديد',
                              'Vérifier Google et régénérer',
                              'Verify Google & generate new code'
                            )}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/40">
                        <p className="text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                          {pickLang(
                            lang,
                            'تم توليد كود بار جديد وإلغاء القديم:',
                            'Nouveau code-barres généré :',
                            'New barcode generated (old revoked):'
                          )}
                        </p>
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-2.5 py-2 dark:border-emerald-800 dark:bg-slate-900">
                          <code
                            dir="ltr"
                            className="font-mono-nums text-xs font-extrabold tracking-wider text-slate-900 dark:text-white"
                          >
                            {recoveredToken}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyRecovered()}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                          >
                            {recoveredCopied ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{pickLang(lang, 'نسخ', 'Copier', 'Copy')}</span>
                          </button>
                        </div>

                        <a
                          href={recoveryMailtoHref}
                          className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
                        >
                          <Mail className="h-4 w-4" />
                          <span>
                            {pickLang(
                              lang,
                              'إرسال الكود الجديد للإيميل',
                              'Envoyer le nouveau code par e-mail',
                              'Email the new code'
                            )}
                          </span>
                        </a>

                        <p className="text-[10.5px] leading-snug text-emerald-800 dark:text-emerald-300">
                          {pickLang(
                            lang,
                            'سيفتح تطبيق الإيميل برسالة جاهزة إلى بريدك لحفظ الكود الجديد.',
                            'Votre application e-mail s’ouvrira avec le message prêt à envoyer.',
                            'Opens your email app with a ready draft addressed to your email.'
                          )}
                        </p>

                        <button
                          type="button"
                          onClick={() => {
                            setBarcodeApproved(true);
                            setErrorMsg('');
                            if (!expectedPinHash && !biometricCredentialId && !requireLocationToUnlock) {
                              onUnlock();
                            }
                          }}
                          className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-200"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>
                            {pickLang(lang, 'متابعة فتح الخزنة', 'Continuer vers le coffre', 'Continue to unlock')}
                          </span>
                        </button>
                      </div>
                    )}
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
                    title={pickLang(lang, 'فتح بالبصمة', 'Biométrie', 'Biometrics')}
                  >
                    <svg className="h-6 w-6 stroke-[1.8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
                      <line x1="12" x2="12.01" y1="18" y2="18" />
                    </svg>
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
                  ? pickLang(lang, 'جاري التحقق...', 'Vérification...', 'Verifying...')
                  : pickLang(lang, 'فتح بالبصمة / Face ID', 'Déverrouiller par biométrie', 'Unlock with Biometrics')}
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
              {pickLang(lang, 'الدخول إلى الخزنة الآن', 'Entrer dans le coffre', 'Enter the vault now')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
