export function Clock3D({ className }: { className?: string }) {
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
        <linearGradient id="clock-rim" x1="12" y1="8" x2="52" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#E5D6FF" />
          <stop offset="0.45" stopColor="#B090FA" />
          <stop offset="1" stopColor="#6C5DD7" />
        </linearGradient>
        <radialGradient
          id="clock-face"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(26 23) rotate(55) scale(30 32)"
        >
          <stop offset="0" stopColor="#FBF7FF" />
          <stop offset="0.55" stopColor="#E4D9FF" />
          <stop offset="1" stopColor="#C3B0F7" />
        </radialGradient>
        <linearGradient
          id="clock-hand"
          x1="25"
          y1="22"
          x2="41"
          y2="34"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#FFB199" />
          <stop offset="1" stopColor="#E85F73" />
        </linearGradient>
        <filter id="clock-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="2" stdDeviation="1.8" floodColor="#2B1B63" floodOpacity="0.35" />
        </filter>
      </defs>
      <g filter="url(#clock-shadow)">
        <circle cx="32" cy="32" r="25" fill="url(#clock-rim)" />
        <circle cx="32" cy="31.5" r="19.5" fill="url(#clock-face)" />
        <circle
          cx="32"
          cy="31.5"
          r="19.5"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1.2"
        />
        <circle cx="32" cy="16.5" r="1.4" fill="#8B72E8" />
        <circle cx="47" cy="31.5" r="1.4" fill="#8B72E8" />
        <circle cx="32" cy="46.5" r="1.4" fill="#8B72E8" />
        <circle cx="17" cy="31.5" r="1.4" fill="#8B72E8" />
        <path
          d="M32 31.5L25.5 25.5"
          stroke="url(#clock-hand)"
          strokeWidth="3.4"
          strokeLinecap="round"
        />
        <path
          d="M32 31.5L40.5 22.5"
          stroke="url(#clock-hand)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="32" cy="31.5" r="2.4" fill="#FFFFFF" />
        <circle cx="32" cy="31.5" r="1.2" fill="#9A7FF0" />
        <path
          d="M14.5 22C17 15 23 10.4 30 9.6"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <ellipse
          cx="22"
          cy="45"
          rx="10"
          ry="4"
          transform="rotate(-25 22 45)"
          fill="rgba(255,255,255,0.16)"
        />
      </g>
    </svg>
  );
}
