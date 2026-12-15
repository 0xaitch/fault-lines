"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Exposure map" },
  { href: "/alerts", label: "Alerts" },
  { href: "/protocols", label: "Protocol leads" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/wallet", label: "Wallet view" },
  { href: "/watchlist", label: "Watchlist" },
  { href: "/report", label: "Report" },
  { href: "/demo", label: "Demo" },
];

export function Nav() {
  const path = usePathname();
  // a published report is for outside readers: just the name, no way into the tool
  if (path.startsWith("/r/")) return <nav className="top" aria-label="Main"><span className="brand">Fault Lines</span></nav>;
  return (
    <nav className="top" aria-label="Main">
      <Link href="/" className="brand">Fault Lines</Link>
      {LINKS.map((l) => {
        const on = l.href === "/" ? path === "/" || path.startsWith("/drill") : path.startsWith(l.href);
        return <Link key={l.href} href={l.href} aria-current={on ? "page" : undefined}>{l.label}</Link>;
      })}
    </nav>
  );
}
