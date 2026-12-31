import type { ReactNode } from "react";

/** Khung chờ của bài học: sẵn nền toa tàu và tờ giấy, để nội dung hiện ra không bị chớp trắng. */
export function LessonLoading({ children }: { children?: ReactNode }) {
  return (
    <div className="journey lesson" data-lesson-loading>
      <div className="journey-stage" aria-hidden="true" />
      <div className="journey-sheet lesson-waiting">
        {children}
        <i aria-hidden="true" />
        <i aria-hidden="true" />
        <i aria-hidden="true" />
        <i aria-hidden="true" />
      </div>
    </div>
  );
}
