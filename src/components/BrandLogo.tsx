import { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 32, className = '' }: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `lc-bg-${uid}`;
  const aId = `lc-a-${uid}`;
  const bId = `lc-b-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#161C28" />
          <stop offset="100%" stopColor="#090C12" />
        </linearGradient>
        <linearGradient id={aId} x1="18" y1="18" x2="46" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="55%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id={bId} x1="46" y1="18" x2="18" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="65%" stopColor="#BAE6FD" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.4" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        stroke="white"
        strokeOpacity="0.12"
        strokeWidth="1.5"
      />
      <path
        d="M19 23.5C19 20.4624 21.4624 18 24.5 18H31.5L45 31.5V40.5C45 43.5376 42.5376 46 39.5 46H32.5L19 32.5V23.5Z"
        fill={`url(#${aId})`}
        fillOpacity="0.2"
      />
      <path
        d="M20.5 20.5L43.5 43.5"
        stroke={`url(#${aId})`}
        strokeWidth="5.2"
        strokeLinecap="round"
      />
      <path
        d="M43.5 20.5L20.5 43.5"
        stroke={`url(#${bId})`}
        strokeWidth="5.2"
        strokeLinecap="round"
      />
      <path d="M32 26.2L37.8 32L32 37.8L26.2 32L32 26.2Z" fill="#0B0F17" />
      <path d="M32 28.4L35.6 32L32 35.6L28.4 32L32 28.4Z" fill="#F8FAFC" />
    </svg>
  );
}
