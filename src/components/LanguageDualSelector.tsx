import React from 'react';
import { Languages } from 'lucide-react';
import { VaultLanguage } from '../types/vault';

interface LanguageDualSelectorProps {
  lang: VaultLanguage;
  onSelectLanguage: (nextLang: VaultLanguage) => void;
  compact?: boolean;
}

const LANGUAGE_DISPLAY: Record<VaultLanguage, string> = {
  ar: 'العربية',
  fr: 'Français',
  en: 'English',
  es: 'Español',
  de: 'Deutsch',
  it: 'Italiano',
  pt: 'Português',
  nl: 'Nederlands',
  tr: 'Türkçe',
};

export const LanguageDualSelector: React.FC<LanguageDualSelectorProps> = ({
  lang,
  onSelectLanguage,
  compact = false,
}) => {
  return (
    <div dir="ltr" className="flex shrink-0 items-center gap-1">
      {/* Two-box language selector: Fixed "Langue" slot + User-selected language slot */}
      <div
        className={`flex items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 ${
          compact ? 'min-h-[34px]' : 'min-h-[48px]'
        }`}
      >
        {/* Box 1: Fixed "Langue" label so user always finds language control even if another script is active */}
        <div
          className={`flex shrink-0 items-center gap-1 border-r border-slate-200 bg-slate-900 font-bold text-white dark:border-slate-700 dark:bg-teal-800 ${
            compact ? 'px-2 text-[10px]' : 'px-3.5 text-xs'
          }`}
        >
          <Languages className={compact ? 'h-3 w-3 shrink-0' : 'h-4 w-4 shrink-0'} />
          <span>Langue</span>
        </div>

        {/* Box 2: Chosen language slot filled/selected by the customer */}
        <select
          aria-label="Langue"
          value={lang}
          onChange={(e) => onSelectLanguage(e.target.value as VaultLanguage)}
          className={`bg-slate-50 font-bold text-slate-900 outline-none focus:bg-teal-50/40 dark:bg-slate-800 dark:text-white ${
            compact ? 'px-1.5 text-[11px]' : 'px-3 text-xs sm:text-sm'
          }`}
        >
          <option value="ar">{LANGUAGE_DISPLAY.ar}</option>
          <option value="fr">{LANGUAGE_DISPLAY.fr}</option>
          <option value="en">{LANGUAGE_DISPLAY.en}</option>
          <option value="es">{LANGUAGE_DISPLAY.es}</option>
          <option value="de">{LANGUAGE_DISPLAY.de}</option>
          <option value="it">{LANGUAGE_DISPLAY.it}</option>
          <option value="pt">{LANGUAGE_DISPLAY.pt}</option>
          <option value="nl">{LANGUAGE_DISPLAY.nl}</option>
          <option value="tr">{LANGUAGE_DISPLAY.tr}</option>
        </select>
      </div>
    </div>
  );
};
