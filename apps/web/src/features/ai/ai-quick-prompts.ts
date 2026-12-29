import type { Locale } from "@/i18n";
import type { CopilotMode } from "./ai-data";

export interface QuickPrompt {
  label: string;
  prompt: string;
}

export const AI_QUICK_LABELS: Record<Locale, string> = {
  vi: "Gợi ý hỏi nhanh",
  en: "Quick prompts",
};

export const AI_QUICK_PROMPTS: Record<Locale, Record<CopilotMode, readonly QuickPrompt[]>> = {
  vi: {
    explain: [
      { label: "Tóm tắt 3 ý chính", prompt: "Tóm tắt ngắn gọn 3 ý chính quan trọng nhất của nội dung này." },
      { label: "Ví dụ code ngắn", prompt: "Cho tôi 1 ví dụ code ngắn dễ hiểu minh họa nội dung này." },
      { label: "Lỗi hay gặp", prompt: "Nêu 3 lỗi người mới hay gặp với chủ đề này và cách tránh." },
      { label: "3 câu tự kiểm tra", prompt: "Hỏi tôi 3 câu ngắn để tự kiểm tra xem tôi đã hiểu bài chưa." },
    ],
    socratic: [
      { label: "Gợi ý bước đầu", prompt: "Gợi ý cho tôi bước đầu tiên để làm bài này mà chưa giải sẵn." },
      { label: "Giải thích tiêu chí", prompt: "Giải thích ngắn gọn các tiêu chí chấm cần ưu tiên trước." },
      { label: "Checklist trước khi nộp", prompt: "Tạo checklist ngắn để tôi tự kiểm tra bài trước khi nộp." },
      { label: "Bẫy hay mắc", prompt: "Liệt kê những bẫy dễ mất điểm nhất trong bài tập này." },
    ],
    debug: [
      { label: "3 nguyên nhân có thể", prompt: "Đưa ra 3 nguyên nhân gốc có khả năng cao nhất cho lỗi này." },
      { label: "Cách tái hiện nhanh", prompt: "Hướng dẫn các bước tối thiểu để tái hiện và khoanh vùng lỗi này." },
      { label: "Checklist kiểm tra", prompt: "Cho tôi checklist ngắn để kiểm tra log, dữ liệu và luồng code liên quan." },
      { label: "Cách phòng lặp lại", prompt: "Gợi ý cách viết test hoặc kiểm tra để tránh lỗi này lặp lại." },
    ],
  },
  en: {
    explain: [
      { label: "3 key takeaways", prompt: "Summarize the 3 most important takeaways from this content." },
      { label: "Short code example", prompt: "Give me one short, clear code example illustrating this topic." },
      { label: "Common pitfalls", prompt: "List 3 common beginner pitfalls with this topic and how to avoid them." },
      { label: "3 self-check questions", prompt: "Ask me 3 short questions to check if I understood this lesson." },
    ],
    socratic: [
      { label: "First-step hint", prompt: "Give me a hint for the first step without revealing the full solution." },
      { label: "Explain rubric", prompt: "Briefly explain which rubric criteria I should prioritize first." },
      { label: "Pre-submit checklist", prompt: "Create a short checklist to verify my solution before submitting." },
      { label: "Common traps", prompt: "List the most common traps learners hit in this assignment." },
    ],
    debug: [
      { label: "3 likely root causes", prompt: "List the 3 most likely root causes for this error." },
      { label: "Minimal repro steps", prompt: "Guide me through minimal steps to reproduce and isolate this bug." },
      { label: "Debug checklist", prompt: "Give me a short checklist of logs, state, and code paths to inspect." },
      { label: "How to prevent recurrence", prompt: "Suggest a test or guard to prevent this error from recurring." },
    ],
  },
};
