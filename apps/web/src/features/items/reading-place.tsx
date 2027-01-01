"use client";

import { useEffect, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";

const KEY = "learnops.reading.";
/** Mới qua vài đoạn đầu thì cuộn lại nhanh hơn bấm, nên chưa cần nhớ. */
const MIN_BLOCK = 3;

function readPlace(itemId: string): string | null {
  try {
    return localStorage.getItem(KEY + itemId);
  } catch {
    return null;
  }
}

/** Chỉ lưu mã đoạn trên máy này, không lưu chữ của bài. Trình duyệt chặn lưu thì thôi. */
function writePlace(itemId: string, blockId: string | null) {
  try {
    if (blockId) localStorage.setItem(KEY + itemId, blockId);
    else localStorage.removeItem(KEY + itemId);
  } catch {}
}

const lectureBlocks = () => Array.from(document.querySelectorAll<HTMLElement>("[data-lesson-body] [data-lesson-block]"));

/** Nhớ đoạn đang đọc dở và mời đọc tiếp ở lần mở sau. Không tự cuộn, vì người học có thể muốn đọc lại từ đầu. */
export function ReadingPlace({ itemId, isRead }: { itemId: string; isRead: boolean }) {
  const { t } = usePreferences();
  const [saved, setSaved] = useState(() => readPlace(itemId));

  useEffect(() => {
    if (isRead) {
      writePlace(itemId, null);
      return;
    }
    let timer = 0;
    const remember = () => {
      timer = 0;
      const line = window.innerHeight * 0.4;
      const blocks = lectureBlocks();
      const at = blocks.findLastIndex((block) => block.getBoundingClientRect().top < line);
      if (at >= MIN_BLOCK) writePlace(itemId, blocks[at]!.dataset.lessonBlock!);
    };
    const onScroll = () => {
      if (!timer) timer = window.setTimeout(remember, 300);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(timer);
    };
  }, [itemId, isRead]);

  if (!saved || isRead) return null;
  return (
    <button
      type="button"
      className="text-link"
      onClick={() => {
        setSaved(null);
        const block = lectureBlocks().find((each) => each.dataset.lessonBlock === saved);
        if (!block) return;
        // Nhảy thẳng: nút này biến mất ngay khi bấm, và Safari dừng cuộn mượt giữa chừng khi trang đổi bố cục.
        block.scrollIntoView({ block: "center", behavior: "instant" });
        block.tabIndex = -1;
        block.focus({ preventScroll: true });
      }}
    >
      {t("item.readOn")}
    </button>
  );
}
