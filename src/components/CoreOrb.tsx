import React from 'react';
import { VolumeX } from 'lucide-react';
import { MOOD_LABELS, type MoodState } from '../../shared/mood';
import type { AssistantMode } from '../../shared/persona';
import { CoreLogo, type CoreActivityState } from './CoreLogo';

interface CoreOrbProps {
  mode: AssistantMode;
  mood: MoodState;
  isThinking: boolean;
  isSpeaking: boolean;
  isListening: boolean;
  onStopSpeaking: () => void;
  size?: 'sm' | 'md';
  titleOverride?: string;
}

export const CoreOrb: React.FC<CoreOrbProps> = ({
  mode,
  mood,
  isThinking,
  isSpeaking,
  isListening,
  onStopSpeaking,
  size = 'sm',
  titleOverride,
}) => {
  const coreState: CoreActivityState = isSpeaking
    ? 'speaking'
    : isListening
      ? 'listening'
      : isThinking
        ? 'thinking'
        : 'idle';

  const activityLabel = isSpeaking
    ? 'Speaking'
    : isListening
      ? 'Listening'
      : isThinking
        ? 'Thinking'
        : MOOD_LABELS[mood.dominantMood];

  const pxSize = size === 'sm' ? 40 : 54;

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <CoreLogo
        mode={mode}
        state={coreState}
        size={pxSize}
        stressCalm={mood.stressSupportActive}
        label={`SENTINEL core status: ${activityLabel}`}
      />

      <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-display text-sm font-bold tracking-tight text-white truncate">
            {titleOverride || 'SENTINEL Core'}
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            <span className="hud-accent-text font-medium">{activityLabel}</span>
            <span className="mx-1.5 text-slate-600" aria-hidden="true">
              ·
            </span>
            <span>{mode.toUpperCase()}</span>
          </div>
        </div>

        {isSpeaking && (
          <button
            type="button"
            onClick={onStopSpeaking}
            className="min-h-[38px] px-2.5 rounded-xl border border-red-400/40 bg-red-500/15 hover:bg-red-500/25 text-red-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <VolumeX className="w-3.5 h-3.5 shrink-0" />
            <span>Stop</span>
          </button>
        )}
      </div>
    </div>
  );
};
