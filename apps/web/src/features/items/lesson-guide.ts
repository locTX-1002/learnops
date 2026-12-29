/** Bài soạn sẵn ghi điều kiện hoàn thành trong một đoạn riêng, mở đầu bằng "Xong khi" hoặc "Done when". */
const GOAL = /^\*\*(?:Xong khi|Done when):\*\*[ \t]*/;

/** Tách đoạn "Xong khi" để làm nổi. Mô tả tự viết không theo mẫu thì giữ nguyên trong `before`. */
export function splitGoal(markdown: string): { before: string; goal: string; after: string } {
  const paragraphs = markdown.split(/\n{2,}/);
  const index = paragraphs.findIndex((paragraph) => GOAL.test(paragraph));
  if (index === -1) return { before: markdown, goal: "", after: "" };
  const goal = paragraphs[index]!.replace(GOAL, "");
  return {
    before: paragraphs.slice(0, index).join("\n\n"),
    goal: goal.charAt(0).toUpperCase() + goal.slice(1),
    after: paragraphs.slice(index + 1).join("\n\n"),
  };
}

const ANSWERS = /^\*\*(?:Đáp án|Answers):\*\*$/;

/** Tách danh sách đáp án thử nhanh để gập lại, người học tự trả lời trước rồi mới mở. */
export function splitAnswers(markdown: string): { before: string; answers: string; after: string } {
  const paragraphs = markdown.split(/\n{2,}/);
  const index = paragraphs.findIndex((paragraph) => ANSWERS.test(paragraph));
  if (index === -1 || index === paragraphs.length - 1) return { before: markdown, answers: "", after: "" };
  return {
    before: paragraphs.slice(0, index).join("\n\n"),
    answers: paragraphs[index + 1]!,
    after: paragraphs.slice(index + 2).join("\n\n"),
  };
}
