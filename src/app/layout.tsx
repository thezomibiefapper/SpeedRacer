import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { DM_Sans, EB_Garamond, JetBrains_Mono, Outfit } from "next/font/google";
import { getSiteUrl } from "@/lib/site-url";
import "./globals.css";

const display = Outfit({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-outfit",
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "sans-serif"],
  preload: true,
});

const sans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-dm-sans",
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "sans-serif"],
  preload: true,
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-jetbrains",
  display: "swap",
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
  preload: true,
});

const garamond = EB_Garamond({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-garamond",
  display: "swap",
  fallback: ["Georgia", "Cambria", "Times New Roman", "serif"],
  preload: true,
});

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "SPEEDRACER · Browser Typing Racing",
    template: "%s · SPEEDRACER",
  },
  description:
    "Free 3D browser typing racing game. Race adaptive opponents solo or invite friends to a private lobby.",
  applicationName: "SPEEDRACER",
  keywords: ["typing race", "multiplayer typing game", "3D racing game", "browser game", "wpm test"],
  openGraph: {
    title: "SPEEDRACER · Type Fast. Drive Faster.",
    description:
      "Free 3D browser typing racing game. Pick a car, race adaptive opponents, or share a private link with friends.",
    type: "website",
    siteName: "SPEEDRACER",
    images: [{ url: "/images/og.webp", width: 1200, height: 630, alt: "SPEEDRACER 3D typing race" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "SPEEDRACER · Type Fast. Drive Faster.",
    description: "Free 3D browser typing races against the computer or friends.",
    images: ["/images/og.webp"],
  },
  icons: { icon: "/icon.svg" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#06070c",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable} ${garamond.variable}`}>
      <body className="min-h-dvh bg-[#06070c] text-slate-100 antialiased">{children}</body>
    </html>
  );
}
