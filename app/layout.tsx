import localFont from "next/font/local";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./appearance.css";
const geist = localFont({
  src: "./geist-latin.woff2",
  variable: "--geist",
  weight: "100 900",
  display: "swap",
});
export const metadata: Metadata = {
  title: "CafLife",
  description: "Track caffeine levels over time.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "CafLife", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f5f1eb",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={geist.variable}>
      <body>{children}</body>
    </html>
  );
}
