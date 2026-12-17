export interface MarineIconProps {
  size?: number;
  className?: string;
}

/** Graceful leaping dolphin above a calm coastal swell crest. */
export function DolphinIcon({ size = 16, className }: MarineIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M5 14.5C7.2 8.2 13.2 5.6 18.6 8.2c1.2.6 1.8 1.6 1.4 2.4-.9.5-2.1.3-3.2 0-1.1 1.9-3.3 3.1-6.1 3.3" />
      <path d="M11.2 7.8l1.2-3 2.2 2" />
      <path d="M5 14.5L2.8 13.1M5 14.5l-1.6 2.1" />
      <path d="M2.8 18.8c2.2-1.4 4.3-1.4 6.5 0s4.3 1.4 6.5 0c1.6-1 3.2-1.2 5.4-.3" />
    </svg>
  );
}

/** Dual-crest pelagic swell wave. */
export function OceanWaveIcon({ size = 16, className }: MarineIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M2.5 9.5c2-1.8 4-1.8 6 0s4 1.8 6 0 4-1.8 7 0" />
      <path d="M2.5 15.2c2-1.8 4-1.8 6 0s4 1.8 6 0 4-1.8 7 0" />
    </svg>
  );
}

/** Minimalist gliding coastal seagulls over a quiet ocean horizon. */
export function SeagullIcon({ size = 16, className }: MarineIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 10.2c1.8-2.1 4.1-2.1 5.8 0 1.8-2.1 4.1-2.1 5.8 0" />
      <path d="M13 5.8c1.1-1.3 2.5-1.3 3.6 0 1.1-1.3 2.5-1.3 3.6 0" />
      <path d="M2.8 17.6c2.4-1.2 4.8-1.2 7.2 0s4.8 1.2 7.2 0c1.3-.6 2.6-.8 4-.4" />
    </svg>
  );
}

/** Clean pelagic fish silhouette with forked tail and gill line. */
export function FishIcon({ size = 16, className }: MarineIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M16.8 12c-2.8-3.7-6.5-5-9.8-4.1-2.4.7-3.9 2.4-4.5 4.1.6 1.7 2.1 3.4 4.5 4.1 3.3.9 7-.4 9.8-4.1z" />
      <path d="M16.8 12l4.2-3.2v6.4L16.8 12z" />
      <path d="M9.6 9.3c-.8 1.6-.8 3.8 0 5.4" />
      <circle cx="6.4" cy="11.6" r="0.65" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Coastal lighthouse beacon with subtle warning rays. */
export function LighthouseIcon({ size = 16, className }: MarineIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M7.5 21h9" />
      <path d="M9.2 21l1.2-11h3.2l1.2 11" />
      <path d="M9.6 10h4.8" />
      <path d="M10.4 10V7.2a1.6 1.6 0 0 1 3.2 0V10" />
      <path d="M6.2 8L4 7.3M17.8 8L20 7.3M12 3.8V2.5" />
    </svg>
  );
}

/** Moored / Argo oceanographic float bobbing on surface swells. */
export function BuoyIcon({ size = 16, className }: MarineIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 3v3" />
      <path d="M9.6 6h4.8l.9 8.2H8.7L9.6 6z" />
      <path d="M7.8 14.2h8.4" />
      <path d="M2.8 17.8c2-1.4 4-1.4 6 0s4 1.4 6 0 4-1.4 6.4 0" />
      <path d="M12 14.2v6.6" />
    </svg>
  );
}

/** Nautical chart compass rose for navigation and skill scoring. */
export function NauticalCompassIcon({ size = 16, className }: MarineIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.8" />
      <polygon points="15.8 8.2 13.6 13.6 8.2 15.8 10.4 10.4 15.8 8.2" />
      <path d="M12 3.2v1.6M12 19.2v1.6M3.2 12h1.6M19.2 12h1.6" />
    </svg>
  );
}

/** Nautical logbook with understated wave emblem. */
export function LogbookIcon({ size = 16, className }: MarineIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="3.5" width="16" height="17" rx="2.4" />
      <path d="M8.5 3.5v17" />
      <path d="M11.2 10.2c1-.9 2-.9 3 0s2 .9 3 0" />
      <path d="M11.4 14.5h5.6" />
    </svg>
  );
}

/** Subtle monochrome hairline motif reserved for empty states. */
export function OceanHorizonMotif() {
  return (
    <svg
      width={68}
      height={26}
      viewBox="0 0 68 26"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ color: 'var(--oc-ink-3)', opacity: 0.6, marginBottom: 4 }}
      aria-hidden="true"
    >
      <path d="M14 9c1.8-2 4-2 5.8 0 1.8-2 4-2 5.8 0" />
      <path d="M40 6c1.2-1.4 2.8-1.4 4 0 1.2-1.4 2.8-1.4 4 0" />
      <path d="M4 17.5c5.5-2.8 11-2.8 16.5 0s11 2.8 16.5 0 11-2.8 16.5 0c3.6 1.8 7 2 10.5.6" />
      <path d="M12 22c4.5-2 9-2 13.5 0s9 2 13.5 0 9-2 17 0" opacity={0.55} />
    </svg>
  );
}
