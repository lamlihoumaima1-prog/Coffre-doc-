import { FolderColorKey, VaultLanguage } from '../types/vault';

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDateShort(tsOrIso: number | string, lang: VaultLanguage = 'ar'): string {
  const date = typeof tsOrIso === 'number' ? new Date(tsOrIso) : new Date(tsOrIso);
  if (Number.isNaN(date.getTime())) return '';
  const locale = lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-US' : 'fr-FR';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export interface ExpiryStatus {
  state: 'none' | 'valid' | 'soon' | 'expired';
  daysLeft: number | null;
}

export function getExpiryStatus(expiryDate?: string): ExpiryStatus {
  if (!expiryDate) return { state: 'none', daysLeft: null };
  const target = new Date(`${expiryDate}T23:59:59`);
  if (Number.isNaN(target.getTime())) return { state: 'none', daysLeft: null };
  const now = new Date();
  const diffDays = Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { state: 'expired', daysLeft: diffDays };
  if (diffDays <= 45) return { state: 'soon', daysLeft: diffDays };
  return { state: 'valid', daysLeft: diffDays };
}

export const FOLDER_COLOR_STYLES: Record<
  FolderColorKey,
  { iconBg: string; iconText: string; ring: string }
> = {
  teal: {
    iconBg: 'bg-teal-50 dark:bg-teal-950/60',
    iconText: 'text-teal-700 dark:text-teal-300',
    ring: 'ring-teal-200 dark:ring-teal-800',
  },
  emerald: {
    iconBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    iconText: 'text-emerald-700 dark:text-emerald-300',
    ring: 'ring-emerald-200 dark:ring-emerald-800',
  },
  sky: {
    iconBg: 'bg-sky-50 dark:bg-sky-950/60',
    iconText: 'text-sky-700 dark:text-sky-300',
    ring: 'ring-sky-200 dark:ring-sky-800',
  },
  indigo: {
    iconBg: 'bg-indigo-50 dark:bg-indigo-950/60',
    iconText: 'text-indigo-700 dark:text-indigo-300',
    ring: 'ring-indigo-200 dark:ring-indigo-800',
  },
  slate: {
    iconBg: 'bg-slate-100 dark:bg-slate-800',
    iconText: 'text-slate-700 dark:text-slate-200',
    ring: 'ring-slate-300 dark:ring-slate-700',
  },
  amber: {
    iconBg: 'bg-amber-50 dark:bg-amber-950/60',
    iconText: 'text-amber-700 dark:text-amber-300',
    ring: 'ring-amber-200 dark:ring-amber-800',
  },
  rose: {
    iconBg: 'bg-rose-50 dark:bg-rose-950/60',
    iconText: 'text-rose-700 dark:text-rose-300',
    ring: 'ring-rose-200 dark:ring-rose-800',
  },
  cyan: {
    iconBg: 'bg-cyan-50 dark:bg-cyan-950/60',
    iconText: 'text-cyan-700 dark:text-cyan-300',
    ring: 'ring-cyan-200 dark:ring-cyan-800',
  },
  violet: {
    iconBg: 'bg-violet-50 dark:bg-violet-950/60',
    iconText: 'text-violet-700 dark:text-violet-300',
    ring: 'ring-violet-200 dark:ring-violet-800',
  },
};
