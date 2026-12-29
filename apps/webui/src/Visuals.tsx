// Small, locally drawn UI glyphs. No icon font or network requests.
const paths = {
  orbit: 'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18 M12 10a2 2 0 1 1 0 4 2 2 0 1 1 0-4 M12 3v3m9 6h-3M3 12h3m6 9v-3',
  chord: 'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18 M3 12q9 0 9 9m-9-9q11 2 16-5M12 3q0 11 8 12',
  search: 'M10 3a7 7 0 1 1 0 14 7 7 0 1 1 0-14 M16 16l5 5',
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  fit: 'M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5',
  sidebar: 'M3 4h18v16H3z M15 4v16',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  previous: 'M6 5v14 M18 5 8 12l10 7z',
  next: 'M18 5v14 M6 5l10 7-10 7z',
  play: 'M6 4l13 8-13 8z',
  pause: 'M8 4v16m8-16v16',
  download: 'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',
  back: 'M19 12H5m6-6-6 6 6 6',
  context: 'M3 4h7v7H3z M14 4h7v4h-7z M3 15h7v5H3z M14 12h7v8h-7z',
  evolution: 'M6 3v12 M6 15a3 3 0 1 0 0 6 3 3 0 1 0 0-6 M18 3a3 3 0 1 0 0 6 3 3 0 1 0 0-6 M18 9c0 7-8 3-10 7',
  memory: 'M4 6c0-4 16-4 16 0S4 10 4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
  sna: 'M12 2a3 3 0 1 0 0 6 3 3 0 1 0 0-6 M5 15a3 3 0 1 0 0 6 3 3 0 1 0 0-6 M19 15a3 3 0 1 0 0 6 3 3 0 1 0 0-6 M10.5 8 6.5 15M13.5 8l4 7M8 18h8',
  tickets: 'M8 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3 M8 3h8v4H8z M8 14l3 3 5-6',
  layers: 'm2 7 10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  shield: 'm12 2 8 3v6q0 7-8 11-8-4-8-11V5z M8.5 12l2 2 5-5',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  ring: 'M10 3a9 9 0 1 0 11 11H10z M14 3a8 8 0 0 1 7 7h-7z',
  config: 'M4 6h4m4 0h8 M4 12h9m4 0h3 M4 18h2m4 0h10 M8 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M13 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M6 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  upload: 'M12 15V3m-5 5 5-5 5 5 M4 14v4q0 2 2 2h12q2 0 2-2v-4',
  refresh: 'M20 5v5h-5 M4 19v-5h5 M4.5 9A8 8 0 0 1 20 10 M19.5 15A8 8 0 0 1 4 14',
  close: 'M6 6l12 12M18 6 6 18',
  down: 'm6 9 6 6 6-6',
  moon: 'M20.5 14a9 9 0 1 1-10.6-10.6A8 8 0 0 0 20.5 14Z',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18 M12 16v-5m0-3v.1',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  time: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18 M12 7v5l3 2',
  arrow: 'M6 18 18 6M7 6h11v11',
  check: 'M4 12l5 5L20 6',
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg className="glyph" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

/** Keep wide ledgers scrollable without moving the rest of the page. */
export function DataTable({ children, ...props }: React.ComponentProps<'table'>) {
  return (
    <div className="table-scroll">
      <table className="swiss-table" {...props}>{children}</table>
    </div>
  );
}

export function Metric({ icon, label, value, hint, detail, tone = 'indigo' }: {
  icon: keyof typeof paths;
  label: string;
  value: React.ReactNode;
  hint: string;
  detail: string;
  tone?: 'indigo' | 'teal' | 'amber' | 'blue' | 'red';
}) {
  return (
    <div className={`metric ${tone}`}>
      <div className="metric-head">
        <span className="metric-icon"><Icon name={icon} /></span>{label}
        <span className="metric-info" tabIndex={0} aria-label={detail} role="note">
          <Icon name="info" size={15} />
          <span className="tip" aria-hidden="true">{detail}</span>
        </span>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-hint">{hint}</div>
    </div>
  );
}

export function Crystal() {
  return (
    <svg className="crystal" width="38" height="44" viewBox="0 0 36 44" aria-hidden="true">
      <defs>
        <linearGradient id="prism" x2=".38" y2="1">
          <stop stopColor="#b4f9fc"/><stop offset=".32" stopColor="#60d5ff"/>
          <stop offset=".7" stopColor="#916eff"/><stop offset="1" stopColor="#ffa1c8"/>
        </linearGradient>
      </defs>
      <path d="M18 1 33 14 30 31 18 43 6 31 3 14Z" fill="url(#prism)"/>
      <path d="M18 1 12 19 3 14ZM12 19 6 31 18 43ZM12 19 30 31 33 14Z" fill="white" opacity=".42"/>
      <path d="m18 1 5 16 10-3ZM3 14 6 31 12 19ZM12 19 18 43 23 17Z" fill="#492eef" opacity=".42"/>
      <path d="M18 1 12 19 18 43 30 31 12 19 3 14 18 1 33 14 12 19 6 31 18 43 23 17 18 1" fill="none" stroke="#edfcff" opacity=".64" strokeWidth=".75"/>
    </svg>
  );
}

export function Wave() {
  return (
    <svg className="wave" aria-hidden="true" viewBox="0 0 220 178" fill="none" preserveAspectRatio="none">
      <defs>
        <linearGradient id="ribbon">
          <stop stopColor="#8269ff"/><stop offset=".6" stopColor="#9d8dff"/><stop offset="1" stopColor="#61dafe"/>
        </linearGradient>
      </defs>
      {Array.from({ length: 32 }, (_, i) =>
        <path key={i} d={`M-10 ${120 - i * 2.7} C60 ${20 + i * 3.1}, 124 ${224 - i * 3.2}, 233 ${18 + i * 3}`}
          stroke="url(#ribbon)" strokeOpacity={0.18 + Math.abs(i - 16) / 70} strokeWidth=".75" />
      )}
    </svg>
  );
}
