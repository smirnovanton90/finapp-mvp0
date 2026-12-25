export function NotificationsBell3D({
  className,
  animated = true,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={
        animated
          ? className
            ? `notifications-bell-ring ${className}`
            : "notifications-bell-ring"
          : className
      }
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient
          id="notif-bell-knob"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(58 11) rotate(52) scale(21)"
        >
          <stop offset="0" stopColor="#E6C9FF" />
          <stop offset="0.45" stopColor="#B175FB" />
          <stop offset="1" stopColor="#7B45E3" />
        </radialGradient>
        <linearGradient
          id="notif-bell-body"
          x1="28"
          y1="25"
          x2="104"
          y2="108"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#DBA9FF" />
          <stop offset="0.3" stopColor="#AE70FA" />
          <stop offset="0.66" stopColor="#8B4EF2" />
          <stop offset="1" stopColor="#6A3AD8" />
        </linearGradient>
        <radialGradient
          id="notif-bell-clapper"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(57 108) rotate(62) scale(25)"
        >
          <stop offset="0" stopColor="#FFAA9B" />
          <stop offset="0.48" stopColor="#FF6B73" />
          <stop offset="1" stopColor="#D93E59" />
        </radialGradient>
        <radialGradient
          id="notif-bell-hi"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(43 43) rotate(58) scale(31 39)"
        >
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.58" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient
          id="notif-bell-hi-lower"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(30 95) rotate(-8) scale(23 16)"
        >
          <stop offset="0" stopColor="#F0D0FF" stopOpacity="0.62" />
          <stop offset="1" stopColor="#F0D0FF" stopOpacity="0" />
        </radialGradient>
        <radialGradient
          id="notif-bell-shade"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(105 87) rotate(120) scale(35 47)"
        >
          <stop offset="0" stopColor="#4721B5" stopOpacity="0.42" />
          <stop offset="1" stopColor="#4721B5" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id="notif-bell-bottom-shade"
          x1="64"
          y1="95"
          x2="64"
          y2="112"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#4B24B8" stopOpacity="0" />
          <stop offset="1" stopColor="#4B24B8" stopOpacity="0.38" />
        </linearGradient>
        <clipPath id="notif-bell-body-clip">
          <path d="M64 23C48 23 38 34 35 50C33 62 32 72 28 82C25 90 18 94 15 99C11.5 104 13 108 18 108.5C36 110.5 92 110.5 110 108.5C115 108 116.5 104 113 99C110 94 103 90 100 82C96 72 95 62 93 50C90 34 80 23 64 23Z" />
        </clipPath>
      </defs>

      {/* Язычок колокольчика — рисуем первым, тело перекрывает его сверху */}
      <circle cx="64" cy="105" r="17.5" fill="url(#notif-bell-clapper)" />
      <ellipse
        cx="56"
        cy="113"
        rx="5.5"
        ry="2.8"
        transform="rotate(-25 56 113)"
        fill="#FFFFFF"
        opacity="0.35"
      />

      {/* Верхний шарик */}
      <circle cx="64" cy="17" r="11" fill="url(#notif-bell-knob)" />
      <ellipse
        cx="59.5"
        cy="11.5"
        rx="4"
        ry="2.4"
        transform="rotate(-28 59.5 11.5)"
        fill="#FFFFFF"
        opacity="0.38"
      />

      {/* Тело колокольчика */}
      <path
        d="M64 23C48 23 38 34 35 50C33 62 32 72 28 82C25 90 18 94 15 99C11.5 104 13 108 18 108.5C36 110.5 92 110.5 110 108.5C115 108 116.5 104 113 99C110 94 103 90 100 82C96 72 95 62 93 50C90 34 80 23 64 23Z"
        fill="url(#notif-bell-body)"
      />
      <g clipPath="url(#notif-bell-body-clip)">
        <circle cx="43" cy="43" r="39" fill="url(#notif-bell-hi)" />
        <ellipse cx="30" cy="95" rx="23" ry="16" fill="url(#notif-bell-hi-lower)" />
        <circle cx="105" cy="87" r="47" fill="url(#notif-bell-shade)" />
        <rect x="0" y="95" width="128" height="17" fill="url(#notif-bell-bottom-shade)" />
      </g>
    </svg>
  );
}
