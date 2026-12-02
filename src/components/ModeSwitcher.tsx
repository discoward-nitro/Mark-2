import React from 'react';
import type { AssistantMode } from '../../shared/persona';

interface ModeSwitcherProps {
  mode: AssistantMode;
  onChange: (mode: AssistantMode) => void;
  compact?: boolean;
}

const MODES: Array<{ id: AssistantMode; label: string }> = [
  { id: 'jarvis', label: 'JARVIS' },
  { id: 'mix', label: 'MIX' },
  { id: 'ultron', label: 'ULTRON' },
];

export const ModeSwitcher: React.FC<ModeSwitcherProps> = ({
  mode,
  onChange,
  compact = false,
}) => {
  return (
    <div
      role="group"
      aria-label="Assistant style mode"
      className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/45 border border-white/10"
    >
      {MODES.map((item) => {
        const active = mode === item.id;
        const activeClasses =
          item.id === 'ultron'
            ? 'bg-[#FF1744] text-white shadow-[0_0_16px_rgba(255,23,68,0.45)]'
            : item.id === 'jarvis'
              ? 'bg-[#00B8FF] text-slate-950 shadow-[0_0_16px_rgba(0,184,255,0.45)]'
              : 'bg-[#FFB300] text-slate-950 shadow-[0_0_16px_rgba(255,179,0,0.45)]';

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            aria-pressed={active}
            className={`${
              compact ? 'min-h-[38px] text-[11px]' : 'min-h-[44px] text-xs'
            } px-2.5 rounded-lg font-display font-semibold tracking-wider whitespace-nowrap transition-all ${
              active ? activeClasses : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
};
