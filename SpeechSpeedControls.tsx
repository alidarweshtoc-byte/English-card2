import { Gauge, Minus, Plus, TrendingUp } from 'lucide-react';
import { getSpeechRateLabelAr, SPEECH_RATE_STEPS } from '../utils/audioPlayer';

interface SpeechSpeedControlsProps {
  rate: number;
  onChangeRate: (nextRate: number) => void;
  onPlayGraduated?: () => void;
  isGraduatedPlaying?: boolean;
  graduatedStepRate?: number | null;
  compact?: boolean;
}

export function SpeechSpeedControls({
  rate,
  onChangeRate,
  onPlayGraduated,
  isGraduatedPlaying = false,
  graduatedStepRate = null,
  compact = false,
}: SpeechSpeedControlsProps) {
  const currentIdx = SPEECH_RATE_STEPS.findIndex((s) => Math.abs(s - rate) < 0.04);
  const resolvedIdx = currentIdx >= 0 ? currentIdx : 2;

  function stepDown() {
    const nextIdx = Math.max(0, resolvedIdx - 1);
    onChangeRate(SPEECH_RATE_STEPS[nextIdx]);
  }

  function stepUp() {
    const nextIdx = Math.min(SPEECH_RATE_STEPS.length - 1, resolvedIdx + 1);
    onChangeRate(SPEECH_RATE_STEPS[nextIdx]);
  }

  const quickButtons = [
    { label: 'بطيء', value: 0.75 },
    { label: 'عادي', value: 1.0 },
    { label: 'سريع', value: 1.25 },
  ];

  return (
    <div
      className={`flex flex-wrap items-center gap-2 ${
        compact ? 'text-xs' : 'text-xs sm:text-sm'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Slow / Normal / Fast Quick Presets */}
      <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 p-0.5">
        {quickButtons.map((btn) => {
          const active = Math.abs(rate - btn.value) < 0.06;
          return (
            <button
              key={btn.value}
              type="button"
              onClick={() => onChangeRate(btn.value)}
              className={`rounded-lg px-3 py-1.5 min-h-[38px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-800 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-900/60'
              }`}
            >
              {btn.label}
            </button>
          );
        })}
      </div>

      {/* Stepped +/- Graduation */}
      <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 min-h-[40px]">
        <button
          type="button"
          onClick={stepDown}
          disabled={resolvedIdx <= 0}
          aria-label="إبطاء النطق خطوة"
          className="rounded-lg p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span
          dir="ltr"
          title={getSpeechRateLabelAr(rate)}
          className="inline-flex items-center gap-1 px-1.5 font-mono font-extrabold text-black dark:text-white tabular-nums"
        >
          <Gauge className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
          <span>{rate.toFixed(rate % 1 === 0 ? 1 : 2).replace(/0$/, '')}x</span>
        </span>
        <button
          type="button"
          onClick={stepUp}
          disabled={resolvedIdx >= SPEECH_RATE_STEPS.length - 1}
          aria-label="تسريع النطق خطوة"
          className="rounded-lg p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Graduated Slow -> Medium -> Fast Sequence Button */}
      {onPlayGraduated && (
        <button
          type="button"
          onClick={onPlayGraduated}
          title="استماع متدرج من البطيء إلى السريع"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 min-h-[40px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
            isGraduatedPlaying
              ? 'border-indigo-700 bg-indigo-600 text-white shadow-xs'
              : 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/35 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/45'
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          <span>
            {isGraduatedPlaying && graduatedStepRate
              ? `تدرج (${graduatedStepRate}x)...`
              : 'تدرج بطيء ← سريع'}
          </span>
        </button>
      )}
    </div>
  );
}
