import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Nav } from "./_ui/nav";
import "./globals.css";

const sans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Fault Lines",
  description: "Who on your watchlist is inside a DeFi protocol, how badly, and who can still be drained. Built on the Zerion API.",
};

// apply a saved light/dark choice before first paint, so there is no flash
const THEME = `try{var t=localStorage.getItem("fl-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body>
        <div className="aurora" aria-hidden><i /><i /><i /></div>
        <div className="shell">
          <Nav />
          <div>{children}</div>
        </div>
      </body>
    </html>
  );
}
