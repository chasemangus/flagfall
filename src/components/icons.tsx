// Ability / action icons (inline SVG so they stay crisp at any size and load instantly).

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const ICONS: Record<string, React.ReactNode> = {
  tag: (
    <>
      <path {...P} d="M7 13l4-9 2 6h4l-6 10-1-5H6z" fill="currentColor" stroke="none" />
    </>
  ),
  blaster: (
    <>
      <path {...P} d="M3 9h12l2-2h3v6h-3l-1 1H11l-1 5H6l1-5H4a1 1 0 01-1-1z" />
      <path {...P} d="M20 10h2" />
    </>
  ),
  pulse: (
    <>
      <circle {...P} cx="12" cy="12" r="2.5" />
      <path {...P} d="M7.5 7.5a6.4 6.4 0 000 9M16.5 7.5a6.4 6.4 0 010 9M4.6 4.6a10.5 10.5 0 000 14.8M19.4 4.6a10.5 10.5 0 010 14.8" />
    </>
  ),
  burst: (
    <>
      <path {...P} d="M4 8h7M2 12h9M4 16h7" />
      <path {...P} d="M13 5l7 7-7 7" />
    </>
  ),
  barrier: (
    <>
      <rect {...P} x="3" y="6" width="18" height="12" rx="1.5" />
      <path {...P} d="M3 12h18M9 6v6M15 12v6" />
    </>
  ),
  trap: (
    <>
      <path {...P} d="M12 3l2.6 5.4L20 9l-4 4 1 6-5-2.8L7 19l1-6-4-4 5.4-.6z" />
    </>
  ),
  aegis: (
    <>
      <path {...P} d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
      <path {...P} d="M9 12l2 2 4-4" />
    </>
  ),
  field: (
    <>
      <path {...P} d="M12 2l8.7 5v10L12 22l-8.7-5V7z" />
      <path {...P} d="M12 7l4.3 2.5v5L12 17l-4.3-2.5v-5z" />
    </>
  ),
  cloak: (
    <>
      <path {...P} d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" />
      <path {...P} d="M4 20L20 4" />
    </>
  ),
  phantom: (
    <>
      <circle {...P} cx="7" cy="12" r="3" strokeDasharray="2 2" />
      <circle {...P} cx="17" cy="12" r="3" />
      <path {...P} d="M10 12h4" />
    </>
  ),
  slam: (
    <>
      <path {...P} d="M9 3h6v6l2 2v4H7v-4l2-2z" />
      <path {...P} d="M2 20c3-2 6.5-3 10-3s7 1 10 3" />
    </>
  ),
  leap: (
    <>
      <path {...P} d="M3 20C6 10 12 5 20 5" strokeDasharray="2.5 2" />
      <path {...P} d="M16 2l4 3-3 4" />
    </>
  ),
  use: (
    <>
      <rect {...P} x="5" y="11" width="14" height="6" rx="2" />
      <path {...P} d="M12 11V6h6M9 17v3M15 17v3" />
    </>
  ),
  fire: (
    <>
      <circle {...P} cx="12" cy="12" r="7" />
      <path {...P} d="M12 2v5M12 17v5M2 12h5M17 12h5" />
    </>
  ),
  exit: (
    <>
      <path {...P} d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" />
    </>
  ),
  flag: (
    <>
      <path {...P} d="M6 21V3" />
      <path {...P} d="M6 4c3-1.6 5 1.6 8 0s4-1 5-.5v8c-1-.5-2-1.1-5 .5s-5-1.6-8 0z" fill="currentColor" stroke="none" />
    </>
  ),
};

export default function Icon({ name, size = 24 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICONS[name] ?? ICONS.tag}
    </svg>
  );
}
