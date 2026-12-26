export function Mail3D({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="cabinet-mail-body" x2="0.25" y2="1">
          <stop stopColor="#D0B4FF" />
          <stop offset="1" stopColor="#7054E1" />
        </linearGradient>
        <linearGradient id="cabinet-mail-flap" x2="0.5" y2="1">
          <stop stopColor="#F9EFFF" />
          <stop offset="1" stopColor="#B294FA" />
        </linearGradient>
      </defs>
      <g transform="rotate(-10 32 32)">
        <rect x="7" y="16" width="51" height="37" rx="8" fill="#5038A6" />
        <rect x="6" y="12" width="51" height="37" rx="8" fill="url(#cabinet-mail-body)" />
        <path d="m9 44 14-13m30 13L40 31" fill="none" stroke="#A08AEC" strokeWidth="2" />
        <path
          d="M8 16a8 8 0 0 1 7-4h33a8 8 0 0 1 7 4L36 34a7 7 0 0 1-9 0Z"
          fill="url(#cabinet-mail-flap)"
        />
        <path d="M14 15h34" stroke="#FFF" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}
