import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { KejaLanguageProvider, LanguageControl } from "@/lib/language";
import GoogleAnalyticsConsent from "@/lib/GoogleAnalyticsConsent";
import { LowDataModeProvider } from "@/lib/LowDataMode";
import OfflineSupport from "@/lib/OfflineSupport";
import { SITE_URL } from "@/lib/siteConfig";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "MTAA | Find Your Place. Find Your People.",
    template: "%s | MTAA",
  },
  description: "Discover and connect with properties, businesses, products and everyday services across Kenya.",
  applicationName: "MTAA",
  openGraph: {
    type: "website",
    siteName: "MTAA",
    title: "MTAA | Find Your Place. Find Your People.",
    description: "Discover homes, business spaces and trusted local services across Kenya.",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "MTAA marketplace" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "MTAA | Find Your Place. Find Your People.",
    description: "Discover homes, business spaces and trusted local services across Kenya.",
    images: ["/opengraph-image"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <a className="skip-link" href="#main-content">Skip to main content</a>
        <KejaLanguageProvider>
          <LowDataModeProvider>
            <OfflineSupport />
            {children}
            <LanguageControl />
            <Suspense fallback={null}>
              <GoogleAnalyticsConsent />
            </Suspense>
          </LowDataModeProvider>
        </KejaLanguageProvider>
      </body>
    </html>
  );
}
