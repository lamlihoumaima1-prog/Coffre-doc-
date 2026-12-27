import React, { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { AppLink, FolderColorKey, FolderIconKey, VaultFolder, VaultSpace } from '../types/vault';
import { FolderIconBadge } from './FolderIconBadge';

interface FolderEditorModalProps {
  isOpen: boolean;
  folder: VaultFolder | null;
  defaultSpace?: VaultSpace;
  nextOrder: number;
  lang: 'ar' | 'fr';
  onClose: () => void;
  onSave: (folder: VaultFolder) => Promise<void>;
  onDelete?: (folderId: string) => Promise<void>;
}

const ICON_OPTIONS: { key: FolderIconKey; labelAr: string }[] = [
  { key: 'folder', labelAr: 'عام' },
  { key: 'health', labelAr: 'صحة' },
  { key: 'caf', labelAr: 'عائلة' },
  { key: 'mutuelle', labelAr: 'تغطية' },
  { key: 'police', labelAr: 'إقامة' },
  { key: 'bank', labelAr: 'بنك' },
  { key: 'car', labelAr: 'سيارة' },
  { key: 'travel', labelAr: 'سفر' },
  { key: 'electricity', labelAr: 'كهرباء' },
  { key: 'internet', labelAr: 'إنترنت' },
  { key: 'home', labelAr: 'سكن' },
  { key: 'work', labelAr: 'عمل' },
  { key: 'store', labelAr: 'محل/متجر' },
  { key: 'users', labelAr: 'العمال' },
  { key: 'transport', labelAr: 'نقل' },
  { key: 'fuel', labelAr: 'وقود' },
  { key: 'taxes', labelAr: 'ضرائب' },
  { key: 'city', labelAr: 'البلدية' },
  { key: 'school', labelAr: 'تعليم' },
  { key: 'justice', labelAr: 'عدالة' },
  { key: 'mail', labelAr: 'بريد' },
  { key: 'retirement', labelAr: 'تقاعد' },
];

const COLOR_OPTIONS: FolderColorKey[] = [
  'teal',
  'emerald',
  'sky',
  'indigo',
  'slate',
  'amber',
  'rose',
  'cyan',
  'violet',
];

export const FolderEditorModal: React.FC<FolderEditorModalProps> = ({
  isOpen,
  folder,
  defaultSpace = 'personal',
  nextOrder,
  lang,
  onClose,
  onSave,
  onDelete,
}) => {
  const [nameAr, setNameAr] = useState('');
  const [nameFr, setNameFr] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState<FolderIconKey>('folder');
  const [color, setColor] = useState<FolderColorKey>('teal');
  const [links, setLinks] = useState<AppLink[]>([]);
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkPackage, setNewLinkPackage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (folder) {
        setNameAr(folder.nameAr);
        setNameFr(folder.nameFr);
        setDescription(folder.description);
        setIcon(folder.icon);
        setColor(folder.color);
        setLinks(folder.links);
      } else {
        setNameAr('');
        setNameFr('');
        setDescription('');
        setIcon('folder');
        setColor('teal');
        setLinks([]);
      }
      setNewLinkLabel('');
      setNewLinkUrl('');
      setNewLinkPackage('');
      setConfirmDelete(false);
    }
  }, [isOpen, folder]);

  if (!isOpen) return null;

  const handleAddLink = () => {
    if (!newLinkLabel.trim()) return;
    let url = newLinkUrl.trim();
    if (url && !/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }
    const pkgOrScheme = newLinkPackage.trim();
    const isScheme = pkgOrScheme.includes('://');
    setLinks((prev) => [
      ...prev,
      {
        id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        labelAr: newLinkLabel.trim(),
        labelFr: newLinkLabel.trim(),
        url,
        ...(pkgOrScheme
          ? isScheme
            ? { appScheme: pkgOrScheme }
            : { androidPackage: pkgOrScheme }
          : {}),
      },
    ]);
    setNewLinkLabel('');
    setNewLinkUrl('');
    setNewLinkPackage('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameAr.trim()) return;
    const saved: VaultFolder = {
      id: folder?.id ?? `folder-${Date.now()}`,
      space: folder?.space ?? defaultSpace,
      nameAr: nameAr.trim(),
      nameFr: nameFr.trim() || nameAr.trim(),
      description: description.trim(),
      icon,
      color,
      links,
      order: folder?.order ?? nextOrder,
      createdAt: folder?.createdAt ?? Date.now(),
    };
    await onSave(saved);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <FolderIconBadge icon={icon} color={color} size="sm" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {folder
                ? lang === 'ar'
                  ? 'تعديل الملف والروابط'
                  : 'Modifier le dossier'
                : lang === 'ar'
                  ? 'إضافة ملف جديد للخزنة'
                  : 'Nouveau dossier'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'اسم الملف (بالعربية)' : 'Nom (Arabe)'}
              </label>
              <input
                type="text"
                required
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: الضرائب أو السكن' : 'Ex: Impôts'}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'الاسم بالفرنسية (اختياري)' : 'Nom (Français)'}
              </label>
              <input
                type="text"
                value={nameFr}
                onChange={(e) => setNameFr(e.target.value)}
                placeholder="Ex: Impôts · Logement"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'ar' ? 'وصف مختصر' : 'Description'}
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                lang === 'ar' ? 'نوع الوثائق المحفوظة هنا...' : 'Types de documents...'
              }
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Icon & Color */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'ar' ? 'الأيقونة واللون' : 'Icône et couleur'}
            </label>
            <div className="flex flex-wrap gap-2">
              {ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setIcon(opt.key)}
                  className={`min-h-[36px] rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                    icon === opt.key
                      ? 'border-teal-700 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950 dark:text-teal-200'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {opt.labelAr}
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`h-8 w-8 rounded-full border-2 transition-transform ${
                    color === c
                      ? 'scale-110 border-slate-900 dark:border-white'
                      : 'border-transparent'
                  }`}
                  style={{
                    backgroundColor:
                      c === 'teal'
                        ? '#0F766E'
                        : c === 'emerald'
                          ? '#059669'
                          : c === 'sky'
                            ? '#0284C7'
                            : c === 'indigo'
                              ? '#4F46E5'
                              : c === 'slate'
                                ? '#475569'
                                : c === 'amber'
                                  ? '#D97706'
                                  : c === 'rose'
                                    ? '#E11D48'
                                    : c === 'cyan'
                                      ? '#0891B2'
                                      : '#7C3AED',
                  }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>

          {/* App Links Manager */}
          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'ar'
                ? 'روابط التطبيقات والمواقع المرتبطة بهذا الملف'
                : 'Liens d’applications et portails associés'}
            </label>

            {links.length > 0 && (
              <div className="mb-3 space-y-2">
                {links.map((lnk) => (
                  <div
                    key={lnk.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800 dark:text-slate-200">
                        {lnk.labelAr}
                      </p>
                      <p className="font-mono-nums truncate text-slate-500">
                        {lnk.url}
                        {lnk.androidPackage ? ` · ${lnk.androidPackage}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLinks((prev) => prev.filter((item) => item.id !== lnk.id))}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={newLinkLabel}
                  onChange={(e) => setNewLinkLabel(e.target.value)}
                  placeholder={lang === 'ar' ? 'اسم التطبيق (مثل: بنكي)' : 'Nom (ex: Ma Banque)'}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <input
                  type="text"
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  placeholder="https://..."
                  dir="ltr"
                  className="font-mono-nums min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newLinkPackage}
                  onChange={(e) => setNewLinkPackage(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'معرف التطبيق على أندرويد اختياري (مثل: com.revolut.revolut)'
                      : 'ID app Android optionnel (ex: com.revolut.revolut)'
                  }
                  dir="ltr"
                  className="font-mono-nums min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddLink}
                  className="flex min-h-[42px] shrink-0 items-center justify-center gap-1 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600"
                >
                  <Plus className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'إضافة' : 'Ajouter'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            {folder && onDelete ? (
              confirmDelete ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onDelete(folder.id);
                    onClose();
                  }}
                  className="min-h-[44px] rounded-xl bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  {lang === 'ar' ? 'تأكيد حذف الملف ووثائقه' : 'Confirmer suppression'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[44px] rounded-xl border border-rose-200 px-3.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                >
                  {lang === 'ar' ? 'حذف الملف' : 'Supprimer'}
                </button>
              )
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                {lang === 'ar' ? 'إلغاء' : 'Annuler'}
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-xl bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800"
              >
                {lang === 'ar' ? 'حفظ' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
