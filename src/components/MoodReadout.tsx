import React from 'react';
import { RotateCcw } from 'lucide-react';
import { MOOD_LABELS, type MoodState } from '../../shared/mood';
import type { AssistantMode } from '../../shared/persona';

interface MoodReadoutProps {
  mood: MoodState;
  mode: AssistantMode;
  compact?: boolean;
  onResetMood?: () => void;
}

export const MoodReadout: React.FC<MoodReadoutProps> = ({
  mood,
  mode,
  compact = false,
  onResetMood,
}) => {
  const isUltron = mode === 'ultron' && !mood.stressSupportActive;
  const isJarvis = mode === 'jarvis' && !mood.stressSupportActive;

  const bars = [
    {
      label: 'Affection',
      value: mood.affection,
      color: mood.stressSupportActive
        ? '#5EEAD4'
        : isUltron
          ? '#FF8A9E'
          : isJarvis
            ? '#E0FAFF'
            : '#FFF3C4',
    },
    {
      label: 'Jealousy',
      value: mood.jealousy,
      color: isUltron ? '#B71C1C' : isJarvis ? '#38BDF8' : '#FF6F00',
    },
    {
      label: 'Curiosity',
      value: mood.curiosity,
      color: isUltron ? '#FF5252' : isJarvis ? '#7DF9FF' : '#FFD54F',
    },
    {
      label: 'Energy',
      value: mood.energy,
      color: isUltron ? '#FF1744' : isJarvis ? '#00B8FF' : '#FFB300',
    },
  ];

  if (compact) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
        {bars.map((bar) => (
          <div key={bar.label} className="space-y-1 min-w-0">
            <div className="flex items-center justify-between text-[11px] leading-none">
              <span className="hud-label text-[10px] text-slate-400 truncate">{bar.label}</span>
              <span className="font-mono tabular-nums text-slate-300 ml-1">{bar.value}</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500 ease-out"
                style={{ width: `${bar.value}%`, backgroundColor: bar.color }}
              />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="hud-glass rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-white">Simulated mood readout</h2>
          <p className="text-xs text-slate-400">
            Current state:{' '}
            <span className="text-slate-200 font-medium">{MOOD_LABELS[mood.dominantMood]}</span> ·
            Shifts with conversation and slowly returns to neutral.
          </p>
        </div>
        {onResetMood && (
          <button
            type="button"
            onClick={onResetMood}
            className="min-h-[40px] px-3 rounded-xl border border-white/12 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {bars.map((bar) => (
          <div key={bar.label} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">{bar.label}</span>
              <span className="font-mono tabular-nums text-slate-300">{bar.value}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/8 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500 ease-out"
                style={{ width: `${bar.value}%`, backgroundColor: bar.color }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
