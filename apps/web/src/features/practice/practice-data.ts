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
  /** Các khóa lập trình có dạy phần này. Khóa ngoại ngữ thì suy từ môn có mẫu. */
  courses?: readonly string[];
}

const game = (id: PlayKey, samples: PracticeEntry["samples"], href = `/practice/games/${id}`): PracticeEntry => ({ id, href, samples });
const codeGame = (id: PlayKey, sample: string, courses: readonly string[], href?: string): PracticeEntry => ({
  ...game(id, { code: sample }, href),
  courses,
});

const NET = "fullstack-dotnet";
const OPS = "devops";
const AI = "ai-engineer";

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
  codeGame("bug-hunt", "i <= n", [NET, AI], "/practice/bug-hunt"),
  codeGame("sql-optimizer", "SELECT", [NET]),
  codeGame("git-conflict", "<<< >>>", [NET, OPS]),
  codeGame("erd-stations", "1 : n", [NET]),
  codeGame("http-microscope", "GET 200", [NET, OPS, AI], "/practice/http-microscope"),
  codeGame("load-balancer", "2 máy", [NET, OPS], "/practice/load-balancer"),
  codeGame("ci-domino", "lint test", [OPS]),
  codeGame("prompt-lab", "prompt", [AI]),
];

/** Phần luyện của một khóa. Lộ trình tự tạo không rõ môn nên có đủ mọi phần. */
export function practicesFor(templateId: string | null | undefined): readonly PracticeEntry[] {
  const subject = subjectOf(templateId);
  if (!subject) return PRACTICES;
  const own = PRACTICES.filter((entry) => (subject === "code" ? entry.courses?.includes(templateId!) : entry.samples[subject]));
  return own.length > 0 ? own : PRACTICES.filter((entry) => entry.samples[subject]);
}

/** Mẫu để hiện: đúng môn của khóa, không rõ môn thì lấy môn đầu tiên có mẫu. */
export function sampleOf(entry: PracticeEntry, subject: Subject | null): { text: string; subject: Subject } {
  const shown = subject && entry.samples[subject] ? subject : SUBJECTS.find((key) => entry.samples[key])!;
  return { text: entry.samples[shown]!, subject: shown };
}
