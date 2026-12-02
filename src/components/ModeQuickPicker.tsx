import React from 'react';
import { Check, Volume2, X } from 'lucide-react';
import { MODE_META, type AssistantMode } from '../../shared/persona';
import { CoreLogo } from './CoreLogo';

interface ModeQuickPickerProps {
  open: boolean;
  currentMode: AssistantMode;
  onSelectMode: (mode: AssistantMode) => void;
  onPreviewVoice?: (mode: AssistantMode) => void;
  onClose: () => void;
}

const MODE_ORDER: AssistantMode[] = ['jarvis', 'mix', 'ultron'];

export const ModeQuickPicker: React.FC<ModeQuickPickerProps> = ({
  open,
  currentMode,
  onSelectMode,
  onPreviewVoice,
  onClose,
}) => {
  if (!open) return null;

  const handlePick = (mode: AssistantMode) => {
    try {
      navigator.vibrate?.(12);
    } catch {
      // Ignore if unsupported
    }
    onSelectMode(mode);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Core Mode Selector"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md holo-panel-elevated p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-[10px] font-mono uppercase tracking-[0.22em] hud-accent-text">
              Neural Core Shift
            </div>
            <h2 className="holo-heading text-base font-bold text-white uppercase">
              Select Active Mode
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mode selector"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2.5">
          {MODE_ORDER.map((m) => {
            const meta = MODE_META[m];
            const active = currentMode === m;
            return (
              <div
                key={m}
                className="holo-panel p-3 transition-all"
                style={{
                  borderColor: active ? meta.accentHex : 'rgba(255,255,255,0.12)',
                  boxShadow: active
                    ? `inset 0 0 24px -10px ${meta.accentHex}55, 0 0 24px -12px ${meta.accentHex}80`
                    : undefined,
                }}
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handlePick(m)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div className="shrink-0">
                      <CoreLogo mode={m} state={active ? 'thinking' : 'idle'} size={68} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="font-display text-sm font-bold tracking-wider"
                          style={{ color: meta.accentHex }}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300">
                          {meta.alignment}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-snug line-clamp-2">
                        {meta.shortDesc}
                      </p>
                      <div className="text-[10px] font-mono text-slate-500">
                        {meta.themeLabel} · {meta.voiceSummary}
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-col items-center gap-1.5 shrink-0">
                    {active ? (
                      <span
                        className="w-8 h-8 rounded-full flex items-center justify-center"
                        style={{
                          backgroundColor: `${meta.accentHex}28`,
                          border: `1px solid ${meta.accentHex}`,
                          color: meta.accentHex,
                        }}
                        title="Active mode"
                      >
                        <Check className="w-4 h-4" />
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handlePick(m)}
                        className="px-2.5 py-1.5 text-[11px] font-display font-semibold uppercase tracking-wider border border-white/15 bg-white/5 hover:bg-white/12 text-slate-100"
                      >
                        Shift
                      </button>
                    )}

                    {onPreviewVoice && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPreviewVoice(m);
                        }}
                        aria-label={`Preview ${meta.label} voice`}
                        title="Preview voice"
                        className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <p className="text-[11px] font-mono text-slate-400 text-center">
          Tip: Say &ldquo;switch to ULTRON&rdquo;, &ldquo;JARVIS&rdquo;, or &ldquo;MIX&rdquo; anytime · Style only
        </p>
      </div>
    </div>
  );
};
