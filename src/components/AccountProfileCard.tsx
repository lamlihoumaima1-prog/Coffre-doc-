import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Cloud,
  Copy,
  Globe,
  Layers,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Save,
  Smartphone,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { AccountProfile, StorageLocationMode } from '../types/vault';

const COUNTRY_SUGGESTIONS_AR = [
  'فرنسا',
  'المغرب',
  'الجزائر',
  'تونس',
  'بلجيكا',
  'سويسرا',
  'إسبانيا',
  'ألمانيا',
  'إيطاليا',
  'كندا',
  'المملكة المتحدة',
  'هولندا',
  'مصر',
  'السعودية',
  'الإمارات',
];

const COUNTRY_SUGGESTIONS_FR = [
  'France',
  'Maroc',
  'Algérie',
  'Tunisie',
  'Belgique',
  'Suisse',
  'Espagne',
  'Allemagne',
  'Italie',
  'Canada',
  'Royaume-Uni',
  'Pays-Bas',
  'Égypte',
  'Arabie saoudite',
  'Émirats arabes unis',
];

const EMPTY_PROFILE: AccountProfile = {
  fullName: '',
  avatarDataUrl: '',
  phone: '',
  email: '',
  country: '',
  address: '',
};

async function resizeAvatarImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(typeof reader.result === 'string' ? reader.result : '');
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.onerror = () => reject(new Error('Invalid image'));
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

interface AccountProfileFormProps {
  profile?: AccountProfile;
  storageMode?: StorageLocationMode;
  onChangeStorageMode?: (mode: StorageLocationMode) => Promise<void> | void;
  lang: 'ar' | 'fr';
  onSave: (nextProfile: AccountProfile) => Promise<void>;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
  onCancel?: () => void;
}

