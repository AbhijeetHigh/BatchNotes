import type { Metadata } from "next";
import { Figtree, JetBrains_Mono, Rethink_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/AuthContext";
import { MotionRoot } from "@/components/MotionRoot";
import { ToastProvider } from "@/components/ToastProvider";
import "./globals.css";

const rethinkSans = Rethink_Sans({
  subsets: ["latin"],
  variable: "--font-rethink",
});

const figtree = Figtree({
  subsets: ["latin"],
  variable: "--font-figtree",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains",
});

export const metadata: Metadata = {
  title: "BatchNotes — CSE 1–5 Academic Hub",
  description: "Collaborative study notes across CSE sections 1–5, structured and verified by AI.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${rethinkSans.variable} ${figtree.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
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
