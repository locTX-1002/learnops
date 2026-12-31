import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { ReactNode } from "react";
import { SlowServerNote } from "@/features/api/slow-server-note";
import { DraftsProvider } from "@/features/drafts/drafts-provider";
import { PendingDeletionGate } from "@/features/settings/pending-deletion-gate";
import { AppFooter } from "@/features/shell/app-footer";
import { AppHeader } from "@/features/shell/app-header";
import { Tunnel } from "@/features/shell/tunnel";
import { UndoProvider } from "@/features/undo/undo-provider";
import { wakeApi } from "@/server/api-wakeup";
import { SESSION_COOKIE_NAME } from "@/server/session-cookie";

/** Chỉ xem có cookie phiên hay không để khỏi tải trang vô ích. Phiên còn hiệu lực hay không do cổng /bff/api quyết định. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  if (!(await cookies()).has(SESSION_COOKIE_NAME)) {
    const path = (await headers()).get("x-return-to") ?? "/dashboard";
    redirect(`/login?returnTo=${encodeURIComponent(path)}`);
  }
  after(() => wakeApi());
  return (
    <DraftsProvider>
      <UndoProvider>
        <div className="in-app">
          <AppHeader />
          <SlowServerNote />
          <main id="main" tabIndex={-1} className="app">
            <PendingDeletionGate>{children}</PendingDeletionGate>
          </main>
          <AppFooter />
          <Tunnel />
        </div>
      </UndoProvider>
    </DraftsProvider>
  );
}