export const AccountProfileForm: React.FC<AccountProfileFormProps> = ({
  profile,
  storageMode = 'phone',
  onChangeStorageMode,
  lang,
  onSave,
  onNotify,
  onCancel,
}) => {
  const [form, setForm] = useState<AccountProfile>({
    ...EMPTY_PROFILE,
    ...(profile ?? {}),
  });
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const datalistId = useId();

  useEffect(() => {
    setForm({
      ...EMPTY_PROFILE,
      ...(profile ?? {}),
    });
  }, [profile]);

  const handleAvatarSelected = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      const dataUrl = await resizeAvatarImage(picked);
      setForm((prev) => ({ ...prev, avatarDataUrl: dataUrl }));
    } catch {
      onNotify?.(
        'err',
        lang === 'ar' ? 'تعذر قراءة الصورة المختارة' : 'Impossible de lire cette image'
      );
    }
  };

  const handleCopySummary = async () => {
    const lines = [
      form.fullName?.trim(),
      form.phone?.trim(),
      form.email?.trim(),
      form.country?.trim(),
      form.address?.trim(),
    ].filter(Boolean);
    if (lines.length === 0) return;
    try {
      await navigator.clipboard.writeText(lines.join(' — '));
      setCopied(true);
      onNotify?.(
        'ok',
        lang === 'ar' ? 'تم نسخ بيانات الحساب' : 'Coordonnées du compte copiées'
      );
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('err', lang === 'ar' ? 'تعذر النسخ' : 'Échec de copie');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        fullName: form.fullName?.trim() || '',
        avatarDataUrl: form.avatarDataUrl || '',
        phone: form.phone.trim(),
        email: form.email.trim(),
        country: form.country.trim(),
        address: form.address.trim(),
        updatedAt: Date.now(),
      });
    } finally {
      setSaving(false);
    }
  };

  const hasAnyCopyableField = Boolean(
    form.fullName?.trim() ||
      form.phone.trim() ||
      form.email.trim() ||
      form.country.trim() ||
      form.address.trim()
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Avatar Photo Row */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/40">
        <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900">
          {form.avatarDataUrl ? (
            <img
              src={form.avatarDataUrl}
              alt={form.fullName || (lang === 'ar' ? 'صورة الحساب' : 'Photo du compte')}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <User className="h-9 w-9 text-teal-700 dark:text-teal-400" />
          )}
        </div>

        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleAvatarSelected(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="user"
          className="hidden"
          onChange={(e) => {
            void handleAvatarSelected(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'الصورة الشخصية للحساب' : 'Photo du compte'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'تُحفظ الصورة محلياً داخل خزنتك دون رفعها لأي خادم.'
                : 'Enregistrée localement dans votre coffre hors ligne.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>{lang === 'ar' ? 'اختيار صورة' : 'Choisir une photo'}</span>
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Camera className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>{lang === 'ar' ? 'التقاط بالكاميرا' : 'Caméra'}</span>
            </button>
            {form.avatarDataUrl && (
              <button
                type="button"
                onClick={() => setForm((prev) => ({ ...prev, avatarDataUrl: '' }))}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-200 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'حذف' : 'Supprimer'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Form Fields */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <User className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'الاسم الكامل' : 'Nom complet'}</span>
          </span>
          <input
            type="text"
            value={form.fullName ?? ''}
            onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
            placeholder={lang === 'ar' ? 'مثال: محمد البيادي' : 'Ex: Mohamed Elbyadi'}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </label>

        {onChangeStorageMode && (
          <div className="sm:col-span-2">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Layers className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>
                {lang === 'ar'
                  ? 'خانات اختيار مكان الحفظ'
                  : 'Emplacement de sauvegarde'}
              </span>
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    mode: 'phone' as StorageLocationMode,
                    icon: Smartphone,
                    labelAr: 'في الهاتف',
                    labelFr: 'Téléphone',
                  },
                  {
                    mode: 'cloud' as StorageLocationMode,
                    icon: Cloud,
                    labelAr: 'سحابية',
                    labelFr: 'Cloud',
                  },
                  {
                    mode: 'both' as StorageLocationMode,
                    icon: Layers,
                    labelAr: 'الهاتف + السحابة',
                    labelFr: 'Les deux',
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = storageMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void onChangeStorageMode(opt.mode)}
                    className={`flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                      active
                        ? 'border-teal-700 bg-teal-50 text-teal-800 ring-1 ring-teal-700 dark:border-teal-400 dark:bg-teal-950/60 dark:text-teal-200 dark:ring-teal-400'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {lang === 'ar' ? opt.labelAr : opt.labelFr}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Phone className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'رقم الهاتف' : 'Numéro de téléphone'}</span>
          </span>
          <input
            type="tel"
            dir="ltr"
            value={form.phone}
            onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
            placeholder="+33 6 12 34 56 78"
            className="font-mono-nums min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Mail className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'البريد الإلكتروني (الإيميل)' : 'Adresse e-mail'}</span>
          </span>
          <input
            type="email"
            dir="ltr"
            value={form.email}
            onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
            placeholder="name@example.com"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Globe className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'البلد' : 'Pays'}</span>
          </span>
          <input
            type="text"
            list={datalistId}
            value={form.country}
            onChange={(e) => setForm((prev) => ({ ...prev, country: e.target.value }))}
            placeholder={lang === 'ar' ? 'مثال: فرنسا أو المغرب' : 'Ex: France, Maroc...'}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <datalist id={datalistId}>
            {(lang === 'ar' ? COUNTRY_SUGGESTIONS_AR : COUNTRY_SUGGESTIONS_FR).map(
              (c) => (
                <option key={c} value={c} />
              )
            )}
          </datalist>
        </label>

        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <MapPin className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            <span>{lang === 'ar' ? 'العنوان' : 'Adresse'}</span>
          </span>
          <input
            type="text"
            value={form.address}
            onChange={(e) => setForm((prev) => ({ ...prev, address: e.target.value }))}
            placeholder={
              lang === 'ar'
                ? 'الشارع، الرمز البريدي، المدينة'
                : 'Rue, code postal, ville'
            }
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </label>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>
              {saving
                ? lang === 'ar'
                  ? 'جاري الحفظ...'
                  : 'Enregistrement...'
                : lang === 'ar'
                  ? 'حفظ بيانات الحساب'
                  : 'Enregistrer le compte'}
            </span>
          </button>

          {hasAnyCopyableField && (
            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>
                {copied
                  ? lang === 'ar'
                    ? 'تم النسخ'
                    : 'Copié'
                  : lang === 'ar'
                    ? 'نسخ البيانات'
                    : 'Copier'}
              </span>
            </button>
          )}
        </div>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {lang === 'ar' ? 'إغلاق' : 'Fermer'}
          </button>
        )}
      </div>
    </form>
  );
};

interface AccountProfileSectionProps {
  profile?: AccountProfile;
  storageMode?: StorageLocationMode;
  onChangeStorageMode?: (mode: StorageLocationMode) => Promise<void> | void;
  lang: 'ar' | 'fr';
  onSave: (nextProfile: AccountProfile) => Promise<void>;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
}

export const AccountProfileSection: React.FC<AccountProfileSectionProps> = ({
  profile,
  storageMode,
  onChangeStorageMode,
  lang,
  onSave,
  onNotify,
}) => {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
          <User className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'خانة الحساب الشخصي' : 'Fiche du compte personnel'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar'
              ? 'صورتك ورقم الهاتف والإيميل والبلد والعنوان محفوظة محلياً للوصول والنسخ السريع.'
              : 'Votre photo, téléphone, e-mail, pays et adresse sont stockés localement.'}
          </p>
        </div>
      </div>

      <AccountProfileForm
        profile={profile}
        storageMode={storageMode}
        onChangeStorageMode={onChangeStorageMode}
        lang={lang}
        onSave={onSave}
        onNotify={onNotify}
      />
    </section>
  );
};

interface AccountSummaryStripProps {
  profile?: AccountProfile;
  lang: 'ar' | 'fr';
  onEdit: () => void;
}

export const AccountSummaryStrip: React.FC<AccountSummaryStripProps> = ({
  profile,
  lang,
  onEdit,
}) => {
  const hasDetails = Boolean(
    profile?.fullName?.trim() ||
      profile?.phone?.trim() ||
      profile?.email?.trim() ||
      profile?.country?.trim() ||
      profile?.address?.trim() ||
      profile?.avatarDataUrl
  );

  const infoParts = [
    profile?.phone?.trim(),
    profile?.email?.trim(),
    profile?.country?.trim(),
    profile?.address?.trim(),
  ].filter(Boolean) as string[];

  return (
    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
          {profile?.avatarDataUrl ? (
            <img
              src={profile.avatarDataUrl}
              alt={profile.fullName || (lang === 'ar' ? 'صورة الحساب' : 'Photo')}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <User className="h-5 w-5 text-teal-700 dark:text-teal-400" />
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
            {profile?.fullName?.trim() ||
              (lang === 'ar' ? 'بطاقة الحساب الشخصي' : 'Mon profil de compte')}
          </p>
          {infoParts.length > 0 ? (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              {infoParts.map((part, idx) => (
                <React.Fragment key={`${part}-${idx}`}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span className="truncate">{part}</span>
                </React.Fragment>
              ))}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'أضف صورتك، رقم الهاتف، الإيميل، البلد والعنوان لملئها تلقائياً عند الحاجة.'
                : 'Ajoutez photo, téléphone, e-mail, pays et adresse pour un accès rapide.'}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onEdit}
        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-teal-200 bg-teal-50/70 px-4 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-900/70"
      >
        <Pencil className="h-3.5 w-3.5" />
        <span>
          {hasDetails
            ? lang === 'ar'
              ? 'تعديل الحساب'
              : 'Modifier le compte'
            : lang === 'ar'
              ? 'إضافة بيانات الحساب'
              : 'Compléter le compte'}
        </span>
      </button>
    </div>
  );
};

interface AccountProfileModalProps {
  isOpen: boolean;
  profile?: AccountProfile;
  storageMode?: StorageLocationMode;
  onChangeStorageMode?: (mode: StorageLocationMode) => Promise<void> | void;
  lang: 'ar' | 'fr';
  onClose: () => void;
  onSave: (nextProfile: AccountProfile) => Promise<void>;
  onNotify?: (type: 'ok' | 'err', text: string) => void;
}

export const AccountProfileModal: React.FC<AccountProfileModalProps> = ({
  isOpen,
  profile,
  storageMode,
  onChangeStorageMode,
  lang,
  onClose,
  onSave,
  onNotify,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'بيانات الحساب الشخصي' : 'Informations du compte'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'الصورة، الهاتف، الإيميل، البلد والعنوان'
                  : 'Photo, téléphone, e-mail, pays et adresse'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Fermer'}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <AccountProfileForm
          profile={profile}
          storageMode={storageMode}
          onChangeStorageMode={onChangeStorageMode}
          lang={lang}
          onSave={async (next) => {
            await onSave(next);
            onClose();
          }}
          onNotify={onNotify}
          onCancel={onClose}
        />
      </div>
    </div>
  );
};
