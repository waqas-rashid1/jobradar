import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GlobalPulse Scout — Real-Time Job & B2B Annotation Intelligence",
  description:
    "Multifunctional real-time job scraper with Pakistan/Worldwide geo-eligibility filtering, <1s live streaming, 20+ platforms, Multi-LLM switcher, and B2B data annotation lead finder.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#070a11] text-slate-100 antialiased selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
