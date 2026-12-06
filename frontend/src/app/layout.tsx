import type { Metadata } from "next";
import { Atkinson_Hyperlegible, Crimson_Pro, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/AuthContext";
import { MotionRoot } from "@/components/MotionRoot";
import { ToastProvider } from "@/components/ToastProvider";
import "./globals.css";

const crimson = Crimson_Pro({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-crimson",
});

const atkinson = Atkinson_Hyperlegible({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-atkinson",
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
      className={`${crimson.variable} ${atkinson.variable} ${jetbrains.variable}`}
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
