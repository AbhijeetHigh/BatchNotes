import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/AuthContext";
import { MotionRoot } from "@/components/MotionRoot";
import { ToastProvider } from "@/components/ToastProvider";
import "./globals.css";

// Fonts are self-hosted (latin subset, variable weights) so the build never
// depends on reaching the Google Fonts API.
const rethinkSans = localFont({
  src: "./fonts/RethinkSans-Variable.woff2",
  weight: "400 800",
  display: "swap",
  variable: "--font-rethink",
});

const figtree = localFont({
  src: "./fonts/Figtree-Variable.woff2",
  weight: "300 900",
  display: "swap",
  variable: "--font-figtree",
});

const jetbrains = localFont({
  src: "./fonts/JetBrainsMono-Variable.woff2",
  weight: "100 800",
  display: "swap",
  variable: "--font-jetbrains",
});

export const metadata: Metadata = {
  title: "BatchNotes — CSE 1–5 Academic Hub",
  description: "Collaborative study notes across CSE sections 1–5, structured and verified by AI.",
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    shortcut: "/favicon.svg",
  },
};

const API_ORIGIN = (() => {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL || "https://batchnotes-1.onrender.com/api/v1";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
})();

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${rethinkSans.variable} ${figtree.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <head>
        {API_ORIGIN && <link rel="preconnect" href={API_ORIGIN} crossOrigin="anonymous" />}
      </head>
      <body className="min-h-screen bg-bg text-fg font-sans antialiased">
        <MotionRoot>
          <AuthProvider>
            <ToastProvider>{children}</ToastProvider>
          </AuthProvider>
        </MotionRoot>
      </body>
    </html>
  );
}
