import { useSearchParams } from "next/navigation";
import { useApiData } from "@/features/api/use-api-data";
import { sortCourses } from "@/features/roadmaps/course-switch";
import type { RoadmapSummary } from "@/features/roadmaps/roadmap-data";

export interface NotebookLesson {
  itemId: string;
  title: string;
  weekPosition: number;
  completedAt: string | null;
  intro: string;
  pitfalls: { lead: string; detail: string }[];
  notes: { id: string; displayTitle: string }[];
}

export interface NotebookMistake {
  sourceType: string;
  itemId: string | null;
  contextTitle: string | null;
  prompt: string;
  answer: string;
  isRemembered: boolean;
  lastWrongAt: string;
}

export interface Notebook {
  lessons: NotebookLesson[];
  mistakes: NotebookMistake[];
}

/** Khóa đang xem ở Sổ tay, lấy từ `?course=`; không có thì là khóa đang học đầu tiên. */
export function useNotebookCourses() {
  const params = useSearchParams();
  const { data, problem, load } = useApiData<{ items: RoadmapSummary[] }>("roadmaps");
  const courses = sortCourses(data?.items);
  const course = courses.find(({ id }) => id === params.get("course")) ?? courses[0];
  return { courses, course, isReady: data !== null, problem, reload: load };
}
