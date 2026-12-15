"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, LogoMark } from "./kit";

type IconName = Parameters<typeof Icon>[0]["name"];
const GROUPS: { label: string; links: { href: string; label: string; icon: IconName }[] }[] = [
  { label: "Monitor", links: [{ href: "/", label: "Today", icon: "sun" }, { href: "/dashboard", label: "Dashboard", icon: "gauge" }, { href: "/map", label: "Exposure map", icon: "map" }, { href: "/alerts", label: "Alerts", icon: "bell" }] },
  { label: "Act", links: [{ href: "/protocols", label: "Protocol leads", icon: "shield" }, { href: "/pipeline", label: "Pipeline", icon: "kanban" }] },
  { label: "Data", links: [{ href: "/watchlist", label: "Watchlist", icon: "list" }, { href: "/wallet", label: "Wallet lookup", icon: "wallet" }, { href: "/docs", label: "Docs", icon: "book" }] },
  { label: "Share", links: [{ href: "/report", label: "Report", icon: "file" }, { href: "/demo", label: "Demo script", icon: "play" }] },
];

const THEMES = ["system", "light", "dark"] as const;
type Theme = (typeof THEMES)[number];

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    // read the choice the head script applied before paint
    Promise.resolve().then(() => setTheme(t === "light" || t === "dark" ? t : "system"));
  }, []);
  function next() {
    const t = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    setTheme(t);
    try {
      if (t === "system") { delete document.documentElement.dataset.theme; localStorage.removeItem("fl-theme"); }
      else { document.documentElement.dataset.theme = t; localStorage.setItem("fl-theme", t); }
    } catch { /* storage blocked */ }
  }
  return <button type="button" className="theme" onClick={next} aria-label={`Theme: ${theme}. Change theme`}>{theme === "system" ? "Auto" : theme === "light" ? "Light" : "Dark"}</button>;
}

export function Nav() {
  const path = usePathname();
  // a published report is for outside readers: the name only, no way into the tool
  if (path.startsWith("/r/")) {
    return (
      <header className="pubbar">
        <span className="logo"><LogoMark /> <span>Fault <em>Lines</em></span></span>
        <span className="small muted">Built on the Zerion API</span>
      </header>
    );
  }
  return (
    <aside className="side">
      <Link href="/" className="logo"><LogoMark /><span>Fault <em>Lines</em><small>DeFi exposure radar</small></span></Link>
      <nav aria-label="Main" style={{ display: "contents" }}>
        {GROUPS.map((g) => (
          <div key={g.label} className="nav-group" role="group" aria-label={g.label}>
            <div className="nav-label" aria-hidden>{g.label}</div>
            {g.links.map((l) => {
              const on = l.href === "/" ? path === "/" : l.href === "/map" ? path.startsWith("/map") || path.startsWith("/drill") : path.startsWith(l.href);
              return (
                <Link key={l.href} href={l.href} className="nav-link" aria-current={on ? "page" : undefined}>
                  <Icon name={l.icon} /> {l.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="side-foot"><span>Data: Zerion API</span><ThemeToggle /></div>
    </aside>
  );
}
