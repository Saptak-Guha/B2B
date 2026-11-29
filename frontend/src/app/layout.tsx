import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: { default: "AdmitFlow AI — Never Miss a Potential Admission Again", template: "%s · AdmitFlow AI" },
  description:
    "AI admission assistant for Indian training institutes: 24/7 enquiry replies on WhatsApp and your website, lead CRM, demo bookings and consent-based follow-ups.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={inter.variable}>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
