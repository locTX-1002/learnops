import type { RoadmapSummary } from "./roadmap-data";
import styles from "./course-switch.module.css";

const STATUS_ORDER: Record<RoadmapSummary["status"], number> = { studying: 0, done: 1, paused: 2 };

/** Đặt ở phần tử bao ngoài để mọi `data-course` bên trong nhận màu của khóa. */
export const tones = styles.tones;

/** Khóa đang học đứng trước, khóa tạm dừng đứng cuối. */
export const sortCourses = (courses: readonly RoadmapSummary[] = []) =>
  courses.toSorted((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);

/** Hàng nút chọn khóa. Chỉ có một khóa thì không có gì để chọn nên không hiện. */
export function CourseSwitch({
  courses,
  current,
  label,
  count,
  unit,
  onPick,
}: {
  courses: readonly RoadmapSummary[];
  current: RoadmapSummary | undefined;
  label: string;
  count?: (course: RoadmapSummary) => number;
  unit?: string;
  onPick: (id: string) => void;
}) {
  if (courses.length < 2) return null;
  return (
    <div className={styles.courses} role="group" aria-label={label}>
      {courses.map((course) => {
        const number = count?.(course) ?? 0;
        return (
          <button
            key={course.id}
            type="button"
            data-course={course.templateId ?? "own"}
            aria-pressed={course === current}
            onClick={() => onPick(course.id)}
          >
            {course.title}
            {number > 0 && (
              <b>
                {number}
                <span className="visually-hidden"> {unit}</span>
              </b>
            )}
          </button>
        );
      })}
    </div>
  );
}
