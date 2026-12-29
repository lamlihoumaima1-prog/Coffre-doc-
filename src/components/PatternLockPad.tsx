import React, { useCallback, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { VaultLanguage } from '../types/vault';
import { pickLang } from '../lib/i18n';

interface PatternLockPadProps {
  onComplete: (patternStr: string) => void;
  savedPattern?: string | null;
  mode?: 'verify' | 'set';
  lang: VaultLanguage;
  error?: string;
  onClearError?: () => void;
}

const DOT_COORDINATES = [
  { id: 0, x: 45, y: 45 },
  { id: 1, x: 125, y: 45 },
  { id: 2, x: 205, y: 45 },
  { id: 3, x: 45, y: 125 },
  { id: 4, x: 125, y: 125 },
  { id: 5, x: 205, y: 125 },
  { id: 6, x: 45, y: 205 },
  { id: 7, x: 125, y: 205 },
  { id: 8, x: 205, y: 205 },
];

const HIT_RADIUS = 30;

export const PatternLockPad: React.FC<PatternLockPadProps> = ({
  onComplete,
  savedPattern,
  mode = 'verify',
  lang,
  error,
  onClearError,
}) => {
  const [selectedDots, setSelectedDots] = useState<number[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentCoord, setCurrentCoord] = useState<{ x: number; y: number } | null>(null);
  const [localFeedback, setLocalFeedback] = useState<string>('');
  const svgRef = useRef<SVGSVGElement | null>(null);

  const getSvgCoordinates = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return null;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = 250 / rect.width;
    const scaleY = 250 / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }, []);

  const findDotNear = useCallback((coord: { x: number; y: number }) => {
    for (const dot of DOT_COORDINATES) {
      const dx = dot.x - coord.x;
      const dy = dot.y - coord.y;
      if (Math.hypot(dx, dy) <= HIT_RADIUS) {
        return dot.id;
      }
    }
    return null;
  }, []);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.preventDefault();
    onClearError?.();
    setLocalFeedback('');
    const coord = getSvgCoordinates(e);
    if (!coord) return;

    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const nearDot = findDotNear(coord);
    if (nearDot !== null) {
      setIsDrawing(true);
      setSelectedDots([nearDot]);
      setCurrentCoord(coord);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDrawing) return;
    e.preventDefault();
    const coord = getSvgCoordinates(e);
    if (!coord) return;

    setCurrentCoord(coord);
    const nearDot = findDotNear(coord);
    if (nearDot !== null && !selectedDots.includes(nearDot)) {
      setSelectedDots((prev) => [...prev, nearDot]);
    }
  };

  const handlePointerUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    setCurrentCoord(null);

    if (selectedDots.length < 3) {
      setLocalFeedback(
        pickLang(
          lang,
          'ارسم على الأقل 3 نقاط لتكوين النمط',
          'Reliez au moins 3 points pour le schéma',
          'Connect at least 3 dots for the pattern'
        )
      );
      setTimeout(() => {
        setSelectedDots([]);
        setLocalFeedback('');
      }, 900);
      return;
    }

    const patternString = selectedDots.join('-');
    onComplete(patternString);
  };

  const handleResetPattern = () => {
    setSelectedDots([]);
    setCurrentCoord(null);
    setLocalFeedback('');
    onClearError?.();
  };

  const lastDot =
    selectedDots.length > 0 ? DOT_COORDINATES[selectedDots[selectedDots.length - 1]] : null;

  const polylinePoints = selectedDots
    .map((dotId) => `${DOT_COORDINATES[dotId].x},${DOT_COORDINATES[dotId].y}`)
    .join(' ');

  const isInvalid = Boolean(error);

  return (
    <div className="flex flex-col items-center">
      <div className="mb-2 text-center">
        <span className="text-xs font-extrabold text-slate-200">
          {mode === 'set'
            ? pickLang(
                lang,
                'ارسم نمط القفل الجديد الخاص بك (صل بين 3 نقاط فأكثر)',
                'Dessinez votre nouveau schéma (au moins 3 points)',
                'Draw your new pattern (connect 3+ dots)'
              )
            : pickLang(
                lang,
                'ارسم نمط القفل (Schéma) لفتح الخزنة',
                'Dessinez votre schéma de déverrouillage',
                'Draw your pattern to unlock'
              )}
        </span>
        {savedPattern && mode === 'verify' && (
          <p className="mt-0.5 text-[11px] font-medium text-emerald-400">
            {pickLang(
              lang,
              'النمط مسجّل ومفعّل',
              'Schéma configuré et actif',
              'Pattern configured & active'
            )}
          </p>
        )}
      </div>

      {/* 3x3 Interactive Pattern Pad Box */}
      <div className="relative touch-none select-none rounded-3xl border border-slate-800 bg-[#07101f] p-3 shadow-2xl">
        <svg
          ref={svgRef}
          viewBox="0 0 250 250"
          className="h-[230px] w-[230px] cursor-crosshair touch-none sm:h-[250px] sm:w-[250px]"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {/* Static Connecting Grid Lines (subtle guide) */}
          <rect
            x="45"
            y="45"
            width="160"
            height="160"
            fill="none"
            stroke="rgba(255,255,255,0.04)"
            strokeWidth="1"
          />

          {/* Connected Lines drawn by user */}
          {selectedDots.length > 1 && (
            <polyline
              points={polylinePoints}
              fill="none"
              stroke={isInvalid ? '#f43f5e' : '#10b981'}
              strokeWidth="6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Active floating rubber-band line to pointer position */}
          {isDrawing && lastDot && currentCoord && (
            <line
              x1={lastDot.x}
              y1={lastDot.y}
              x2={currentCoord.x}
              y2={currentCoord.y}
              stroke={isInvalid ? '#f43f5e' : '#34d399'}
              strokeWidth="4"
              strokeDasharray="4 4"
              strokeLinecap="round"
            />
          )}

          {/* 9 Dots */}
          {DOT_COORDINATES.map((dot) => {
            const isSelected = selectedDots.includes(dot.id);
            const isFirst = selectedDots[0] === dot.id;

            return (
              <g key={dot.id} className="transition-all duration-150">
                {/* Touch Hit Area (invisible) */}
                <circle cx={dot.x} cy={dot.y} r={HIT_RADIUS} fill="transparent" />

                {/* Outer Ring */}
                <circle
                  cx={dot.x}
                  cy={dot.y}
                  r={isSelected ? 18 : 14}
                  fill={
                    isSelected
                      ? isInvalid
                        ? 'rgba(244,63,94,0.2)'
                        : 'rgba(16,185,129,0.2)'
                      : 'rgba(255,255,255,0.03)'
                  }
                  stroke={
                    isSelected
                      ? isInvalid
                        ? '#f43f5e'
                        : '#10b981'
                      : 'rgba(255,255,255,0.15)'
                  }
                  strokeWidth={isSelected ? 2.5 : 1.5}
                />

                {/* Inner Center Dot */}
                <circle
                  cx={dot.x}
                  cy={dot.y}
                  r={isSelected ? 6.5 : 4.5}
                  fill={
                    isSelected
                      ? isInvalid
                        ? '#fda4af'
                        : '#34d399'
                      : isFirst
                        ? '#38bdf8'
                        : '#cbd5e1'
                  }
                />
              </g>
            );
          })}
        </svg>

        {/* Clear / Redraw Floating Button */}
        {selectedDots.length > 0 && !isDrawing && (
          <button
            type="button"
            onClick={handleResetPattern}
            className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-slate-800 text-slate-300 transition-colors hover:bg-slate-700 hover:text-white"
            title={pickLang(lang, 'إعادة الرسم', 'Effacer', 'Reset')}
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Feedback & Error Messages */}
      {(error || localFeedback) && (
        <p className="mt-2 text-center text-xs font-bold text-rose-400">
          {error || localFeedback}
        </p>
      )}

      {/* Helpful Hint */}
      <p className="mt-2 text-center text-[11px] text-slate-400">
        {pickLang(
          lang,
          'حرّك إصبعك عبر النقاط لرسم الشيمة ثم ارفع يدك للتأكيد.',
          'Glissez le doigt sur les points pour tracer le schéma puis relâchez.',
          'Drag your finger across dots to draw the pattern, then release.'
        )}
      </p>
    </div>
  );
};
