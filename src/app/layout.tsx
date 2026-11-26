import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "JobsRadar",
  title: "JobsRadar — Real-Time Job & B2B Annotation Intelligence",
  description:
    "JobsRadar scans 20+ job boards in real time, filters for Pakistan and worldwide eligibility, and finds companies that need data annotation.",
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
