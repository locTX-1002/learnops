"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { canAffordScene, whenIdle } from "@/features/journey/scene-budget";

/** Bài học mở trong một toa tàu. Cảnh chỉ để trang trí: máy yếu hoặc vẽ hỏng thì trang vẫn đủ nội dung. */
export function LessonScene({ children }: { children: ReactNode }) {
  const [drawn, setDrawn] = useState(() => typeof window !== "undefined" && canAffordScene());
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!drawn) return;
    let left = false;
    let stop: (() => void) | undefined;
    // Chữ của bài phải hiện trước, cảnh tải sau.
    whenIdle()
      .then(() => import("./carriage-scene"))
      .then(({ startCarriage }) => {
        if (left) return;
        stop = startCarriage(canvasRef.current!, sheetRef.current!, () => setDrawn(false)).stop;
      })
      .catch(() => {
        if (!left) setDrawn(false);
      });
    return () => {
      left = true;
      stop?.();
    };
  }, [drawn]);

  // Khung giữ nguyên khi tắt cảnh, để ô đang gõ dở không bị dựng lại.
  return (
    <div className={drawn ? "journey lesson" : "lesson-plain"}>
      {drawn && (
        <div className="journey-stage" aria-hidden="true">
          <canvas ref={canvasRef} className="journey-canvas" />
        </div>
      )}
      <div key="sheet" ref={sheetRef} className={drawn ? "journey-sheet" : undefined}>
        {children}
      </div>
    </div>
  );
}
