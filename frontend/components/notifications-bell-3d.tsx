export function NotificationsBell3D({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="notif-bell-body" x1="19" y1="13" x2="46" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#E1D6FF" />
          <stop offset="0.42" stopColor="#A894F7" />
          <stop offset="1" stopColor="#6C5DD7" />
        </linearGradient>
        <linearGradient id="notif-bell-rim" x1="13" y1="43" x2="51" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#E9E2FF" />
          <stop offset="0.5" stopColor="#AE9BF8" />
          <stop offset="1" stopColor="#7B68DD" />
        </linearGradient>
        <linearGradient id="notif-bell-loop" x1="27" y1="8" x2="38" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#D8CCFF" />
          <stop offset="1" stopColor="#8E7BEA" />
        </linearGradient>
        <radialGradient id="notif-bell-clapper" cx="0.35" cy="0.28" r="0.85">
          <stop offset="0" stopColor="#FFD8B8" />
          <stop offset="0.5" stopColor="#FF9D77" />
          <stop offset="1" stopColor="#E56B57" />
        </radialGradient>
        <filter id="notif-bell-shadow" x="-25%" y="-20%" width="150%" height="150%">
          <feDropShadow dx="0" dy="2.2" stdDeviation="2" floodColor="#2B1B63" floodOpacity="0.35" />
        </filter>
      </defs>
      <g filter="url(#notif-bell-shadow)">
        <path
          d="M26 14.5C26 10.6 28.7 8 32 8s6 2.6 6 6.5V13h-4.2v-.6c0-1.2-.8-2.1-1.8-2.1s-1.8.9-1.8 2.1V13H26v1.5Z"
          fill="url(#notif-bell-loop)"
        />
        <path
          d="M32 12.5c-8.3 0-13.6 6.1-14.2 14.2-.4 5.4-1.7 9.8-4.6 13.1-1 1.1-.4 2.9 1.1 3.1 5.4.7 11.5 1.1 17.7 1.1s12.3-.4 17.7-1.1c1.5-.2 2.1-2 1.1-3.1-2.9-3.3-4.2-7.7-4.6-13.1C45.6 18.6 40.3 12.5 32 12.5Z"
          fill="url(#notif-bell-body)"
        />
        <rect x="12.5" y="42.5" width="39" height="6.5" rx="3.25" fill="url(#notif-bell-rim)" />
        <path
          d="M24.5 19.5c1.1-2.4 3.2-3.9 5.6-4.4"
          stroke="rgba(255,255,255,0.68)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <ellipse
          cx="21.5"
          cy="30"
          rx="2.2"
          ry="6.5"
          transform="rotate(14 21.5 30)"
          fill="rgba(255,255,255,0.3)"
        />
        <circle cx="32" cy="52.5" r="5.2" fill="url(#notif-bell-clapper)" />
        <ellipse cx="30.2" cy="50.8" rx="1.7" ry="1.2" fill="rgba(255,255,255,0.6)" />
      </g>
    </svg>
  );
}
