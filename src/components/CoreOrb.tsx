import React from 'react';
import { VolumeX } from 'lucide-react';
import { MOOD_LABELS, type MoodState } from '../../shared/mood';
import type { AssistantMode } from '../../shared/persona';

interface CoreOrbProps {
  mode: AssistantMode;
  mood: MoodState;
  isThinking: boolean;
  isSpeaking: boolean;
  isListening: boolean;
  onStopSpeaking: () => void;
  size?: 'sm' | 'md';
}

interface OrbPalette {
  core: string;
  outer: string;
  glow: string;
  ring: string;
}

function resolveOrbPalette(mode: AssistantMode, mood: MoodState): OrbPalette {
  // Stress support always shifts to calming aqua-teal regardless of mode
  if (mood.stressSupportActive || mood.dominantMood === 'protective') {
    return {
      core: '#5EEAD4',
      outer: '#14B8A6',
      glow: 'rgba(45, 212, 191, 0.45)',
      ring: '#2DD4BF',
    };
  }

  // Ultron mode takes over with crimson red
  if (mode === 'ultron') {
    return {
      core: '#FCA5A5',
      outer: '#DC2626',
      glow: 'rgba(239, 68, 68, 0.52)',
      ring: '#EF4444',
    };
  }

  // Mood-driven colors for Jarvis and Mix modes
  if (mood.dominantMood === 'jealous') {
    return {
      core: '#FDA4AF',
      outer: '#E11D48',
      glow: 'rgba(244, 63, 94, 0.48)',
      ring: '#FB7185',
    };
  }

  if (mood.dominantMood === 'devoted') {
    return {
      core: '#67E8F9',
      outer: mode === 'mix' ? '#EC4899' : '#0284C7',
      glow: mode === 'mix' ? 'rgba(236, 72, 153, 0.42)' : 'rgba(34, 211, 238, 0.46)',
      ring: '#22D3EE',
    };
  }

  if (mood.dominantMood === 'curious') {
    return {
      core: '#BAE6FD',
      outer: '#0EA5E9',
      glow: 'rgba(56, 189, 248, 0.48)',
      ring: '#38BDF8',
    };
  }

  if (mood.dominantMood === 'charged') {
    return {
      core: '#93C5FD',
      outer: '#2563EB',
      glow: 'rgba(96, 165, 250, 0.48)',
      ring: '#60A5FA',
    };
  }

  return {
    core: '#A5F3FC',
    outer: '#06B6D4',
    glow: 'rgba(34, 211, 238, 0.44)',
    ring: '#22D3EE',
  };
}

export const CoreOrb: React.FC<CoreOrbProps> = ({
  mode,
  mood,
  isThinking,
  isSpeaking,
  isListening,
  onStopSpeaking,
  size = 'md',
}) => {
  const palette = resolveOrbPalette(mode, mood);
  const dim = size === 'sm' ? 'w-11 h-11' : 'w-14 h-14 sm:w-16 sm:h-16';

  const activityLabel = isSpeaking
    ? 'Speaking'
    : isListening
      ? 'Listening'
      : isThinking
        ? 'Thinking'
        : MOOD_LABELS[mood.dominantMood];

  return (
    <div className="flex items-center gap-3.5 min-w-0">
      {/* Animated Luminous Core Orb */}
      <div
        className={`relative ${dim} shrink-0 flex items-center justify-center`}
        aria-label={`SENTINEL core status: ${activityLabel}`}
      >
        {/* Speaking sonic ripples */}
        {isSpeaking && (
          <>
            <span
              className="absolute inset-0 rounded-full border animate-core-ripple pointer-events-none"
              style={{ borderColor: palette.ring }}
            />
            <span
              className="absolute inset-0 rounded-full border animate-core-ripple-delayed pointer-events-none"
              style={{ borderColor: palette.core }}
            />
          </>
        )}

        {/* Listening radar ripple */}
        {isListening && !isSpeaking && (
          <span
            className="absolute inset-0 rounded-full border-2 animate-core-ripple pointer-events-none"
            style={{ borderColor: palette.ring }}
          />
        )}

        {/* Ambient radial glow */}
        <div
          className={`absolute inset-0 rounded-full blur-md pointer-events-none ${
            isThinking ? 'animate-core-think' : 'animate-core-breathe'
          }`}
          style={{ background: palette.glow }}
        />

        {/* Precision Rotating HUD Rings */}
        <svg
          viewBox="0 0 80 80"
          className={`absolute inset-0 w-full h-full pointer-events-none ${
            isThinking ? 'animate-core-spin-fast' : 'animate-core-spin'
          }`}
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="40"
            cy="40"
            r="36"
            stroke={palette.ring}
            strokeOpacity="0.45"
            strokeWidth="1.4"
            strokeDasharray="18 10 6 10"
          />
        </svg>

        <svg
          viewBox="0 0 80 80"
          className="absolute inset-0 w-full h-full pointer-events-none animate-core-spin-rev"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="40"
            cy="40"
            r="27"
            stroke={palette.core}
            strokeOpacity="0.65"
            strokeWidth="1.6"
            strokeDasharray="24 14"
          />
        </svg>

        {/* Glowing Energy Nucleus */}
        <div
          className={`relative w-[48%] h-[48%] rounded-full border border-white/50 ${
            isThinking ? 'animate-core-think' : 'animate-core-breathe'
          }`}
          style={{
            background: `radial-gradient(circle at 35% 35%, #ffffff 0%, ${palette.core} 38%, ${palette.outer} 100%)`,
            boxShadow: `0 0 18px ${palette.glow}`,
          }}
        />
      </div>

      {/* State & Quick Stop Speaking */}
      <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-display text-sm sm:text-base font-bold tracking-tight text-white truncate">
            SENTINEL Core
          </div>
          <div className="text-xs text-slate-400 truncate">
            <span style={{ color: palette.core }} className="font-medium">
              {activityLabel}
            </span>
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
            className="min-h-[40px] px-3 rounded-xl border border-red-400/40 bg-red-500/15 hover:bg-red-500/25 text-red-200 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <VolumeX className="w-4 h-4 shrink-0" />
            <span>Stop voice</span>
          </button>
        )}
      </div>
    </div>
  );
};
