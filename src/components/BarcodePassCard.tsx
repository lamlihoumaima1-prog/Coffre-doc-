import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  QrCode,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { VaultSettings } from '../types/vault';
import {
  buildBarcodeBars,
  generateQrDataUrl,
  generateUserBarcodeToken,
  hashBarcodeToken,
  renderBarcodeCardPng,
} from '../lib/barcodePass';

interface BarcodePassCardProps {
  settings: VaultSettings;
  lang: 'ar' | 'fr';
  compact?: boolean;
  onUpdateSettings: (next: VaultSettings) => Promise<void>;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
}

export const BarcodePassCard: React.FC<BarcodePassCardProps> = ({
  settings,
  lang,
  compact = false,
  onUpdateSettings,
  onNotify,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [busyRegen, setBusyRegen] = useState(false);

  const token = settings.barcodePassToken ?? '';

  // Ensure a unique user barcode exists automatically
  useEffect(() => {
    if (settings.barcodePassToken && settings.barcodePassHash) return;
    let active = true;
    (async () => {
      const freshToken = generateUserBarcodeToken();
      const freshHash = await hashBarcodeToken(freshToken);
      if (!active) return;
      await onUpdateSettings({
        ...settings,
        barcodePassToken: freshToken,
        barcodePassHash: freshHash,
      });
    })();
    return () => {
      active = false;
    };
  }, [settings, onUpdateSettings]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    generateQrDataUrl(token)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [token]);

  const bars = useMemo(() => (token ? buildBarcodeBars(token) : []), [token]);
  const svgWidth = useMemo(() => {
    if (bars.length === 0) return 180;
    const last = bars[bars.length - 1];
    return last.x + last.w + 4;
  }, [bars]);

  const handleCopy = async () => {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      onNotify?.(
        'ok',
        lang === 'ar' ? 'تم نسخ كود بار الدخول الخاص بك' : 'Code d’accès copié'
      );
      setTimeout(() => setCopied(false), 2200);
    } catch {
      onNotify?.('err', lang === 'ar' ? 'تعذر النسخ التلقائي' : 'Échec de copie');
    }
  };

  const handleDownloadPng = async () => {
    if (!token) return;
    try {
      const blob = await renderBarcodeCardPng(token, lang);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mydoc-pass-${token}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify?.(
        'ok',
        lang === 'ar'
          ? 'تم حفظ بطاقة الكود بار على جهازك'
          : 'Carte code-barres téléchargée'
      );
    } catch {
      onNotify?.('err', lang === 'ar' ? 'فشل حفظ الصورة' : 'Erreur export PNG');
    }
  };

  const handleRegenerate = async () => {
    setBusyRegen(true);
    try {
      const freshToken = generateUserBarcodeToken();
      const freshHash = await hashBarcodeToken(freshToken);
      await onUpdateSettings({
        ...settings,
        barcodePassToken: freshToken,
        barcodePassHash: freshHash,
      });
      onNotify?.(
        'ok',
        lang === 'ar'
          ? 'تم توليد كود بار جديد خاص بك وإلغاء القديم'
          : 'Nouveau code-barres généré'
      );
    } finally {
      setBusyRegen(false);
    }
  };

  const handleToggleRequire = async () => {
    if (!settings.barcodePassHash) return;
    const nextState = !settings.requireBarcodeToUnlock;
    await onUpdateSettings({
      ...settings,
      requireBarcodeToUnlock: nextState,
    });
    onNotify?.(
      'ok',
      nextState
        ? lang === 'ar'
          ? 'تم تفعيل شرط الكود بار عند فتح التطبيق'
          : 'Code-barres exigé à l’ouverture'
        : lang === 'ar'
          ? 'تم إيقاف شرط الكود بار عند فتح التطبيق'
          : 'Code-barres désactivé à l’ouverture'
    );
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex-1 space-y-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? 'كود بار الدخول الخاص بالمستخدم'
                  : 'Code-barres / QR personnel d’accès'}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'بطاقة دخول فريدة خاصة بك: انسخ الرمز أو احفظ الصورة، وامسحها أو الصقها عند فتح التطبيق.'
                  : 'Pass unique généré pour vous : copiez le code ou enregistrez la carte pour déverrouiller.'}
              </p>
            </div>
          </div>

          {/* Copyable Token + 1D Visual Barcode */}
          {token && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code
                  dir="ltr"
                  className="font-mono-nums text-sm font-bold tracking-wider text-slate-900 dark:text-white"
                >
                  {token}
                </code>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>{lang === 'ar' ? 'تم النسخ' : 'Copié'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>{lang === 'ar' ? 'نسخ الكود' : 'Copier'}</span>
                    </>
                  )}
                </button>
              </div>

              {/* 1D Linear Barcode SVG */}
              <div className="mt-2.5 overflow-hidden rounded-lg bg-white p-2">
                <svg
                  viewBox={`0 0 ${svgWidth} 28`}
                  className="h-7 w-full"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {bars.map((b, idx) => (
                    <rect key={idx} x={b.x} y={0} width={b.w} height={28} fill="#0F172A" />
                  ))}
                </svg>
              </div>
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleRequire}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                settings.requireBarcodeToUnlock
                  ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              <span>
                {settings.requireBarcodeToUnlock
                  ? lang === 'ar'
                    ? 'إلزام الكود بار عند الفتح: مفعّل'
                    : 'Exiger à l’ouverture : Actif'
                  : lang === 'ar'
                    ? 'تفعيل القفل بهذا الكود بار'
                    : 'Activer le verrouillage QR'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!token}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-700 dark:hover:bg-teal-600"
            >
              <Download className="h-4 w-4" />
              <span>{lang === 'ar' ? 'حفظ البطاقة (PNG)' : 'Télécharger PNG'}</span>
            </button>

            {!compact && (
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={busyRegen}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'تغيير الكود بار' : 'Régénérer'}</span>
              </button>
            )}
          </div>
        </div>

        {/* QR Code Preview */}
        {qrDataUrl && (
          <div className="flex shrink-0 flex-col items-center rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700">
            <img
              src={qrDataUrl}
              alt={lang === 'ar' ? 'كود بار المستخدم' : 'QR Code utilisateur'}
              className="h-32 w-32 rounded-lg object-contain"
            />
            <span className="mt-1.5 text-[11px] font-medium text-slate-500">
              {lang === 'ar' ? 'للمسح بالكاميرا' : 'À scanner'}
            </span>
          </div>
        )}
      </div>
    </section>
  );
};
