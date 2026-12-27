import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  User,
  X,
} from 'lucide-react';
import { CatalogProvider, PROVIDER_CATALOG } from '../data/providerCatalog';
import { AppLink, VaultFolder, VaultLanguage } from '../types/vault';
import { pickLang } from '../lib/i18n';
import { FolderIconBadge } from './FolderIconBadge';

interface ProviderSetupProps {
  folders: VaultFolder[];
  lang: VaultLanguage;
  isFirstRun?: boolean;
  onApplySelection: (updates: Array<{ folderId: string; links: AppLink[] }>) => Promise<void>;
  onCancelOrSkip?: () => void;
}

interface ServiceOnboardingModalProps {
  isOpen: boolean;
  folders: VaultFolder[];
  lang: VaultLanguage;
  onClose: () => void;
  onApplySelection: (updates: Array<{ folderId: string; links: AppLink[] }>) => Promise<void>;
}

const CATALOG_EN_TEXT: Record<
  string,
  { titleEn: string; subtitleEn: string; placeholderEn: string }
> = {
  'folder-bank': {
    titleEn: 'Your bank',
    subtitleEn: 'Type your bank name or select below (you can add multiple banks)',
    placeholderEn: 'Search or type your bank (e.g., BNP, Revolut, Wise...)',
  },
  'folder-mutuelle': {
    titleEn: 'Health Insurance & Mutuelle (Personal & Family)',
    subtitleEn: 'E.g.: AÉSIO for you and CSS for your spouse with owner tags',
    placeholderEn: 'Search or type insurer (e.g., AÉSIO, CSS, Alan, Harmonie...)',
  },
  'folder-electricity': {
    titleEn: 'Electricity & Gas Provider',
    subtitleEn: 'Select or enter your home energy supplier',
    placeholderEn: 'Search or type energy provider (EDF, Engie, TotalEnergies...)',
  },
  'folder-internet': {
    titleEn: 'Internet & Mobile Operator',
    subtitleEn: 'Choose fiber internet or mobile plan for you and your family',
    placeholderEn: 'Search or type telecom operator (Free, Orange, SFR, Bouygues...)',
  },
  'folder-car': {
    titleEn: 'Car Insurance (Optional)',
    subtitleEn: 'Add your car insurer alongside vehicle registration documents',
    placeholderEn: 'Search or type car insurer (AXA, MAIF, MACIF, GMF, MAAF...)',
  },
};

const PROTECTED_PUBLIC_IDS = new Set(['link-ants-car', 'link-ants-permis']);

const DEFAULT_PREFILLED_IDS = new Set([
  'link-mutuelle-alan',
  'link-mutuelle-harmonie',
  'link-bank-ca',
  'link-bank-bnp',
  'link-bank-lbp',
  'link-bank-bourso',
  'link-edf',
  'link-engie',
  'link-free',
  'link-orange',
  'link-sfr',
  'link-bouygues',
]);

function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

type OwnerTagKey = 'none' | 'me' | 'spouse' | 'family';

function stripOwnerSuffix(label: string): string {
  return label
    .replace(/\s*—\s*(شخصي|الزوجة|الزوج|العائلة|Moi|Conjoint\(e\)|Famille|Personal|Spouse|Family)$/u, '')
    .trim();
}

function detectOwnerTag(label: string): OwnerTagKey {
  if (/—\s*(الزوجة|الزوج|Conjoint\(e\)|Spouse)$/u.test(label)) return 'spouse';
  if (/—\s*(شخصي|Moi|Personal)$/u.test(label)) return 'me';
  if (/—\s*(العائلة|Famille|Family)$/u.test(label)) return 'family';
  return 'none';
}

