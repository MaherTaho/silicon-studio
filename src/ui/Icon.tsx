import type { ReactNode } from 'react';

export type IconName =
  | 'atom'
  | 'crystal'
  | 'transistor'
  | 'gate'
  | 'chip'
  | 'cpu'
  | 'code'
  | 'save'
  | 'library'
  | 'check'
  | 'play'
  | 'pause'
  | 'step'
  | 'reset'
  | 'plus'
  | 'minus'
  | 'trash'
  | 'copy'
  | 'undo'
  | 'redo'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit'
  | 'hand'
  | 'pointer'
  | 'wire'
  | 'chevron-right'
  | 'chevron-down'
  | 'close'
  | 'download'
  | 'upload'
  | 'search'
  | 'bolt'
  | 'warning'
  | 'info'
  | 'layers'
  | 'inspect'
  | 'lock'
  | 'clock'
  | 'book'
  | 'spark'
  | 'refresh'
  | 'arrow-right'
  | 'edit'
  | 'eye'
  | 'panels'
  | 'minus-box'
  | 'grid'
  | 'activity';

const paths: Record<IconName, ReactNode> = {
  atom: (
    <>
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)" />
    </>
  ),
  crystal: (
    <>
      <path d="M12 3 21 8v8l-9 5-9-5V8z" />
      <path d="M3 8l9 5 9-5M12 13v8M7.5 5.5 16.5 10.5M16.5 13.5 7.5 18.5" />
    </>
  ),
  transistor: (
    <>
      <path d="M5 5v14M5 12h5M10 6v12M10 8l5-3M10 16l5 3M15 5h5M15 19h5" />
      <path d="M3 3h4M3 21h4" />
    </>
  ),
  gate: (
    <>
      <path d="M3 6h4a8 8 0 0 1 8 6 8 8 0 0 1-8 6H3z" />
      <path d="M2 4v4M2 16v4M15 12h6" />
    </>
  ),
  chip: (
    <>
      <rect x="7" y="7" width="10" height="10" rx="1.5" />
      <path d="M10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3" />
    </>
  ),
  cpu: (
    <>
      <rect x="5" y="5" width="14" height="14" rx="2" />
      <rect x="9" y="9" width="6" height="6" rx="0.5" />
      <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
    </>
  ),
  code: (
    <>
      <path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" />
    </>
  ),
  save: (
    <>
      <path d="M5 3h11l3 3v15H5z" />
      <path d="M8 3v6h8V3M8 21v-7h8v7" />
    </>
  ),
  library: (
    <>
      <path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5l3-1 4 15-3 1z" />
    </>
  ),
  check: <path d="m4 12 5 5L20 6" />,
  play: <path d="M7 4v16l13-8z" />,
  pause: (
    <>
      <path d="M7 5v14M17 5v14" strokeWidth="3" />
    </>
  ),
  step: (
    <>
      <path d="M5 5v14l9-7zM18 5v14" />
    </>
  ),
  reset: (
    <>
      <path d="M4 4v6h6" />
      <path d="M5.5 15a8 8 0 1 0 1.2-9.8L4 10" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  trash: (
    <>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="13" rx="1.5" />
      <path d="M16 8V4H4v12h4" />
    </>
  ),
  undo: <path d="M9 5 4 10l5 5M4 10h9a7 7 0 0 1 7 7" />,
  redo: <path d="m15 5 5 5-5 5M20 10h-9a7 7 0 0 0-7 7" />,
  'zoom-in': (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5M10.5 8v5M8 10.5h5" />
    </>
  ),
  'zoom-out': (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5M8 10.5h5" />
    </>
  ),
  fit: (
    <>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </>
  ),
  hand: (
    <>
      <path d="M8 12V6a2 2 0 0 1 4 0v5-2a2 2 0 0 1 4 0v2-1a2 2 0 0 1 4 0v6c0 3.5-2.5 6-6 6h-2c-2.5 0-4.5-1.5-5.5-4L5 14a2 2 0 0 1 3-2z" />
    </>
  ),
  pointer: <path d="m5 3 14 9-6 1.5L11 20z" />,
  wire: (
    <>
      <circle cx="5" cy="6" r="2" />
      <circle cx="19" cy="18" r="2" />
      <path d="M7 6h4v12h6" />
    </>
  ),
  'chevron-right': <path d="m9 5 7 7-7 7" />,
  'chevron-down': <path d="m5 9 7 7 7-7" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  download: (
    <>
      <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  bolt: <path d="M13 2 4 14h7l-1 8 10-13h-7z" />,
  warning: (
    <>
      <path d="M12 3 2.5 20h19z" />
      <path d="M12 9v5M12 17.2v.2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.2v.2" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5" />
    </>
  ),
  inspect: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M8 10h2M14 10h2M8 14h8" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  book: (
    <>
      <path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v14c-3-1-5-1-8 1-3-2-5-2-8-1z" />
      <path d="M12 6v14" />
    </>
  ),
  spark: (
    <>
      <path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5 19 19M19 5l-3.5 3.5M8.5 15.5 5 19" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 7v5h-5M4 17v-5h5" />
      <path d="M6.2 8A7 7 0 0 1 18 7M17.8 16A7 7 0 0 1 6 17" />
    </>
  ),
  'arrow-right': <path d="M4 12h16M14 6l6 6-6 6" />,
  edit: (
    <>
      <path d="M4 20h4l11-11-4-4L4 16zM13 7l4 4" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  panels: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M14 4v16" />
    </>
  ),
  'minus-box': (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8 12h8" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <rect x="14" y="14" width="6" height="6" rx="1" />
    </>
  ),
  activity: <path d="M2 12h4l3-8 5 16 3-8h5" />
};

export function Icon({
  name,
  size = 16,
  className,
  strokeWidth = 1.6
}: {
  name: IconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
