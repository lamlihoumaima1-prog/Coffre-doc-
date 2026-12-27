import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Fingerprint,
  KeyRound,
  Lock,
  Maximize2,
  Minimize2,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { VaultLanguage } from '../types/vault';
import { pickLang } from '../lib/i18n';
import {
  clearSessionUnlockProof,
  GUARD_PIN_UPDATED_EVENT,
  GuardConfig,
  loadGuardConfig,
  LOCK_SMART_GUARD_NOW_EVENT,
  OPEN_SMART_GUARD_SETTINGS_EVENT,
  saveGuardConfig,
  STORAGE_CONFIG_KEY,
  STORAGE_LOCK_DEADLINE_KEY,
  writeSessionUnlockProof,
} from '../utils/smartGuardPin';

interface SmartGuardHeaderControlProps {
  lang: VaultLanguage;
  appName?: string;
}

const STORAGE_MANUAL_LOCK_KEY = 'amigo_sg_manual_lock_v1';

export const SmartGuardHeaderControl: React.FC<SmartGuardHeaderControlProps> = ({
  lang,
  appName = 'MyDoc Vault',
}) => {
  const [cfg, setCfg] = useState<GuardConfig>(() => loadGuardConfig());
  const [expanded, setExpanded] = useState(false);
  const [timedSecondsLeft, setTimedSecondsLeft] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const syncFromStorage = useCallback(() => {
    setCfg(loadGuardConfig());
  }, []);

  useEffect(() => {
    const onUpdated = () => syncFromStorage();
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === STORAGE_CONFIG_KEY) {
        syncFromStorage();
      }
    };
    window.addEventListener(GUARD_PIN_UPDATED_EVENT, onUpdated);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(GUARD_PIN_UPDATED_EVENT, onUpdated);
      window.removeEventListener('storage', onStorage);
    };
  }, [syncFromStorage]);

  useEffect(() => {
    if (!cfg.enabled || cfg.unlockPersistence !== 'lock_2min') {
      setTimedSecondsLeft(null);
      return;
    }
    const tick = () => {
      const deadline = Number(sessionStorage.getItem(STORAGE_LOCK_DEADLINE_KEY) || 0);
      if (!deadline || Number.isNaN(deadline)) {
        setTimedSecondsLeft(600);
        return;
      }
      setTimedSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [cfg.enabled, cfg.unlockPersistence]);

  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setExpanded(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [expanded]);

  const isTimedMode = cfg.enabled && cfg.unlockPersistence === 'lock_2min';
  const isSeniorMode = cfg.enabled && cfg.mode === 'seniors';
  const isAppCodeOnly =
    cfg.enabled &&
    cfg.mode !== 'seniors' &&
    cfg.requirePersonalPin !== false &&
    cfg.requirePostalCode === false &&
    cfg.requirePhoneLast3 === false &&
    cfg.requireInstantCode === false &&
    cfg.requireSlider === false;

  const secs = timedSecondsLeft ?? 600;
  const mm = Math.floor(secs / 60);
  const ss = String(secs % 60).padStart(2, '0');
  const timedClock = `${mm}:${ss}`;

  const activeModeLabel = !cfg.enabled
    ? pickLang(lang, 'معطّل', 'Désactivé', 'Disabled')
    : isSeniorMode
      ? pickLang(
          lang,
          cfg.biometricCredId ? 'سينيور · بصمة' : 'مود سينيور',
          cfg.biometricCredId ? 'Senior · Bio' : 'Mode Senior',
          cfg.biometricCredId ? 'Senior · Bio' : 'Senior Mode'
        )
      : isAppCodeOnly
        ? pickLang(lang, 'كود التطبيق', 'Code App', 'App Code')
        : pickLang(lang, 'مود جينيور', 'Mode Junior', 'Junior Mode');

  const statusBottom = !cfg.enabled
    ? pickLang(lang, 'حالة الحارس', 'État garde', 'Guard status')
    : isTimedMode
      ? pickLang(lang, `زمني ${timedClock}`, `Temp. ${timedClock}`, `Timed ${timedClock}`)
      : pickLang(lang, 'دائم', 'Illimité', 'Unlimited');

  const statusIconColor = !cfg.enabled
    ? 'text-slate-300'
    : isTimedMode
      ? 'text-sky-400'
      : 'text-emerald-400';

  const statusDotColor = !cfg.enabled
    ? 'bg-slate-400'
    : isTimedMode
      ? 'bg-sky-400'
      : 'bg-emerald-400';

  const ModeIcon = !cfg.enabled
    ? ShieldOff
    : isSeniorMode
      ? Fingerprint
      : isAppCodeOnly
        ? KeyRound
        : ShieldCheck;

  const handleLockNow = () => {
    setExpanded(false);
    window.dispatchEvent(new CustomEvent(LOCK_SMART_GUARD_NOW_EVENT));
  };

  const handleToggleTiming = () => {
    if (!cfg.enabled) {
      setExpanded(false);
      window.dispatchEvent(new CustomEvent(OPEN_SMART_GUARD_SETTINGS_EVENT));
      return;
    }
    const nextPersistence = cfg.unlockPersistence === 'lock_2min' ? 'keep_open' : 'lock_2min';
    if (nextPersistence === 'lock_2min') {
      sessionStorage.setItem(STORAGE_LOCK_DEADLINE_KEY, String(Date.now() + 600_000));
    } else {
      sessionStorage.removeItem(STORAGE_LOCK_DEADLINE_KEY);
    }
    const next: GuardConfig = { ...cfg, unlockPersistence: nextPersistence };
    saveGuardConfig(next, appName);
    writeSessionUnlockProof(next);
    setCfg(next);
    window.dispatchEvent(new CustomEvent(GUARD_PIN_UPDATED_EVENT));
  };

  const handleOpenSettings = () => {
    setExpanded(false);
    window.dispatchEvent(new CustomEvent(OPEN_SMART_GUARD_SETTINGS_EVENT));
  };

  const handleDisableOrPrompt = () => {
    if (cfg.enabled) {
      const next: GuardConfig = {
        ...cfg,
        enabled: false,
        failedAttempts: 0,
        lockoutUntil: 0,
        recoveryRequired: false,
      };
      saveGuardConfig(next, appName);
      clearSessionUnlockProof();
      try {
        localStorage.removeItem(STORAGE_MANUAL_LOCK_KEY);
      } catch {
        // ignore
      }
      setCfg(next);
      window.dispatchEvent(new CustomEvent(GUARD_PIN_UPDATED_EVENT));
      setExpanded(false);
      return;
    }
    setExpanded(false);
    window.dispatchEvent(new CustomEvent(OPEN_SMART_GUARD_SETTINGS_EVENT));
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      {/* Compact single Guard Pill right beside Account in top bar */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-label={pickLang(
          lang,
          `حالة الحارس: ${activeModeLabel}`,
          `État de la garde : ${activeModeLabel}`,
          `Guard status: ${activeModeLabel}`
        )}
        className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#0d1829] px-2.5 text-[10.5px] font-bold text-white shadow-xs transition-colors hover:bg-slate-800 active:scale-95"
      >
        <span className="relative flex shrink-0 items-center justify-center">
          <ModeIcon className={`h-3.5 w-3.5 ${statusIconColor}`} />
          <span
            className={`absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full ring-2 ring-[#0d1829] ${statusDotColor}`}
          />
        </span>
        <span className="max-w-[92px] truncate whitespace-nowrap">{activeModeLabel}</span>
        {isTimedMode && (
          <span className="tabular-nums text-[9.5px] font-semibold text-sky-300">
            {timedClock}
          </span>
        )}
        {expanded ? (
          <Minimize2 className="h-3 w-3 shrink-0 text-emerald-400" />
        ) : (
          <Maximize2 className="h-3 w-3 shrink-0 text-emerald-400" />
        )}
      </button>

      {/* Expanded 4-box Guard Bar anchored cleanly right below the top bar */}
      {expanded && (
        <div
          dir="ltr"
          className="fixed top-[56px] right-2.5 left-2.5 z-50 mx-auto max-w-md rounded-2xl border border-slate-700/90 bg-[#0b1224] p-1.5 shadow-2xl sm:absolute sm:top-full sm:right-auto sm:left-auto sm:start-0 sm:mt-1.5 sm:w-[340px]"
        >
          <div
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            className="grid grid-cols-4 overflow-hidden rounded-xl border border-slate-700/70 bg-[#0d1829]"
          >
            {/* 1. Fermer écran / إغلاق الشاشة */}
            <button
              type="button"
              onClick={handleLockNow}
              className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 bg-[#0d1829] px-1 py-1.5 text-center leading-tight text-amber-400 transition-colors hover:bg-slate-800"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span className="text-[10px] font-bold">
                {pickLang(lang, 'إغلاق', 'Fermer', 'Lock')}
              </span>
              <span className="text-[9px] font-semibold opacity-90">
                {pickLang(lang, 'الشاشة', 'écran', 'screen')}
              </span>
            </button>

            {/* 2. Active Mode / Guard Status */}
            <button
              type="button"
              onClick={handleToggleTiming}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 border-x border-slate-700/70 px-1 py-1.5 text-center leading-tight transition-colors ${
                !cfg.enabled
                  ? 'bg-[#0d1829] text-slate-300 hover:bg-slate-800'
                  : isTimedMode
                    ? 'bg-[#142430] text-sky-400 hover:bg-slate-800'
                    : 'bg-[#142430] text-emerald-400 hover:bg-slate-800'
              }`}
            >
              <ModeIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-full truncate text-[9.5px] font-bold">{activeModeLabel}</span>
              <span className="tabular-nums text-[9px] font-semibold opacity-90">
                {statusBottom}
              </span>
            </button>

            {/* 3. Activer la garde / تفعيل الحارس */}
            <button
              type="button"
              onClick={handleOpenSettings}
              className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 bg-[#059669] px-1 py-1.5 text-center leading-tight text-white transition-colors hover:bg-emerald-500"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="text-[10px] font-bold">
                {pickLang(lang, 'تفعيل', 'Activer', 'Activate')}
              </span>
              <span className="text-[9px] font-semibold opacity-95">
                {pickLang(lang, 'الحارس', 'la garde', 'guard')}
              </span>
            </button>

            {/* 4. Désactiver la garde / تعطيل الحارس */}
            <button
              type="button"
              onClick={handleDisableOrPrompt}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-center leading-tight text-white transition-colors ${
                cfg.enabled
                  ? 'bg-[#be123c] hover:bg-rose-600'
                  : 'bg-[#881337]/90 text-rose-100 hover:bg-[#9f1239]'
              }`}
            >
              {cfg.enabled ? (
                <ShieldOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="text-[10px] font-bold">
                {pickLang(lang, 'تعطيل', 'Désactiver', 'Disable')}
              </span>
              <span className="text-[9px] font-semibold opacity-95">
                {pickLang(lang, 'الحارس', 'la garde', 'guard')}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
