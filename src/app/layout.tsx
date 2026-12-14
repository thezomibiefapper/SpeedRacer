import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./globals.css";

const display = localFont({
  src: [
    { path: "../fonts/barlow-condensed-600.woff2", weight: "600", style: "normal" },
    { path: "../fonts/barlow-condensed-700.woff2", weight: "700", style: "normal" },
    { path: "../fonts/barlow-condensed-800.woff2", weight: "800", style: "normal" },
    { path: "../fonts/barlow-condensed-800-italic.woff2", weight: "800", style: "italic" },
  ],
  variable: "--font-barlow",
  display: "swap",
  fallback: ["Arial Narrow", "Arial", "sans-serif"],
  preload: true,
});

const sans = localFont({
  src: [{ path: "../fonts/inter-variable.woff2", weight: "400 700", style: "normal" }],
  variable: "--font-inter",
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "sans-serif"],
  preload: true,
});

// HUD numerals, the wordmark and the speedometer read far better in a squarish
// technical face than in a humanist sans.
const brand = localFont({
  src: [
    { path: "../fonts/chakra-600.woff2", weight: "600", style: "normal" },
    { path: "../fonts/chakra-700.woff2", weight: "700", style: "normal" },
    { path: "../fonts/chakra-700-italic.woff2", weight: "700", style: "italic" },
  ],
  variable: "--font-chakra",
  display: "swap",
  fallback: ["Barlow Condensed", "Arial Narrow", "sans-serif"],
  preload: true,
});

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "SPEEDRACER: Type Fast. Drive Faster.",
    template: "%s · SPEEDRACER",
  },
  description:
    "SPEEDRACER is a 3D night circuit typing race. Every clean letter moves your car, every wrong key stops it dead. Race the computer or send an invite link and run your friends live.",
  applicationName: "SPEEDRACER",
  keywords: ["typing race", "multiplayer typing game", "3D racing game", "browser game", "wpm test", "need for speed typing"],
  openGraph: {
    title: "SPEEDRACER: Type Fast. Drive Faster.",
    description:
      "A neon soaked 3D typing race with real corners. Pick a car, type flat out, and beat the pack. Race AI rivals or send a private link to a friend.",
    type: "website",
    siteName: "SPEEDRACER",
    images: [{ url: "/images/og.webp", width: 1200, height: 630, alt: "Night city street racing with neon lights" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "SPEEDRACER: Type Fast. Drive Faster.",
    description: "3D neon typing races against the computer or your friends, live from an invite link.",
    images: ["/images/og.webp"],
  },
  icons: { icon: "/icon.svg" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#05060b",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${brand.variable}`}>
      <body className="min-h-dvh bg-[#05060b] text-slate-100 antialiased">{children}</body>
    </html>
  );
}
