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
      className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/40 border border-white/10"
    >
      {MODES.map((item) => {
        const active = mode === item.id;
        const activeClasses =
          item.id === 'ultron'
            ? 'bg-red-600/90 text-white shadow-[0_0_14px_rgba(239,68,68,0.4)]'
            : 'bg-cyan-500/90 text-slate-950 shadow-[0_0_14px_rgba(34,211,238,0.35)]';

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            aria-pressed={active}
            className={`${
              compact ? 'min-h-[38px] text-[11px]' : 'min-h-[44px] text-xs'
            } px-2.5 rounded-lg font-semibold tracking-wide whitespace-nowrap transition-all ${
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
