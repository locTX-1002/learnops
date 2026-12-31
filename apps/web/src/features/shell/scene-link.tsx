"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps, MouseEvent } from "react";

const LEAVE_MS = 220;

/** Link chuyển trang có hiệu ứng lướt mờ điện ảnh khi bật chuyển động. */
export function SceneLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();

  function leave(event: MouseEvent<HTMLAnchorElement>) {
    const page = document.querySelector<HTMLElement>("[data-page]") ?? document.querySelector<HTMLElement>("main");
    const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    const still =
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.motion === "off";
    if (modified || still || !page) return;
    event.preventDefault();
    const fade = page.animate(
      [
        { opacity: 1, transform: "translateY(0) scale(1)" },
        { opacity: 0, transform: "translateY(-12px) scale(0.986)" },
      ],
      { duration: LEAVE_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );
    const go = () => router.push(href);
    fade.finished.then(go, go);
  }

  return <Link href={href} onClick={leave} {...props} />;
}
