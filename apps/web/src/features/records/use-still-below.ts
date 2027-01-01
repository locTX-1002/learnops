import { useEffect, useRef } from "react";

/**
 * Phần trên trang tải xong thì cao thêm. Nếu người dùng đã chạm vào nội dung bên dưới thì cuộn bù đúng phần cao thêm,
 * để nút họ đang bấm không chạy khỏi ngón tay. Chưa chạm gì thì trang hiện ra như bình thường.
 */
export function useStillBelow() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const above = ref.current!;
    const root = document.documentElement;
    let inUse = false;
    let height = above.offsetHeight;
    const notice = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      // Safari không đưa tiêu điểm vào nút được bấm mà vào khung bao ngoài cả trang: không nói lên điều gì.
      if (event.target.contains(above) && event.target !== above) return;
      // Chạm trong phần trên (đổi khóa chẳng hạn) là đang đọc phần đó, không cần giữ bên dưới nữa.
      const isBelow = (above.compareDocumentPosition(event.target) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      inUse = isBelow && !above.contains(event.target);
      // Chrome và Firefox có lúc tự bù: để một bên làm thôi, không thì bù hai lần.
      root.style.overflowAnchor = inUse ? "none" : "";
    };
    const observer = new ResizeObserver(() => {
      const grown = above.offsetHeight - height;
      height = above.offsetHeight;
      if (inUse && grown !== 0) window.scrollBy({ top: grown, behavior: "instant" });
    });
    observer.observe(above);
    document.addEventListener("pointerdown", notice, true);
    document.addEventListener("focusin", notice);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", notice, true);
      document.removeEventListener("focusin", notice);
      root.style.overflowAnchor = "";
    };
  }, []);
  return ref;
}
