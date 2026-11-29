import React, { useState } from 'react';

const AVATAR_URL = '/src/assets/images/sentinel_avatar_1795932804478.jpg';

interface SentinelAvatarProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-20 h-20',
};

export const SentinelAvatar: React.FC<SentinelAvatarProps> = ({
  size = 'md',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`relative rounded-full overflow-hidden shrink-0 border border-white/12 bg-[#14141C] flex items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
    >
      {!failed ? (
        <img
          src={AVATAR_URL}
          alt="SENTINEL assistant portrait"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover scale-[1.09]"
        />
      ) : (
        <svg
          viewBox="0 0 64 64"
          className="w-2/3 h-2/3 text-rose-500"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M32 8L52 17V33C52 45 43.5 54 32 58C20.5 54 12 45 12 33V17L32 8Z"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="31" r="7" fill="currentColor" />
        </svg>
      )}
    </div>
  );
};
