const shapes = {
  search: <><circle cx="10.5" cy="10.5" r="5.5"/><path d="M14.5 14.5 20 20"/></>,
  brand: <><path d="M3 17c4-2 5-6 8-8l8-4M5 21c4-2 6-5 9-8l7-3M3 8l4 1m9 10 4 1"/><path d="m11 15 1.5-1.5m2.5-2.3 1.4-.7" strokeWidth="1.35"/></>,
  map: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/></>,
  chart: <><path d="M4 4v16h16M9 15v-3m5 3V8m5 7V5"/></>,
  stack: <><rect x="4" y="4" width="16" height="8" rx="1.5"/><path d="M4 15h16M4 19h16m-12-11h2"/></>,
  pin: <><path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/></>,
  calendar: <><rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 4v4m8-4v4M4 11h16"/></>,
  download: <><path d="M12 4v11m-4-4 4 4 4-4M5 16v4h14v-4"/></>,
  "chevron-down": <><path d="m6 9 6 6 6-6"/></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/></>,
  locate: <><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  minus: <><path d="M5 12h14"/></>,
  info: <><circle cx="12" cy="12" r="8"/><path d="M12 11v5m0-8h.01"/></>,
  activity: <><path d="M3 13h4l3-6 4 11 3-5h4"/></>,
  flag: <><path d="M5 21V4m0 1c5-4 8 3 14 0v10c-6 3-9-4-14 0"/></>,
  check: <><circle cx="12" cy="12" r="8"/><path d="m8.5 12 2.3 2.3 4.5-4.7"/></>,
  arrow: <><path d="M5 12h14m-5-5 5 5-5 5"/></>,
};

export type IconName = keyof typeof shapes;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <span className={className} data-icon={name} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        {shapes[name]}
      </svg>
    </span>
  );
}
