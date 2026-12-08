import React, { useId } from 'react';

export default function MinimalWeatherIcon({ slug, isDay = 1, className = 'w-6 h-6' }) {
  const uid = useId().replace(/:/g, '');

  // Radiant Golden Sun
  if (slug === 'clear-day') {
    return (
      <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} fill="none">
        <defs>
          <radialGradient id={`sun-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="65%" stopColor="#FBBF24" />
            <stop offset="100%" stopColor="#F59E0B" />
          </radialGradient>
        </defs>
        <circle cx="16" cy="16" r="10" fill="rgba(251, 191, 36, 0.22)" />
        <circle cx="16" cy="16" r="6.2" fill={`url(#sun-${uid})`} />
        <g stroke="#FCD34D" strokeWidth="1.8" strokeLinecap="round">
          <line x1="16" y1="3.5" x2="16" y2="6" />
          <line x1="16" y1="26" x2="16" y2="28.5" />
          <line x1="3.5" y1="16" x2="6" y2="16" />
          <line x1="26" y1="16" x2="28.5" y2="16" />
          <line x1="7.2" y1="7.2" x2="9" y2="9" />
          <line x1="23" y1="23" x2="24.8" y2="24.8" />
          <line x1="24.8" y1="7.2" x2="23" y2="9" />
          <line x1="9" y1="23" x2="7.2" y2="24.8" />
        </g>
      </svg>
    );
  }

  // Glowing Amber/Indigo Crescent Moon
  if (slug === 'clear-night') {
    return (
      <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} fill="none">
        <defs>
          <linearGradient id={`moon-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="55%" stopColor="#A5B4FC" />
            <stop offset="100%" stopColor="#6366F1" />
          </linearGradient>
        </defs>
        <circle cx="16" cy="16" r="10.5" fill="rgba(129, 140, 248, 0.18)" />
        <path
          d="M21.8 18.6A7.6 7.6 0 0 1 13.4 10.2a7.6 7.6 0 0 1 1.1-3.9 8.2 8.2 0 1 0 11.2 11.2 7.5 7.5 0 0 1-3.9 1.1Z"
          fill={`url(#moon-${uid})`}
        />
        <circle cx="22.5" cy="9.5" r="1.1" fill="#FDE68A" />
        <circle cx="25" cy="13.5" r="0.7" fill="#C7D2FE" />
      </svg>
    );
  }

  // Crisp White-and-Blue Cloud with Cyan Rain Drops
  if (slug === 'rain') {
    return (
      <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} fill="none">
        <defs>
          <linearGradient id={`rcloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F8FAFC" />
            <stop offset="100%" stopColor="#93C5FD" />
          </linearGradient>
        </defs>
        <path
          d="M9.5 20.5h13.2a4.3 4.3 0 0 0 .5-8.6 6 6 0 0 0-11.5-1.5A4.8 4.8 0 0 0 9.5 20.5Z"
          fill={`url(#rcloud-${uid})`}
        />
        <g stroke="#22D3EE" strokeWidth="2" strokeLinecap="round">
          <line x1="11.5" y1="23.5" x2="10.2" y2="27" />
          <line x1="16.2" y1="23.5" x2="14.9" y2="27" />
          <line x1="20.9" y1="23.5" x2="19.6" y2="27" />
        </g>
      </svg>
    );
  }

  // Vivid Electric Lightning Bolt + Storm Cloud
  if (slug === 'thunderstorm') {
    return (
      <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} fill="none">
        <defs>
          <linearGradient id={`scloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="100%" stopColor="#818CF8" />
          </linearGradient>
        </defs>
        <circle cx="16" cy="18" r="10" fill="rgba(139, 92, 246, 0.18)" />
        <path
          d="M9.5 19.5h13a4.2 4.2 0 0 0 .5-8.4 5.8 5.8 0 0 0-11.2-1.4A4.6 4.6 0 0 0 9.5 19.5Z"
          fill={`url(#scloud-${uid})`}
        />
        <path
          d="M17.2 19.5l-3.4 4.8h3l-1.4 4.2 4.8-5.6h-3l1.6-3.4h-1.6Z"
          fill="#FACC15"
        />
      </svg>
    );
  }

  // Glacial Ice Snow Cloud
  if (slug === 'snow') {
    return (
      <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} fill="none">
        <defs>
          <linearGradient id={`sncloud-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#BAE6FD" />
          </linearGradient>
        </defs>
        <path
          d="M9.5 19.5h13a4.2 4.2 0 0 0 .5-8.4 5.8 5.8 0 0 0-11.2-1.4A4.6 4.6 0 0 0 9.5 19.5Z"
          fill={`url(#sncloud-${uid})`}
        />
        <circle cx="11.5" cy="24.2" r="1.4" fill="#67E8F9" />
        <circle cx="16.2" cy="26.2" r="1.4" fill="#E0F2FE" />
        <circle cx="20.8" cy="24.2" r="1.4" fill="#67E8F9" />
      </svg>
    );
  }

  // Partly Cloudy / Cloudy (Sun or Moon peeking behind duotone cloud)
  return (
    <svg viewBox="0 0 32 32" className={`${className} overflow-visible`} fill="none">
      <defs>
        <linearGradient id={`cbody-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="100%" stopColor="#94A3B8" />
        </linearGradient>
      </defs>
      {isDay ? (
        <circle cx="21.5" cy="11.5" r="4.6" fill="#FBBF24" />
      ) : (
        <path
          d="M23 13.8a4.5 4.5 0 0 1-5-5 4.5 4.5 0 0 1 .6-2.2 4.8 4.8 0 1 0 6.6 6.6 4.3 4.3 0 0 1-2.2.6Z"
          fill="#A5B4FC"
        />
      )}
      <path
        d="M8.5 23h13.8a4.2 4.2 0 0 0 .5-8.4 5.8 5.8 0 0 0-11.2-1.4A4.7 4.7 0 0 0 8.5 23Z"
        fill={`url(#cbody-${uid})`}
      />
    </svg>
  );
}
