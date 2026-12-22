import type { Metadata, Viewport } from "next";
import { Barlow_Condensed } from "next/font/google";
import { ConsentGate } from "@/components/ConsentGate";
import { GuestExpiry } from "@/components/GuestExpiry";
import { I18nProvider } from "@/lib/i18n/I18n";
import { getI18n, getT } from "@/lib/i18n/server";
import "./globals.css";

const numFont = Barlow_Condensed({ weight: ["600", "700"], subsets: ["latin"], variable: "--font-num-loaded", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("요런 — 그림 코스를 달리고 기록을 나누는 러닝 커뮤니티"),
    description: t("그림 코스를 찾고, 달린 선을 작품으로 만들고, 러너들과 기록을 나눠요."),
    applicationName: t("요런"),
    appleWebApp: { capable: true, title: t("요런"), statusBarStyle: "default" },
    icons: {
      icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F6F8" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0C0F" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { locale, messages } = await getI18n();
  return (
    <html lang={locale} className={numFont.variable}>
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
        {locale === "ja" && <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-jp-dynamic-subset.min.css" />}
      </head>
      <body>
        <I18nProvider locale={locale} messages={messages}>
          <ConsentGate />
          <GuestExpiry />
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
