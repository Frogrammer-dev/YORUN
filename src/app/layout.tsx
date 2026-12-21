import type { Metadata, Viewport } from "next";
import { Barlow_Condensed } from "next/font/google";
import { ConsentGate } from "@/components/ConsentGate";
import { GuestExpiry } from "@/components/GuestExpiry";
import "./globals.css";

const numFont = Barlow_Condensed({ weight: ["600", "700"], subsets: ["latin"], variable: "--font-num-loaded", display: "swap" });

export const metadata: Metadata = {
  title: "요런 — 그림 코스를 달리고 기록을 나누는 러닝 커뮤니티",
  description: "그림 코스를 찾고, 달린 선을 작품으로 만들고, 러너들과 기록을 나눠요.",
  applicationName: "요런",
  appleWebApp: { capable: true, title: "요런", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F6F8" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0C0F" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={numFont.variable}>
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
      </head>
      <body>
        <ConsentGate />
        <GuestExpiry />
        {children}
      </body>
    </html>
  );
}
