import { useId } from "react";

const KEY_SHAPE = "M30 27h23l6 5-6 5h-3l-3-3-3 3h-4l-3-3-3 3h-4a14 14 0 1 1 0-10ZM17 26a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z";

export function Key3D({ className }: { className?: string }) {
  const gradientId = useId();

  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="12" y1="17" x2="32" y2="47" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F9EFFF" />
          <stop offset="0.45" stopColor="#C5A9FF" />
          <stop offset="1" stopColor="#7956DF" />
        </linearGradient>
      </defs>
      <g transform="rotate(-42 32 32)" fillRule="evenodd">
        <path d={KEY_SHAPE} transform="translate(0 4)" fill="#5038A6" />
        <path d={KEY_SHAPE} fill={`url(#${gradientId})`} />
        <path d="M8 28a10 10 0 0 1 10-7m14 8h19" fill="none" stroke="#FFF" strokeOpacity=".55" strokeWidth="1.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}
