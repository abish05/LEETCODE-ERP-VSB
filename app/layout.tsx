import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "sonner";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from "@vercel/analytics/next";

import { ThemeInitializer } from "@/components/layout/theme-initializer";
import { APP_NAME, APP_TAGLINE, COLLEGE_NAME } from "@/lib/constants";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: `${APP_NAME} — ${APP_TAGLINE}`,
    template: `%s · ${APP_NAME}`,
  },
  description: `${APP_TAGLINE} for ${COLLEGE_NAME}. Unified academic administration, coding performance monitoring, and OD approval control.`,
  applicationName: APP_NAME,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0b1f3a" },
    { media: "(prefers-color-scheme: dark)", color: "#091322" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      {/*
        Browser extensions (Grammarly, LastPass, and friends) stamp attributes
        onto <body> before React hydrates, which React reports as a mismatch.
        Suppressing here covers only this element's own attributes — real
        mismatches inside the tree still surface normally.
      */}
      <body suppressHydrationWarning className={`${inter.variable} antialiased`}>
        <ThemeInitializer />
        {children}
        <Toaster
          position="top-right"
          richColors
          closeButton
          toastOptions={{ duration: 4000 }}
        />
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
