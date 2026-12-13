/** DiskPilot işareti: disk plakası üzerinde gösterge ibresi. */
export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id="dp-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4C74FF" />
          <stop offset="1" stopColor="#2343C8" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="url(#dp-logo-g)" />
      <path d="M7.5 21.5a9 9 0 1 1 17 0" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M7.5 21.5a9 9 0 0 1 12.2-11.4" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M16 18.2 L21.6 11.4" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="16" cy="18.4" r="2.3" fill="#fff" />
    </svg>
  );
}
