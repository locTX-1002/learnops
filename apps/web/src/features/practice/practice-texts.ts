import type { Locale } from "@/i18n";
import type { PracticeId } from "./practice-data";

const vi = {
  heading: "Luyện tập",
  intro: "Mỗi khóa có một bộ thẻ và những trò chơi riêng.",
  back: "Về Luyện tập",
  pickCourse: "Chọn khóa để ôn",
  cards: "thẻ",
  ready: "{count} thẻ chờ bạn ôn",
  start: "Ôn thẻ",
  deckHint: "Nhớ lại câu trả lời, rồi lật thẻ xem mình đúng chưa.",
  deckDone: "Khóa này chưa có thẻ nào cần ôn. Học thêm một bài, câu hỏi của bài đó sẽ vào đây.",
  learnOn: "Học tiếp",
  openCourse: "Mở khóa học",
  noCourse: "Bạn chưa học khóa nào",
  noCourseHint: "Chọn một khóa để có bộ thẻ riêng. Các trò chơi bên cạnh thì chơi được ngay.",
  seeCourses: "Xem các khóa",
  listProblem: "Chưa tải được khóa của bạn",
  listProblemHint: "Bạn vẫn ôn thẻ và chơi được như thường.",
  openCards: "Mở thẻ ôn",
  gamesOfCourse: "Trò chơi của khóa này",
  games: "Trò chơi",
  mixed: "Ôn lẫn thẻ của mọi khóa ({count} thẻ đến hạn)",
  otherGames: "Trò chơi của môn khác ({count})",
  english: "Tiếng Anh",
  chinese: "Tiếng Trung",
  japanese: "Tiếng Nhật",
  code: "Lập trình",
  loading: "Đang mở bộ ôn của bạn.",
  notCounted: "Chơi ở đây để luyện thêm, không tính vào tiến độ khóa học.",
  again: "Chơi lại",
};

const en: typeof vi = {
  heading: "Practice",
  intro: "Every course has its own cards and games.",
  back: "Back to Practice",
  pickCourse: "Choose a course to review",
  cards: "cards",
  ready: "Cards ready: {count}",
  start: "Review cards",
  deckHint: "Recall the answer, then flip the card to check.",
  deckDone: "Nothing to review in this course yet. Finish another lesson and its questions will show up here.",
  learnOn: "Continue learning",
  openCourse: "Open course",
  noCourse: "You have not started a course",
  noCourseHint: "Pick a course to get its own deck. You can play the games right away.",
  seeCourses: "See courses",
  listProblem: "Your courses did not load",
  listProblemHint: "You can still review cards and play.",
  openCards: "Open cards",
  gamesOfCourse: "Games for this course",
  games: "Games",
  mixed: "Mix cards from every course ({count} due)",
  otherGames: "Games from other subjects ({count})",
  english: "English",
  chinese: "Chinese",
  japanese: "Japanese",
  code: "Programming",
  loading: "Opening your review sets.",
  notCounted: "Games here are extra practice and do not change your course progress.",
  again: "Play again",
};

export type PracticeText = keyof typeof vi;
const TEXTS: Record<Locale, typeof vi> = { vi, en };

export const practiceText = (locale: Locale, key: PracticeText, count?: number) =>
  TEXTS[locale][key].replace("{count}", String(count ?? ""));

