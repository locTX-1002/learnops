import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppHeader } from "@/features/shell/app-header";
import { UndoProvider } from "@/features/undo/undo-provider";
import { SESSION_COOKIE_NAME } from "@/server/session-cookie";

/** Chỉ xem có cookie phiên hay không để khỏi tải trang vô ích. Phiên còn hiệu lực hay không do cổng /bff/api quyết định. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  if (!(await cookies()).has(SESSION_COOKIE_NAME)) {
    const path = (await headers()).get("x-return-to") ?? "/dashboard";
    redirect(`/login?returnTo=${encodeURIComponent(path)}`);
  }
  return (
    <UndoProvider>
      <AppHeader />
      <main id="main" tabIndex={-1} className="app">
        {children}
      </main>
    </UndoProvider>
  );
}
