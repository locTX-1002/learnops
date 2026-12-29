import type { RoadmapDetail } from "@/features/roadmaps/roadmap-data";
import type { Locale } from "@/i18n";
import { studyText } from "./study-texts";

export function safeFilename(title: string): string {
  const cleaned = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${cleaned || "roadmap"}.md`;
}

export function roadmapToMarkdown(roadmap: RoadmapDetail, locale: Locale): string {
  const lines: string[] = [`# ${roadmap.title}`];
  if (roadmap.percent !== null) {
    lines.push("", `${studyText(locale, "progressLine")}: ${roadmap.percent}% (${roadmap.doneCount}/${roadmap.totalCount})`);
  }

  for (const week of roadmap.weeks) {
    const heading = week.name
      ? `## ${studyText(locale, "weekLabel")} ${week.position}: ${week.name}`
      : `## ${studyText(locale, "weekLabel")} ${week.position}`;
    lines.push("", heading);
    for (const item of week.items) {
      const mark = item.status === "done" ? "x" : " ";
      lines.push(`- [${mark}] ${item.title}`);
    }
    if (week.homework) {
      lines.push("", `_${studyText(locale, week.homework.isSubmitted ? "homeworkDone" : "homeworkPending")}_`);
    }
  }

  return `${lines.join("\n")}\n`;
}

export function downloadMarkdown(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Thu hồi ngay thì Safari có thể chưa kịp đọc file.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
