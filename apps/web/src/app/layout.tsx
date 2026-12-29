import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/800.css";
import "@fontsource/jetbrains-mono/600.css";
import { PreferencesProvider } from "@/features/preferences/preferences-provider";
import { readPreferences } from "@/features/preferences/request-preferences";
import "./globals.css";

/** Ảnh xem trước khi chia sẻ link cần địa chỉ đầy đủ, mà địa chỉ web chỉ biết lúc chạy. */
export function generateMetadata(): Metadata {
  return {
    applicationName: "LearnOps",
    metadataBase: process.env.APP_BASE_URL ? new URL(process.env.APP_BASE_URL) : null,
    openGraph: { siteName: "LearnOps", type: "website" },
    twitter: { card: "summary_large_image" },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e6f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#111a2a" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const preferences = await readPreferences();
  return (
    <html
      lang={preferences.locale}
      data-theme={preferences.theme === "system" ? undefined : preferences.theme}
      data-motion={preferences.motionOff ? "off" : undefined}
    >
      <body>
        <PreferencesProvider initial={preferences}>{children}</PreferencesProvider>
      </body>
    </html>
  );
}
