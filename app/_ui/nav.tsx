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
];

export function Nav() {
  const path = usePathname();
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
