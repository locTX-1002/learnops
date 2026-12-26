"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps, MouseEvent } from "react";

const LEAVE_MS = 140;

/** Link giữa các trang công khai: nội dung cũ mờ đi rồi mới đổi trang, dây tự chuyển thế. */
export function SceneLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();

  function leave(event: MouseEvent<HTMLAnchorElement>) {
    const page = document.querySelector("[data-page]");
    const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    const still =
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.motion === "off";
    if (modified || still || !page) return;
    event.preventDefault();
    const fade = page.animate({ opacity: [1, 0] }, { duration: LEAVE_MS, easing: "ease-in", fill: "forwards" });
    const go = () => router.push(href);
    fade.finished.then(go, go);
  }

  return <Link href={href} onClick={leave} {...props} />;
}