function applyOwnerTag(label: string, tag: OwnerTagKey, lang: VaultLanguage): string {
  const base = stripOwnerSuffix(label);
  if (tag === 'none') return base;
  if (tag === 'me') return `${base} — ${pickLang(lang, 'شخصي', 'Moi', 'Personal')}`;
  if (tag === 'spouse') return `${base} — ${pickLang(lang, 'الزوجة', 'Conjoint(e)', 'Spouse')}`;
  return `${base} — ${pickLang(lang, 'العائلة', 'Famille', 'Family')}`;
}

export const ProviderSetupContent: React.FC<ProviderSetupProps> = ({
  folders,
  lang,
  isFirstRun = false,
  onApplySelection,
  onCancelOrSkip,
}) => {
  const [selectedByFolder, setSelectedByFolder] = useState<Record<string, AppLink[]>>({});
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [customUrlInputs, setCustomUrlInputs] = useState<Record<string, string>>({});
  const [showUrlForFolder, setShowUrlForFolder] = useState<Record<string, boolean>>({});
  const [expandedLists, setExpandedLists] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  // Initialize choices cleanly:
  // - On first run (!providersConfigured): start empty (ignoring old pre-filled default links)
  //   so the user actively picks/types ONLY their own companies.
  // - When editing later ("تغيير الشركة"): load the user's saved choices.
  useEffect(() => {
    const initial: Record<string, AppLink[]> = {};
    for (const cat of PROVIDER_CATALOG) {
      const folder = folders.find((f) => f.id === cat.folderId);
      if (!folder) {
        initial[cat.folderId] = [];
        continue;
      }
      const editableLinks = folder.links.filter((l) => !PROTECTED_PUBLIC_IDS.has(l.id));
      if (isFirstRun) {
        initial[cat.folderId] = editableLinks.filter((l) => !DEFAULT_PREFILLED_IDS.has(l.id));
      } else {
        initial[cat.folderId] = editableLinks;
      }
    }
    setSelectedByFolder(initial);
  }, [folders, isFirstRun]);

  const totalSelectedCount = useMemo(
    () => Object.values(selectedByFolder).reduce((sum, list) => sum + list.length, 0),
    [selectedByFolder]
  );

  const addCatalogProvider = (folderId: string, provider: CatalogProvider) => {
    setSelectedByFolder((prev) => {
      const current = prev[folderId] ?? [];
      const alreadyExists = current.some(
        (item) => item.id === provider.id || item.id.startsWith(`${provider.id}__`)
      );
      const uniqueId = alreadyExists
        ? `${provider.id}__${Date.now().toString(36)}`
        : provider.id;

      const added: AppLink = {
        id: uniqueId,
        labelAr: provider.labelAr,
        labelFr: provider.labelFr,
        url: provider.url,
        androidPackage: provider.androidPackage,
        appScheme: provider.appScheme,
      };
      return {
        ...prev,
        [folderId]: [...current, added],
      };
    });
    setQueries((prev) => ({ ...prev, [folderId]: '' }));
  };

  const addCustomProvider = (folderId: string) => {
    const name = (queries[folderId] ?? '').trim();
    if (!name) return;
    const rawUrl = customUrlInputs[folderId] ?? '';
    const url = rawUrl ? normalizeUrl(rawUrl) : '';

    const customLink: AppLink = {
      id: `link-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      labelAr: name,
      labelFr: name,
      url,
    };

    setSelectedByFolder((prev) => ({
      ...prev,
      [folderId]: [...(prev[folderId] ?? []), customLink],
    }));
    setQueries((prev) => ({ ...prev, [folderId]: '' }));
    setCustomUrlInputs((prev) => ({ ...prev, [folderId]: '' }));
    setShowUrlForFolder((prev) => ({ ...prev, [folderId]: false }));
  };

  const removeSelected = (folderId: string, linkId: string) => {
    setSelectedByFolder((prev) => ({
      ...prev,
      [folderId]: (prev[folderId] ?? []).filter((item) => item.id !== linkId),
    }));
  };

  const setOwnerTag = (folderId: string, linkId: string, tag: OwnerTagKey) => {
    setSelectedByFolder((prev) => ({
      ...prev,
      [folderId]: (prev[folderId] ?? []).map((item) => {
        if (item.id !== linkId) return item;
        const currentTag = detectOwnerTag(item.labelAr);
        const nextTag = currentTag === tag ? 'none' : tag;
        return {
          ...item,
          labelAr: applyOwnerTag(item.labelAr, nextTag, 'ar'),
          labelFr: applyOwnerTag(item.labelFr, nextTag, 'fr'),
        };
      }),
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updates: Array<{ folderId: string; links: AppLink[] }> = [];
      for (const cat of PROVIDER_CATALOG) {
        const folder = folders.find((f) => f.id === cat.folderId);
        if (!folder) continue;
        const chosen = selectedByFolder[cat.folderId] ?? [];
        const protectedLinks = folder.links.filter((l) => PROTECTED_PUBLIC_IDS.has(l.id));
        updates.push({
          folderId: cat.folderId,
          links: [...chosen, ...protectedLinks],
        });
      }
      await onApplySelection(updates);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Category Cards */}
      <div className="space-y-4">
        {PROVIDER_CATALOG.map((cat) => {
          const folder = folders.find((f) => f.id === cat.folderId);
          if (!folder) return null;

          const chosenList = selectedByFolder[cat.folderId] ?? [];
          const rawQuery = queries[cat.folderId] ?? '';
          const normQuery = normalizeSearchText(rawQuery);
          const isExpanded = Boolean(expandedLists[cat.folderId]);

          const matchedProviders = normQuery
            ? cat.providers.filter((p) => {
                const haystack = normalizeSearchText(
                  `${p.labelAr} ${p.labelFr} ${p.keywords ?? ''}`
                );
                return haystack.includes(normQuery);
              })
            : isExpanded
              ? cat.providers
              : cat.providers.filter((p) => cat.popularIds.includes(p.id));

          const enText = CATALOG_EN_TEXT[cat.folderId];
          return (
            <section
              key={cat.folderId}
              className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              {/* Category Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <FolderIconBadge icon={folder.icon} color={folder.color} size="md" />
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {pickLang(lang, cat.titleAr, cat.titleFr, enText?.titleEn ?? cat.titleFr)}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {pickLang(lang, cat.subtitleAr, cat.subtitleFr, enText?.subtitleEn ?? cat.subtitleFr)}
                    </p>
                  </div>
                </div>
                <span className="font-mono-nums shrink-0 text-xs font-semibold text-teal-700 dark:text-teal-400">
                  {chosenList.length} {pickLang(lang, 'مضاف', 'ajouté(s)', 'added')}
                </span>
              </div>

              {/* Chosen Items for this Folder (with Owner Tags: Me / Spouse / Family) */}
              {chosenList.length > 0 && (
                <div className="mt-4 space-y-2">
                  {chosenList.map((item) => {
                    const ownerTag = detectOwnerTag(item.labelAr);
                    return (
                      <div
                        key={item.id}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 sm:flex-row sm:items-center dark:border-teal-900 dark:bg-teal-950/50"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white">
                            <Check className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                              {lang === 'ar' ? item.labelAr : item.labelFr}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {item.url
                                ? item.url.replace(/^https?:\/\//, '')
                                : pickLang(
                                    lang,
                                    'مضاف للتنظيم وحفظ الوثائق',
                                    'Enregistré pour vos documents',
                                    'Saved for organizing documents'
                                  )}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <User className="h-3 w-3" />
                          </span>
                          {(
                            [
                              { key: 'me', ar: 'شخصي', fr: 'Moi', en: 'Me' },
                              { key: 'spouse', ar: 'الزوجة/الزوج', fr: 'Conjoint', en: 'Spouse' },
                              { key: 'family', ar: 'العائلة', fr: 'Famille', en: 'Family' },
                            ] as const
                          ).map((tagOpt) => (
                            <button
                              key={tagOpt.key}
                              type="button"
                              onClick={() => setOwnerTag(cat.folderId, item.id, tagOpt.key)}
                              className={`min-h-[32px] whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                                ownerTag === tagOpt.key
                                  ? 'border-teal-700 bg-teal-700 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                              }`}
                            >
                              {pickLang(lang, tagOpt.ar, tagOpt.fr, tagOpt.en)}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => removeSelected(cat.folderId, item.id)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-100 dark:text-rose-400 dark:hover:bg-rose-950/60"
                            aria-label={pickLang(lang, 'حذف', 'Retirer', 'Remove')}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Search or Type-Directly Field */}
              <div className="mt-4">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={rawQuery}
                    onChange={(e) =>
                      setQueries((prev) => ({ ...prev, [cat.folderId]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && rawQuery.trim()) {
                        e.preventDefault();
                        if (matchedProviders.length === 1) {
                          addCatalogProvider(cat.folderId, matchedProviders[0]);
                        } else {
                          addCustomProvider(cat.folderId);
                        }
                      }
                    }}
                    placeholder={pickLang(
                      lang,
                      cat.placeholderAr,
                      cat.placeholderFr,
                      enText?.placeholderEn ?? cat.placeholderFr
                    )}
                    className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 pr-10 pl-10 text-sm text-slate-900 outline-none focus:border-teal-700 focus:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-white dark:focus:bg-slate-800"
                  />
                  {rawQuery && (
                    <button
                      type="button"
                      onClick={() =>
                        setQueries((prev) => ({ ...prev, [cat.folderId]: '' }))
                      }
                      className="absolute top-1/2 left-2.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                      aria-label="Clear"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Direct Add Custom Typed Company (No URL required!) */}
                {rawQuery.trim().length > 0 && (
                  <div className="mt-2.5 rounded-xl border border-dashed border-teal-300 bg-teal-50/50 p-3 dark:border-teal-800 dark:bg-teal-950/30">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => addCustomProvider(cat.folderId)}
                        className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        <Plus className="h-4 w-4" />
                        <span>
                          {pickLang(
                            lang,
                            `إضافة "${rawQuery.trim()}" مباشرة`,
                            `Ajouter "${rawQuery.trim()}"`,
                            `Add "${rawQuery.trim()}"`
                          )}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setShowUrlForFolder((prev) => ({
                            ...prev,
                            [cat.folderId]: !prev[cat.folderId],
                          }))
                        }
                        className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                      >
                        {showUrlForFolder[cat.folderId]
                          ? pickLang(lang, 'إخفاء خانة الرابط', 'Masquer le lien', 'Hide URL')
                          : pickLang(lang, '+ إضافة رابط موقع (اختياري)', '+ Ajouter un lien web (optionnel)', '+ Add website URL (optional)')}
                      </button>
                    </div>

                    {showUrlForFolder[cat.folderId] && (
                      <input
                        type="text"
                        dir="ltr"
                        value={customUrlInputs[cat.folderId] ?? ''}
                        onChange={(e) =>
                          setCustomUrlInputs((prev) => ({
                            ...prev,
                            [cat.folderId]: e.target.value,
                          }))
                        }
                        placeholder="https://..."
                        className="font-mono-nums mt-2.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    )}
                  </div>
                )}

                {/* Quick / Filtered Suggestions */}
                {matchedProviders.length > 0 && (
                  <div className="mt-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {normQuery
                          ? pickLang(
                              lang,
                              'نتائج مطابقة (اضغط للإضافة)',
                              'Suggestions (appuyez pour ajouter)',
                              'Matching results (tap to add)'
                            )
                          : pickLang(lang, 'الأكثر استخداماً (اضغط للإضافة)', 'Choix fréquents', 'Popular choices')}
                      </span>
                      {!normQuery && cat.providers.length > cat.popularIds.length && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLists((prev) => ({
                              ...prev,
                              [cat.folderId]: !prev[cat.folderId],
                            }))
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                        >
                          <span>
                            {isExpanded
                              ? pickLang(lang, 'اختصار القائمة', 'Réduire', 'Show less')
                              : pickLang(
                                  lang,
                                  `عرض الكل (${cat.providers.length})`,
                                  `Voir tout (${cat.providers.length})`,
                                  `View all (${cat.providers.length})`
                                )}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {matchedProviders.map((provider) => {
                        const alreadyAddedCount = chosenList.filter(
                          (item) =>
                            item.id === provider.id || item.id.startsWith(`${provider.id}__`)
                        ).length;

                        return (
                          <button
                            key={provider.id}
                            type="button"
                            onClick={() => addCatalogProvider(cat.folderId, provider)}
                            className="flex min-h-[46px] items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-start transition-colors hover:border-teal-600 hover:bg-teal-50/50 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-teal-500"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                                {lang === 'ar' ? provider.labelAr : provider.labelFr}
                              </p>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="truncate">{provider.labelFr}</span>
                                {provider.androidPackage && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex shrink-0 items-center gap-0.5 text-teal-700 dark:text-teal-400">
                                      <Smartphone className="h-3 w-3" />
                                      {pickLang(lang, 'تطبيق', 'App', 'App')}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-teal-400">
                              <Plus className="h-3 w-3" />
                              {alreadyAddedCount > 0
                                ? pickLang(lang, 'إضافة أخرى', 'Autre', 'Add another')
                                : pickLang(lang, 'اختيار', 'Choisir', 'Select')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* Bottom Save Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <ShieldCheck className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
          <span>
            {pickLang(
              lang,
              `تم اختيار ${totalSelectedCount} مؤسسة · تحفظ لمرة واحدة ويمكن تغييرها لاحقاً`,
              `${totalSelectedCount} organisme(s) · Modifiable à tout moment`,
              `${totalSelectedCount} provider(s) selected · Editable anytime`
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onCancelOrSkip && (
            <button
              type="button"
              onClick={onCancelOrSkip}
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:flex-initial dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {isFirstRun
                ? pickLang(lang, 'تخطي الآن', 'Passer', 'Skip')
                : pickLang(lang, 'إلغاء', 'Annuler', 'Cancel')}
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="min-h-[44px] flex-1 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 sm:flex-initial"
          >
            {saving
              ? pickLang(lang, 'جاري الحفظ...', 'Enregistrement...', 'Saving...')
              : isFirstRun
                ? pickLang(lang, 'حفظ اختياراتي وفتح الخزنة', 'Enregistrer et ouvrir le coffre', 'Save & open vault')
                : pickLang(lang, 'حفظ التغييرات', 'Enregistrer', 'Save')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ServiceOnboardingModal: React.FC<ServiceOnboardingModalProps> = ({
  isOpen,
  folders,
  lang,
  onClose,
  onApplySelection,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-slate-50 shadow-2xl sm:rounded-3xl dark:border-slate-800 dark:bg-slate-950">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {pickLang(
                  lang,
                  'تغيير أو إضافة البنوك والشركات',
                  'Modifier vos banques et organismes',
                  'Edit banks & providers'
                )}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {pickLang(
                  lang,
                  'ابحث أو اكتب اسم أي بنك أو لاميتيل (مثل AÉSIO أو CSS لزوجتك) لإضافتها بسهولة.',
                  'Recherchez ou saisissez vos organismes (ex : AÉSIO, CSS...).',
                  'Search or enter your providers (e.g. AÉSIO, CSS, bank...).'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label={pickLang(lang, 'إغلاق', 'Fermer', 'Close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <ProviderSetupContent
            folders={folders}
            lang={lang}
            isFirstRun={false}
            onApplySelection={async (updates) => {
              await onApplySelection(updates);
              onClose();
            }}
            onCancelOrSkip={onClose}
          />
        </div>
      </div>
    </div>
  );
};
