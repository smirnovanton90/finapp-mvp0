"use client";

import { useId } from "react";

/** 3D-иконка портрета для заголовков профиля. */
export function Portrait3D({ className }: { className?: string }) {
  const frameId = useId();
  const faceId = useId();

  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={frameId} x2="0.25" y2="1">
          <stop stopColor="#D0B4FF" />
          <stop offset="1" stopColor="#7054E1" />
        </linearGradient>
        <linearGradient id={faceId} x2="0.5" y2="1">
          <stop stopColor="#F9EFFF" />
          <stop offset="1" stopColor="#B294FA" />
        </linearGradient>
      </defs>
      <g transform="rotate(-7 32 32)">
        <rect x="11" y="14" width="46" height="42" rx="9" fill="#5038A6" />
        <rect x="8" y="10" width="46" height="42" rx="9" fill={`url(#${frameId})`} />
        <path
          d="M14 44c1.8-8.5 7.6-13 17-13s15.2 4.5 17 13"
          fill={`url(#${faceId})`}
        />
        <circle cx="31" cy="25" r="8" fill={`url(#${faceId})`} />
        <path d="M14 14.5h30" stroke="#FFF" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}
