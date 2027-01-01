import type { Locale } from "@/i18n";

const vi = {
  title: "LearnOps, mỗi bài học là một chuyến tàu",
  description: "Học lập trình và ngoại ngữ theo từng tuần, chơi để hiểu bài, ôn lại đúng lúc sắp quên.",
  tagline: "Học lập trình và ngoại ngữ, mỗi tuần đi một chặng.",
  start: "Bắt đầu học",
  continue: "Học tiếp",
  login: "Đăng nhập",
  dayHeading: "Một buổi học diễn ra thế này",
  stops: [
    {
      title: "Đọc xong là chơi ngay",
      body: "Bài có trò chơi nằm ngay bên dưới. Kẻ đúng thanh điệu cho tàu qua khe núi, tìm dòng code sai, xếp từ thành câu.",
      alt: "Trò chơi Kẻ đường ray: vẽ thanh điệu để tàu chạy qua khe núi.",
    },
    {
      title: "Sắp quên thì thẻ quay lại",
      body: "Mỗi khóa có bộ thẻ riêng. Bạn nhớ lại, lật thẻ, rồi chọn mình nhớ tới đâu. Thẻ khó gặp lại sau vài phút, thẻ dễ thì cả chục ngày.",
      alt: "Thẻ ôn đã lật, bên dưới có bốn mức: Quên, Khó, Nhớ, Dễ.",
    },
    {
      title: "Sổ tay tự ghi cho bạn",
      body: "Xong bài nào, ý chính và chỗ dễ sai của bài đó đã nằm sẵn trong sổ. Câu bạn làm sai cũng tự vào, kèm đáp án đúng.",
      alt: "Sổ tay có mục lục bài đã học và trang ý chính của bài đang mở.",
    },
  ],
  coursesHeading: "Sáu khóa đang chờ bạn",
  coursesBody: "Khóa nào cũng chia theo tuần, có cả tiếng Việt và tiếng Anh.",
  weeks: "{n} tuần",
  lessons: "{n} bài",
  courses: {
    "fullstack-dotnet": ["Fullstack .NET", "Làm trọn một ứng dụng web, từ bản thiết kế đến lúc đưa lên mạng."],
    devops: ["DevOps", "Đưa ứng dụng lên máy chủ và giữ cho nó chạy ổn."],
    "ai-engineer": ["AI Engineer", "Đưa mô hình ngôn ngữ vào một sản phẩm thật."],
    chinese: ["Tiếng Trung", "Thanh điệu, chữ Hán và những câu dùng hằng ngày."],
    english: ["Tiếng Anh", "Nghe, nói theo và viết cho đúng giọng."],
    japanese: ["Tiếng Nhật", "Hai bảng chữ kana, trợ từ và những câu chào đầu tiên."],
  },
  endHeading: "Chuyến đầu tiên đi lúc nào cũng được",
  endBody: "Tài khoản miễn phí. Chọn một khóa, học thử một bài, hôm sau mở ra là học tiếp đúng chỗ đó.",
  signup: "Tạo tài khoản miễn phí",
};

const en: typeof vi = {
  title: "LearnOps, every lesson is a train ride",
  description: "Learn programming and languages week by week, play to understand, and review right before you forget.",
  tagline: "Programming and languages, one stretch of track a week.",
  start: "Start learning",
  continue: "Continue learning",
  login: "Log in",
  dayHeading: "What a study session looks like",
  stops: [
    {
      title: "Read it, then play it",
      body: "Games sit right under the lesson. Draw the right tone to get the train across a gorge, spot the bad line of code, put words in order.",
      alt: "The Lay the track game: draw a tone so the train can cross the gorge.",
    },
    {
      title: "Cards return before you forget",
      body: "Every course has its own deck. Recall, flip, then say how well you knew it. Hard cards come back in minutes, easy ones in a couple of weeks.",
      alt: "A flipped review card with four ratings below: Forgot, Hard, Good, Easy.",
    },
    {
      title: "A notebook that writes itself",
      body: "Finish a lesson and its key points and common mistakes are already in your notebook. Questions you miss go in too, with the right answer.",
      alt: "The notebook, with finished lessons on the left and the open lesson's key points on the right.",
    },
  ],
  coursesHeading: "Six courses ready to board",
  coursesBody: "Each one is planned week by week, in Vietnamese and English.",
  weeks: "{n} weeks",
  lessons: "{n} lessons",
  courses: {
    "fullstack-dotnet": ["Fullstack .NET", "Build one web app all the way, from the design to going live."],
    devops: ["DevOps", "Get an app onto a server and keep it running well."],
    "ai-engineer": ["AI Engineer", "Put a language model inside a real product."],
    chinese: ["Chinese", "Tones, characters and sentences for everyday use."],
    english: ["English", "Listen, speak along and write in the right tone."],
    japanese: ["Japanese", "Both kana sets, particles and your first greetings."],
  },
  endHeading: "Your first train leaves whenever you like",
  endBody: "Accounts are free. Pick a course, try one lesson, and pick up from the same spot tomorrow.",
  signup: "Create a free account",
};

export const LANDING_TEXTS: Record<Locale, typeof vi> = { vi, en };

/** Số tuần và số bài của khóa mẫu, test đối chiếu với tệp khóa học. */
export const COURSE_SIZES = {
  "fullstack-dotnet": [10, 29],
  devops: [10, 28],
  "ai-engineer": [9, 25],
  chinese: [8, 17],
  english: [6, 14],
  japanese: [6, 14],
} as const satisfies Record<keyof typeof vi.courses, readonly [number, number]>;
