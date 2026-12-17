/**
 * Shared building blocks for every screen: page header, status badges, explanations, empty states.
 * No hooks, so server and client pages can both use them.
 */
import type { ReactNode } from "react";

export function PageHead({ eyebrow, title, sub, children }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}

/** Method notes and caveats: available, never in the way. */
export function Explain({ summary = "How this works", children }: { summary?: string; children: ReactNode }) {
  return (
    <details className="explain">
      <summary>{summary}</summary>
      <div>{children}</div>
    </details>
  );
}

/**
 * A small info button that opens a note on hover, keyboard focus or tap. CSS only, so no hooks.
 * Write the note as <b>short heading</b> then <span>plain sentence</span> pairs. Use align="end"
 * near the right edge of the page so the note opens leftwards.
 */
export function InfoTip({ label, align, children }: { label: string; align?: "end"; children: ReactNode }) {
  return (
    <span className={`infotip${align === "end" ? " end" : ""}`}>
      <button type="button" className="infotip-btn" aria-label={label}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><circle cx="12" cy="7.8" r=".6" fill="currentColor" />
        </svg>
      </button>
      <span className="infotip-pop" role="tooltip">{children}</span>
    </span>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="panel empty">
      {icon && <div className="empty-icon" aria-hidden>{icon}</div>}
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

const RISK_TONE: Record<string, string> = { high: "bad", medium: "mid", low: "ok" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Protocol risk. Low risk is a quiet dot; medium and high are badges. An estimate from track record
 * alone (no contracts read) is outlined rather than filled.
 */
export function RiskBadge({ label, risk, partial }: { label: string; risk: number | null; partial?: boolean }) {
  if (label === "unknown" || risk === null) return <span className="dotlabel">Unknown</span>;
  const est = partial ? " (estimate: track record only, contracts not read)" : "";
  if (label === "low") return <span className="dotlabel ok" title={`Low risk, ${risk}/100${est}`}>Low · {risk}</span>;
  return (
    <span className={`tag ${RISK_TONE[label] ?? ""}${partial ? " est" : ""}`} title={`${cap(label)} risk, ${risk}/100${est}`}>
      {cap(label)} · {risk}
    </span>
  );
}

const HEALTH: Record<string, { label: string; cls: string }> = {
  ok: { label: "Steady", cls: "dotlabel ok" }, watch: { label: "Watch", cls: "tag mid" },
  suspected: { label: "Suspected exploit", cls: "tag bad" }, confirmed: { label: "Hacked", cls: "tag bad" },
  unconfirmed: { label: "Not confirmed", cls: "tag" }, dismissed: { label: "Dismissed", cls: "tag" },
};
export function HealthBadge({ level, title }: { level: string; title?: string }) {
  const h = HEALTH[level] ?? { label: cap(level), cls: "tag" };
  return <span className={h.cls} title={title}>{h.label}</span>;
}

/** Small line icons, 16px, stroke follows text color. */
export function Icon({ name, size = 16 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {PATHS[name]}
    </svg>
  );
}
const PATHS = {
  gauge: <><path d="M4 17a8 8 0 1 1 16 0" /><path d="m12 17 4-5" /><circle cx="12" cy="17" r="1.2" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  book: <><path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2V5Z" /><path d="M4 20a2 2 0 0 0 2 2h13v-4" /><path d="M9 7h6" /></>,
  map: <><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" /><path d="M9 4v14M15 6v14" /></>,
  bell: <><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></>,
  shield: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></>,
  kanban: <><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="10" rx="1.5" /><rect x="17" y="4" width="4" height="13" rx="1.5" /></>,
  wallet: <><path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1V7Z" /><path d="M4 7V6a2 2 0 0 1 2-2h10v3" /><circle cx="16" cy="13.5" r="1.2" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></>,
  file: <><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>,
  play: <><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5v-7Z" /></>,
  check: <path d="m5 12 4.5 4.5L19 7" />,
  inbox: <><path d="M3 13h5l1.5 3h5L16 13h5" /><path d="M5 5h14l2 8v6H3v-6l2-8Z" /></>,
  scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><path d="M4 12h16" /></>,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  external: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
};

/**
 * Zerion's simplified square icon (their recommended form at small sizes): the official symbol,
 * unaltered, in white on Zerion Digital blue. Path from design.zerion.io/logo.
 */
export function ZerionIcon() {
  return (
    <span className="zerion-icon" aria-hidden>
      <svg width="11" height="11" viewBox="80 80 240 240">
        <path fill="#fff" d="M142.394 207.452C148.888 198.497 162.104 196.491 171.583 201.55C209.501 221.762 262.64 252.502 300.398 275.744C312.087 282.945 307.416 300.217 293.79 300.217C249.424 300.217 149.89 300.239 106.436 300.239C95.5442 300.239 89.9617 288.937 94.5874 281.053C110.219 254.415 127.788 227.527 142.394 207.452ZM291.214 99.7607C301.126 99.761 307.757 110.812 302.79 119.175C290.849 139.797 273.418 165.979 258.857 186.738C251.041 197.881 238.303 199.795 228.778 194.668C189.562 173.476 141.846 145.995 105.934 123.596C95.3385 115.962 100.716 99.761 113.522 99.7607H291.214Z" />
      </svg>
    </span>
  );
}

/** "Powered by [Zerion] Zerion API" */
export function PoweredBy() {
  return <span className="powered">Powered by <ZerionIcon /><b>Zerion API</b></span>;
}

/** The mark: a fault line breaking a flat surface. */
export function LogoMark() {
  return (
    <span className="logo-mark" aria-hidden>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 13h4l3-6 4 11 3-7 2 2h4" />
      </svg>
    </span>
  );
}

/** Ignore row clicks that land on a control inside the row. */
export function fromControl(e: { target: EventTarget }): boolean {
  return !!(e.target as HTMLElement).closest("a, button, input, select, textarea, label, summary");
}

/** A 0–100 score on a ring. The arc carries the tone; the number and caption stay in text colours. */
export function Ring({ value, caption, tone = "var(--accent)", size = 112 }: { value: number | null; caption: string; tone?: string; size?: number }) {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const v = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={`${caption}: ${value ?? "unknown"} out of 100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="4" />
        {value !== null && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} />}
      </svg>
      <div className="ring-val" aria-hidden><b>{value ?? "–"}</b><small>{caption}</small></div>
    </div>
  );
}

/** One row of segments, one per category, with a legend that names each and its value. */
export function Distribution({ label, total, parts }: { label: string; total: string; parts: { key: string; label: string; value: number; shown: string; color: string }[] }) {
  const sum = parts.reduce((n, p) => n + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div className="dist">
      <div className="dist-head"><span>{label}</span><span>{total}</span></div>
      <div className="dist-bar" aria-hidden>
        {shown.map((p) => <i key={p.key} style={{ flexGrow: p.value / (sum || 1), background: p.color }} title={`${p.label}: ${p.shown}`} />)}
      </div>
      <div className="dist-legend">
        {shown.map((p) => <span key={p.key} style={{ "--c": p.color } as React.CSSProperties}>{p.label} <em>{p.shown}</em></span>)}
      </div>
    </div>
  );
}
