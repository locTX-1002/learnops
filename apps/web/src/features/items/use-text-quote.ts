"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface QuoteSelection {
  text: string;
  blockId: string | null;
  left: number;
  top: number;
}

const MAX_QUOTE_LENGTH = 280;

/** Theo dõi vùng chữ bôi đen trong thân bài học để hiện nút "Ghi lại câu này". */
export function useTextQuote(enabled: boolean) {
  const [quote, setQuote] = useState<QuoteSelection | null>(null);
  const popRef = useRef<HTMLButtonElement>(null);

  const clearQuote = useCallback(() => {
    setQuote(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const measure = () => {
      const selection = window.getSelection();
      const text = selection?.toString().replace(/\s+/g, " ").trim() ?? "";
      const body = document.querySelector("[data-lesson-body]");
      if (!body || !selection || selection.rangeCount === 0 || text.length < 3) {
        setQuote(null);
        return;
      }

      const range = selection.getRangeAt(0);
      const ancestor = range.commonAncestorContainer;
      const el = ancestor instanceof Element ? ancestor : ancestor.parentElement;
      if (!el || !body.contains(el) || el.closest("input, textarea, [role='dialog']")) {
        setQuote(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      const isOffScreen = rect.bottom < 0 || rect.top > window.innerHeight;
      if (isOffScreen || (rect.width === 0 && rect.height === 0)) {
        setQuote(null);
        return;
      }

      const blockEl = el.closest<HTMLElement>("[data-lesson-block]");
      const blockId = blockEl?.dataset.lessonBlock ?? null;
      const estWidth = 156;
      const left = Math.max(12, Math.min(window.innerWidth - estWidth - 12, rect.left + rect.width / 2 - estWidth / 2));
      const rawTop = rect.top > 72 ? rect.top - 52 : rect.bottom + 8;
      const top = Math.max(72, Math.min(window.innerHeight - 56, rawTop));

      setQuote({ text: text.slice(0, MAX_QUOTE_LENGTH), blockId, left: Math.round(left), top: Math.round(top) });
    };

    let timer = 0;
    const measureIn = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, delay);
    };
    const onMouseUp = () => measureIn(10);
    // Nhấn giữ trên điện thoại hay chọn bằng phím không có `mouseup`, nên đợi vùng chọn đứng yên rồi đo.
    const onSelect = () => measureIn(250);
    // Cuộn thì nút đi theo câu đang chọn, tới khi câu đó ra khỏi màn hình.
    const onScroll = () => measureIn(60);

    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("selectionchange", onSelect);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("selectionchange", onSelect);
      window.removeEventListener("scroll", onScroll);
    };
  }, [enabled]);

  useEffect(() => {
    const el = popRef.current;
    if (!el || !quote) return;
    el.style.setProperty("--quote-left", `${quote.left}px`);
    el.style.setProperty("--quote-top", `${quote.top}px`);
  }, [quote]);

  return { quote, popRef, clearQuote };
}
