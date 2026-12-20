import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { InlineScript } from "@/components/ui/InlineScript";
import { THEME_SCRIPT } from "@/components/ui/theme-script";
import { ThemeProvider } from "@/components/ui/ThemeProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DataForge AI - Web Data Collection & Dataset Generation",
  description: "Enterprise Web Scraping, Deep Crawler, and AI Dataset Generation Platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <InlineScript html={THEME_SCRIPT} />
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
