import type { Metadata } from "next";
import { Libre_Franklin } from "next/font/google";
import { Nav } from "./_ui/nav";
import "./globals.css";

const franklin = Libre_Franklin({ variable: "--font-franklin", subsets: ["latin"], weight: ["400", "600", "800"] });

export const metadata: Metadata = {
  title: "Exposure radar",
  description: "Who on your watchlist is inside a DeFi protocol, how badly, and who can still be drained. Built on the Zerion API.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={franklin.variable}>
      <body>
        <Nav />
        {children}
      </body>
    </html>
  );
}
