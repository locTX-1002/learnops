import { after } from "next/server";
import type { ReactNode } from "react";
import { RopeCanvas } from "@/features/ropes/rope-canvas";
import { MotionToggle, SiteHeader } from "@/features/shell/site-header";
import { wakeApi } from "@/server/api-wakeup";

export default function PublicLayout({ children }: { children: ReactNode }) {
  after(() => wakeApi());
  return (
    <div className="public">
      <RopeCanvas />
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <MotionToggle />
    </div>
  );
}
