import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/800.css";
import "@fontsource/jetbrains-mono/600.css";
import { PreferencesProvider } from "@/features/preferences/preferences-provider";
import { readPreferences } from "@/features/preferences/request-preferences";
import "./globals.css";

export const metadata: Metadata = { applicationName: "LearnOps" };

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#dce8df" },
    { media: "(prefers-color-scheme: dark)", color: "#17123a" },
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
