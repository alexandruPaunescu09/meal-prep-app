import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { UiProviders } from "@/components/ui/providers";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Meal Prep",
  description: "Meal prep business management app",
  appleWebApp: {
    capable: true,
    title: "Meal Prep",
    statusBarStyle: "default",
  },
  icons: {
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  // Keep in sync with theme_color in app/manifest.ts.
  themeColor: "#047857",
  width: "device-width",
  initialScale: 1,
  // Required for env(safe-area-inset-*) to be non-zero in the installed app.
  viewportFit: "cover",
  // The app is light-only: opts out of Android/Samsung forced dark.
  colorScheme: "only light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full`}>
      <body className="h-full font-sans antialiased">
        <UiProviders>{children}</UiProviders>
      </body>
    </html>
  );
}
