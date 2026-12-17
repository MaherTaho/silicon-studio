export function SiliconMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="#0C1016" stroke="#2A3542" />
      <g transform="translate(7 8)">
        <circle cx="6" cy="8" r="1.5" fill="#F6B85F" />
        <ellipse cx="6" cy="8" rx="6" ry="2.4" fill="none" stroke="#5EE7C2" strokeWidth="1.1" />
        <ellipse cx="6" cy="8" rx="6" ry="2.4" fill="none" stroke="#8EA3B8" strokeWidth="0.9" transform="rotate(60 6 8)" />
        <circle cx="11.2" cy="5.2" r="1" fill="#5EE7C2" />
      </g>
      <path d="M17 10h4M17 16h4M17 22h4" stroke="#5EE7C2" strokeWidth="1.1" strokeLinecap="round" />
      <rect x="20" y="8" width="6" height="16" rx="1.5" fill="#141B24" stroke="#F6B85F" strokeWidth="1.1" />
      <path d="M8.5 8h11.5" stroke="#2A3542" strokeWidth="0.8" />
    </svg>
  );
}