/** Tên và một câu nói người học sẽ làm gì. */
const NAMES: Record<Locale, Record<PracticeId, readonly [string, string]>> = {
  vi: {
    speaking: ["Luyện nói", "Nghe câu mẫu, nói theo, rồi nghe lại giọng của bạn."],
    writing: ["Luyện viết chữ", "Viết từng nét theo mẫu, rồi tự viết lại khi đã nhớ."],
    typing: ["Luyện gõ", "Gõ theo chữ hiện ra, hoặc nghe rồi chép lại."],
    "tone-track": ["Kẻ đường ray", "Vẽ đúng thanh điệu để tàu qua được khe núi."],
    "tone-sandhi": ["Biến điệu tiếng Trung", "Nghe xem thanh điệu đổi thế nào khi hai chữ đứng cạnh nhau."],
    "stroke-race": ["Đua nét chữ", "Tô đúng chữ, mỗi chữ đẩy tàu tới một ga."],
    "sentence-switchyard": ["Ghép toa câu", "Xếp các từ thành câu đúng để tàu rời ga."],
    "minimal-pairs": ["Phân biệt cặp âm", "Nghe hai từ gần giống nhau và chọn đúng từ vừa nghe."],
    "shadowing-beat": ["Bắt nhịp câu", "Nghe câu rồi chạm vào những từ được nhấn mạnh."],
    "kana-match": ["Lật thẻ Kana", "Tìm cặp chữ cùng âm, có cả những chữ hay nhìn nhầm."],
    "bug-hunt": ["Tìm dòng lỗi", "Năm đoạn code, mỗi đoạn một dòng sai. Bạn có 2 phút."],
    "sql-optimizer": ["Sửa truy vấn chậm", "Kéo cách sửa vào đúng chỗ rồi cho tàu chạy thử."],
    "git-conflict": ["Gỡ xung đột Git", "Chọn cách gộp hai thay đổi mà không làm mất code."],
    "erd-stations": ["Nối ga", "Nối các bảng dữ liệu bằng khóa ngoại như nối đường ray."],
    "http-microscope": ["Kính hiển vi HTTP", "Đoán xem một yêu cầu dừng lại ở chặng nào."],
    "load-balancer": ["Điều độ ga tàu", "Chia tàu cho hai máy chủ, đừng để ga bị nghẽn."],
    "ci-domino": ["Xếp dây chuyền CI", "Đặt các bước kiểm tra đúng thứ tự để bắt lỗi sớm nhất."],
    "prompt-lab": ["Chặn chèn lệnh vào AI", "Tìm câu lừa được AI, rồi chọn cách chặn."],
  },
  en: {
    speaking: ["Speaking", "Listen to a sentence, repeat it, then hear yourself back."],
    writing: ["Writing characters", "Follow each stroke, then write it again from memory."],
    typing: ["Typing", "Type what you see, or listen and write it down."],
    "tone-track": ["Lay the track", "Draw the right tone so the train clears the pass."],
    "tone-sandhi": ["Tone changes", "Hear how a tone shifts when two characters meet."],
    "stroke-race": ["Stroke race", "Trace each character to move the train one stop."],
    "sentence-switchyard": ["Couple the sentence", "Put the words in order so the train can leave."],
    "minimal-pairs": ["Sound pairs", "Hear two similar words and pick the one you heard."],
    "shadowing-beat": ["Catch the beat", "Listen, then tap the words that carry the stress."],
    "kana-match": ["Kana pairs", "Match characters with the same sound, including lookalikes."],
    "bug-hunt": ["Find the bad line", "Five snippets, one wrong line each. You have 2 minutes."],
    "sql-optimizer": ["Fix the slow query", "Drag the fix into place, then run the train."],
    "git-conflict": ["Untangle a Git conflict", "Merge two changes without losing code."],
    "erd-stations": ["Connect the stations", "Join tables with foreign keys, like laying track."],
    "http-microscope": ["HTTP microscope", "Guess where along the way a request stops."],
    "load-balancer": ["Station dispatcher", "Split trains between two servers and avoid a jam."],
    "ci-domino": ["Build the CI line", "Order the checks so mistakes surface early."],
    "prompt-lab": ["Stop prompt injection", "Spot the line that fools the AI, then block it."],
  },
};

export const practiceName = (locale: Locale, id: PracticeId) => NAMES[locale][id][0];
export const practiceHint = (locale: Locale, id: PracticeId) => NAMES[locale][id][1];
