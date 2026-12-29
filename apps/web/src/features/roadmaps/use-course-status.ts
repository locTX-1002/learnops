import { usePreferences } from "@/features/preferences/preferences-provider";
import type { RoadmapSummary } from "./roadmap-data";

/** Một trong bốn trạng thái của khóa, viết thành chữ. Không có lộ trình là chưa học. */
export function useCourseStatus() {
  const { t } = usePreferences();
  return (roadmap: RoadmapSummary | undefined): string => {
    if (!roadmap) return t("courses.notStarted");
    if (roadmap.status === "done") return t("courses.done");
    const percent = roadmap.percent ?? 0;
    return t(roadmap.status === "paused" ? "courses.paused" : "courses.studying", { percent });
  };
}
