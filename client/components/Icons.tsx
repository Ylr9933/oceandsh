export function OceanWaveIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.2" strokeOpacity={0.38} />
      <path d="M3.5 11.2c2.1-1.9 4.4-1.9 6.5 0s4.4 1.9 6.5 0c1.4-1.2 2.7-1.6 4-1.1" />
      <path d="M4.5 15.1c2-1.6 4-1.6 6 0s4 1.6 6 0c1-.8 2-1.1 3-.9" />
      <path d="M12 5.4v2.4M12 5.4l1.4 1.3M12 5.4l-1.4 1.3" />
    </svg>
  );
}
