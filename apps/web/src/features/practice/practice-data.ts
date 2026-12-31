import type { PlayKey } from "@/features/play/play-keys";

export const SUBJECTS = ["english", "chinese", "japanese", "code"] as const;
export type Subject = (typeof SUBJECTS)[number];

export const SUBJECT_LANG: Record<Subject, string | undefined> = { english: "en", chinese: "zh", japanese: "ja", code: undefined };

/** Khóa mẫu ngoại ngữ có mã trùng tên môn; các khóa còn lại và lộ trình tự tạo coi như lập trình. */
export function subjectOf(templateId: string | null | undefined): Subject | null {
  if (!templateId) return null;
  return SUBJECTS.find((subject) => subject === templateId) ?? "code";
}

type Skill = "speaking" | "writing" | "typing";
export type PracticeId = Skill | PlayKey;

export interface PracticeEntry {
  id: PracticeId;
  href: string;
  /** Mẫu nội dung thật của phần luyện, theo từng môn. Môn không có mẫu thì phần này không thuộc môn đó. */
  samples: Partial<Record<Subject, string>>;
}

const game = (id: PlayKey, samples: PracticeEntry["samples"], href = `/practice/games/${id}`): PracticeEntry => ({ id, href, samples });

/** Kỹ năng luyện lâu dài đứng trước, trò chơi ngắn đứng sau. */
export const PRACTICES: readonly PracticeEntry[] = [
  { id: "speaking", href: "/practice/speaking", samples: { english: "Hello", chinese: "你好", japanese: "はい" } },
  { id: "writing", href: "/practice/writing", samples: { chinese: "永", japanese: "あ" } },
  { id: "typing", href: "/practice/typing", samples: { english: "abc", chinese: "nǐ", japanese: "ka か" } },
  game("tone-track", { chinese: "mā mǎ" }),
  game("tone-sandhi", { chinese: "3 + 3" }),
  game("stroke-race", { chinese: "木", japanese: "カ" }),
  game("sentence-switchyard", { english: "I am", chinese: "我是", japanese: "は です" }),
  game("minimal-pairs", { english: "ship sheep" }),
  game("shadowing-beat", { english: "ba-DUM" }),
  game("kana-match", { japanese: "シ ツ" }),
  game("bug-hunt", { code: "i <= n" }, "/practice/bug-hunt"),
  game("sql-optimizer", { code: "SELECT" }),
  game("git-conflict", { code: "<<< >>>" }),
  game("erd-stations", { code: "1 : n" }),
  game("http-microscope", { code: "GET 200" }, "/practice/http-microscope"),
  game("load-balancer", { code: "2 máy" }, "/practice/load-balancer"),
  game("ci-domino", { code: "lint test" }),
  game("prompt-lab", { code: "prompt" }),
];

export function practicesFor(subject: Subject | null): readonly PracticeEntry[] {
  return subject ? PRACTICES.filter((entry) => entry.samples[subject]) : PRACTICES;
}

/** Mẫu để hiện: đúng môn đang lọc, không lọc thì lấy môn đầu tiên có mẫu. */
export function sampleOf(entry: PracticeEntry, subject: Subject | null): { text: string; subject: Subject } {
  const shown = subject && entry.samples[subject] ? subject : SUBJECTS.find((key) => entry.samples[key])!;
  return { text: entry.samples[shown]!, subject: shown };
}
