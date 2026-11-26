/** Radar mark used in the header. The same drawing is the favicon (src/app/icon.svg). */
export function JobsRadarMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      role="img"
      aria-label="JobsRadar"
    >
      <defs>
        <linearGradient id="jobsradar-mark" x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#22d3ee" />
          <stop offset="1" stopColor="#34d399" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#jobsradar-mark)" />
      <circle cx="16" cy="16" r="9.25" fill="none" stroke="#042f2e" strokeWidth="1.5" />
      <circle cx="16" cy="16" r="5" fill="none" stroke="#042f2e" strokeWidth="1.5" />
      <path d="M16 16 L16 6.75 A9.25 9.25 0 0 1 23.3 10.4 Z" fill="#042f2e" />
      <circle cx="16" cy="16" r="1.7" fill="#042f2e" />
      <circle cx="21.2" cy="12.2" r="1.35" fill="#ecfeff" />
    </svg>
  );
}
