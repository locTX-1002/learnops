import { cookies } from "next/headers";
import { after } from "next/server";
import type { ReactNode } from "react";
import { RopeCanvas } from "@/features/ropes/rope-canvas";
import { PublicFooter } from "@/features/shell/public-footer";
import { MotionToggle, SiteHeader } from "@/features/shell/site-header";
import { wakeApi } from "@/server/api-wakeup";
import { SESSION_COOKIE_NAME } from "@/server/session-cookie";

export default async function PublicLayout({ children }: { children: ReactNode }) {
  after(() => wakeApi());
  const signedIn = (await cookies()).has(SESSION_COOKIE_NAME);
  return (
    <div className="public">
      <RopeCanvas />
      <SiteHeader signedIn={signedIn} />
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <PublicFooter />
      <MotionToggle />
    </div>
  );
}
