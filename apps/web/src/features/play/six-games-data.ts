// Pure typed data & deterministic validation engines for the 6 new LearnOps mini-games.
// Every question key matches apps/api/src/LearnOps.Api/Modules/Roadmaps/PlayPolicy.cs 1-to-1!
import type { PlayResult } from "./tones";

export interface BiText {
  vi: string;
  en: string;
}

/* -------------------------------------------------------------------------- */
/*  1. Stroke Race (Hanzi / Katakana)                                         */
/* -------------------------------------------------------------------------- */

export interface StrokeRaceItem {
  key: string;
  char: string;
  lang: "zh-CN" | "ja-JP";
  reading: string;
  meaning: BiText;
  strokeHint: BiText;
}

export const STROKE_RACE_ITEMS: readonly StrokeRaceItem[] = [
  { key: "hanzi-ri", char: "日", lang: "zh-CN", reading: "rì", meaning: { vi: "Mặt trời / ngày", en: "Sun / day" }, strokeHint: { vi: "Sổ trái -> ngang gập phải -> ngang giữa -> đóng đáy.", en: "Left vertical -> top-right corner -> middle bar -> bottom bar." } },
  { key: "hanzi-ben", char: "本", lang: "zh-CN", reading: "běn", meaning: { vi: "Gốc rễ / quyển", en: "Root / book" }, strokeHint: { vi: "Ngang trên -> sổ giữa -> phẩy trái -> mác phải -> ngang ngắn đáy.", en: "Top bar -> center vertical -> left sweep -> right sweep -> low cross bar." } },
  { key: "hanzi-shui", char: "水", lang: "zh-CN", reading: "shuǐ", meaning: { vi: "Nước", en: "Water" }, strokeHint: { vi: "Giữa trước hai bên sau: sổ móc giữa -> cánh trái -> hai nét phải.", en: "Center vertical hook first -> left side -> two right strokes." } },
  { key: "kana-shi", char: "シ", lang: "ja-JP", reading: "shi", meaning: { vi: "Katakana shi (khác ツ)", en: "Katakana shi (vs ツ)" }, strokeHint: { vi: "Hai chấm xếp dọc bên trái, nét dài hất TỪ DƯỚI LÊN phải.", en: "Two ticks stacked vertically on left; long stroke sweeps UP to top-right." } },
  { key: "kana-tsu", char: "ツ", lang: "ja-JP", reading: "tsu", meaning: { vi: "Katakana tsu (khác シ)", en: "Katakana tsu (vs シ)" }, strokeHint: { vi: "Hai chấm nằm ngang phía trên, nét dài kéo TỪ TRÊN XUỐNG trái.", en: "Two ticks side-by-side at top; long stroke sweeps DOWN to bottom-left." } },
  { key: "kana-so", char: "ソ", lang: "ja-JP", reading: "so", meaning: { vi: "Katakana so (khác ン)", en: "Katakana so (vs ン)" }, strokeHint: { vi: "Chấm cao gần thẳng đứng, nét dài kéo TỪ TRÊN XUỐNG trái.", en: "Steep top tick; long stroke sweeps DOWN from top-right." } },
];

export const STROKE_RACE_KEYS = STROKE_RACE_ITEMS.map((i) => i.key);

/* -------------------------------------------------------------------------- */
/*  2. Shadowing Rhythm Beat (English)                                        */
/* -------------------------------------------------------------------------- */

export interface ShadowingBeatItem {
  key: string;
  sentence: string;
  words: readonly string[];
  stressedIndices: readonly number[];
  translation: BiText;
  tip: BiText;
}

export const SHADOWING_BEAT_ITEMS: readonly ShadowingBeatItem[] = [
  {
    key: "daily-morning",
    sentence: "I wake up early every morning.",
    words: ["I", "wake", "up", "early", "every", "morning."],
    stressedIndices: [1, 3, 4, 5],
    translation: { vi: "Tôi dậy sớm mỗi sáng.", en: "Tap the stressed rhythm beats in this morning routine." },
    tip: { vi: "Nhấn wake, early, every, morning; đọc lướt I và up.", en: "Stress wake, early, every, morning; reduce I and up." },
  },
  {
    key: "daily-commute",
    sentence: "I take the train to the office.",
    words: ["I", "take", "the", "train", "to", "the", "office."],
    stressedIndices: [1, 3, 6],
    translation: { vi: "Tôi đi tàu tới văn phòng.", en: "Catch the three core beat words." },
    tip: { vi: "Ba nhịp chính là take, train, office; the/to đọc rất nhẹ.", en: "Core beats are take, train, office; reduce the and to." },
  },
  {
    key: "daily-standup",
    sentence: "We shipped two updates before lunch.",
    words: ["We", "shipped", "two", "updates", "before", "lunch."],
    stressedIndices: [1, 2, 3, 5],
    translation: { vi: "Nhóm phát hành hai bản cập nhật trước bữa trưa.", en: "Notice crisp -ed and -s endings on stressed beats." },
    tip: { vi: "Nhấn shipped (/t/), two, updates (/s/), lunch.", en: "Stress shipped (/t/), two, updates (/s/), lunch." },
  },
  {
    key: "daily-coffee",
    sentence: "She orders coffee on the way.",
    words: ["She", "orders", "coffee", "on", "the", "way."],
    stressedIndices: [1, 2, 5],
    translation: { vi: "Cô ấy gọi cà phê trên đường đi.", en: "Keep final /z/ clear on orders." },
    tip: { vi: "Ba từ mang trọng âm là orders, coffee, way.", en: "Stress orders, coffee, and way." },
  },
  {
    key: "daily-wrap",
    sentence: "I saved my notes and closed the laptop.",
    words: ["I", "saved", "my", "notes", "and", "closed", "the", "laptop."],
    stressedIndices: [1, 3, 5, 7],
    translation: { vi: "Tôi lưu ghi chú và gập laptop.", en: "Track past /d/ endings across the sentence rhythm." },
    tip: { vi: "Nhấn saved, notes, closed, laptop; nối nhẹ and / the.", en: "Stress saved, notes, closed, laptop." },
  },
];

export const SHADOWING_BEAT_KEYS = SHADOWING_BEAT_ITEMS.map((i) => i.key);

export function checkBeatSelection(selected: readonly number[], expected: readonly number[]): boolean {
  const a = [...new Set(selected)].sort((x, y) => x - y);
  const b = [...new Set(expected)].sort((x, y) => x - y);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/* -------------------------------------------------------------------------- */
/*  3. Sentence Switchyard (JP / ZH / EN)                                     */
/* -------------------------------------------------------------------------- */

export interface SwitchyardToken {
  id: string;
  text: string;
  role: BiText;
}

export interface SwitchyardItem {
  key: string;
  lang: "ja" | "zh" | "en";
  meaning: BiText;
  tokens: readonly SwitchyardToken[];
  expectedOrder: readonly string[];
  /** Thứ tự khác cũng đúng ngữ pháp và cùng nghĩa. */
  otherOrders?: readonly (readonly string[])[];
  explanation: BiText;
}

export const SWITCHYARD_ITEMS: readonly SwitchyardItem[] = [
  {
    key: "ja-intro-wa",
    lang: "ja",
    meaning: { vi: "Tôi là An.", en: "I am An." },
    tokens: [
      { id: "desu", text: "です", role: { vi: "Trợ động từ", en: "Copula" } },
      { id: "an", text: "アン", role: { vi: "Tên", en: "Name" } },
      { id: "wa", text: "は", role: { vi: "Trợ từ", en: "Particle" } },
      { id: "watashi", text: "わたし", role: { vi: "Chủ đề", en: "Topic" } },
    ],
    expectedOrder: ["watashi", "wa", "an", "desu"],
    explanation: { vi: "わたし は アン です (Chủ đề + は + tên + です ở cuối).", en: "わたし は アン です (Topic + は + name + polite です last)." },
  },
  {
    key: "ja-cafe-de",
    lang: "ja",
    meaning: { vi: "Uống cà phê ở quán.", en: "Drink coffee at a cafe." },
    tokens: [
      { id: "wo", text: "を", role: { vi: "Trợ từ", en: "Particle" } },
      { id: "nomimasu", text: "のみます", role: { vi: "Động từ", en: "Verb" } },
      { id: "de", text: "で", role: { vi: "Trợ từ", en: "Particle" } },
      { id: "cafe", text: "カフェ", role: { vi: "Nơi chốn", en: "Location" } },
      { id: "coffee", text: "コーヒー", role: { vi: "Tân ngữ", en: "Object" } },
    ],
    expectedOrder: ["cafe", "de", "coffee", "wo", "nomimasu"],
    otherOrders: [["coffee", "wo", "cafe", "de", "nomimasu"]],
    explanation: { vi: "カフェ で (nơi hành động) + コーヒー を (tân ngữ) + のみます (động từ cuối).", en: "カフェ で + コーヒー を + のみます (verb always at the end)." },
  },
  {
    key: "ja-book-wo",
    lang: "ja",
    meaning: { vi: "Hôm nay tôi đọc sách.", en: "Today I read a book." },
    tokens: [
      { id: "yomimasu", text: "よみます", role: { vi: "Động từ", en: "Verb" } },
      { id: "hon", text: "ほん", role: { vi: "Tân ngữ", en: "Object" } },
      { id: "kyou", text: "きょう", role: { vi: "Thời gian", en: "Time" } },
      { id: "wo", text: "を", role: { vi: "Trợ từ", en: "Particle" } },
    ],
    expectedOrder: ["kyou", "hon", "wo", "yomimasu"],
    explanation: { vi: "きょう ほん を よみます (Thời gian đầu câu, động từ cuối câu).", en: "きょう ほん を よみます (Time first, object + を, verb last)." },
  },
  {
    key: "zh-today-study",
    lang: "zh",
    meaning: { vi: "Hôm nay tôi học tiếng Trung.", en: "Today I study Chinese." },
    tokens: [
      { id: "zhongwen", text: "中文", role: { vi: "Tân ngữ", en: "Object" } },
      { id: "jintian", text: "今天", role: { vi: "Thời gian", en: "Time" } },
      { id: "xuexi", text: "学习", role: { vi: "Động từ", en: "Verb" } },
      { id: "wo", text: "我", role: { vi: "Chủ ngữ", en: "Subject" } },
    ],
    expectedOrder: ["wo", "jintian", "xuexi", "zhongwen"],
    otherOrders: [["jintian", "wo", "xuexi", "zhongwen"]],
    explanation: { vi: "我 今天 学习 中文 (Trong tiếng Trung, thời gian đứng trước động từ).", en: "我 今天 学习 中文 (Time precedes the verb in Chinese)." },
  },
  {
    key: "en-train-leaves",
    lang: "en",
    meaning: { vi: "Chuyến tàu rời ga lúc 6 giờ.", en: "The train leaves the station at six." },
    tokens: [
      { id: "atsix", text: "at six.", role: { vi: "Thời gian", en: "Time" } },
      { id: "leaves", text: "leaves", role: { vi: "Động từ", en: "Verb" } },
      { id: "station", text: "the station", role: { vi: "Tân ngữ", en: "Object" } },
      { id: "train", text: "The train", role: { vi: "Chủ ngữ", en: "Subject" } },
    ],
    expectedOrder: ["train", "leaves", "station", "atsix"],
    explanation: { vi: "The train leaves the station at six (S + V-s + O + thời gian).", en: "Subject + verb + object + time phrase." },
  },
];

export const SWITCHYARD_KEYS = SWITCHYARD_ITEMS.map((i) => i.key);

export function isSwitchyardOrderCorrect(chosenIds: readonly string[], item: SwitchyardItem): boolean {
  return [item.expectedOrder, ...(item.otherOrders ?? [])].some(
    (order) => chosenIds.length === order.length && chosenIds.every((id, idx) => id === order[idx]),
  );
}

/* -------------------------------------------------------------------------- */
/*  4. Git Conflict Rail                                                      */
/* -------------------------------------------------------------------------- */

export interface ConflictOption {
  id: string;
  label: BiText;
  preview: string;
  correct: boolean;
}

export interface GitConflictItem {
  key: string;
  file: string;
  headBlock: string;
  incomingBlock: string;
  prompt: BiText;
  options: readonly ConflictOption[];
  explanation: BiText;
}

export const GIT_CONFLICT_ITEMS: readonly GitConflictItem[] = [
  {
    key: "config-port-merge",
    file: "apps/api/appsettings.json",
    headBlock: '<<<<<<< HEAD\n"Port": 8080\n=======',
    incomingBlock: '"Port": 5000,\n"HealthPath": "/health"\n>>>>>>> feat/health',
    prompt: { vi: "Gộp cấu hình cổng 8080 và đường dẫn /health và xóa hết dấu xung đột.", en: "Combine Port 8080 with /health and leave zero conflict markers." },
    options: [
      { id: "keep-head", label: { vi: "Giữ HEAD (mất /health)", en: "Keep HEAD (drops /health)" }, preview: '"Port": 8080', correct: false },
      { id: "keep-markers", label: { vi: "Để nguyên dấu ======= rồi commit", en: "Keep conflict markers and commit" }, preview: '=======\n"Port": 5000', correct: false },
      { id: "merge-clean", label: { vi: "Lấy cả Port 8080 và HealthPath /health, xóa hết dấu xung đột", en: "Merge cleanly: Port 8080 + HealthPath /health, strip markers" }, preview: '"Port": 8080,\n"HealthPath": "/health"', correct: true },
    ],
    explanation: { vi: "Luôn xóa sạch <<<<<<<, =======, >>>>>>> rồi build và chạy test lại trước khi commit.", en: "Always remove all conflict markers and re-run tests before committing." },
  },
  {
    key: "migration-order",
    file: "Data/Migrations/AppDbContextModelSnapshot.cs",
    headBlock: "<<<<<<< HEAD\n// AddReviewIndex snapshot",
    incomingBlock: "// AddActivityHeatmap snapshot\n>>>>>>> feat/heatmap",
    prompt: { vi: "Hai nhánh cùng tạo migration EF Core nên xung đột ở ModelSnapshot.cs. Bạn xử lý thế nào?", en: "Two branches added EF Core migrations and conflicted on ModelSnapshot.cs. What is safest?" },
    options: [
      { id: "hand-edit", label: { vi: "Tự tay xóa một nửa ModelSnapshot", en: "Delete half of ModelSnapshot by hand" }, preview: "// partial snapshot", correct: false },
      { id: "regen", label: { vi: "Cập nhật main, xóa migration mới của nhánh rồi chạy lại dotnet ef migrations add", en: "Merge main, drop branch migration, re-run dotnet ef migrations add" }, preview: "dotnet ef migrations add ...", correct: true },
      { id: "force-push", label: { vi: "Force-push ghi đè nhánh main", en: "Force-push over main" }, preview: "git push --force origin main", correct: false },
    ],
    explanation: { vi: "Tạo lại migration để ModelSnapshot khớp với mọi thay đổi của cả hai nhánh.", en: "Regenerating keeps EF Core's snapshot completely consistent." },
  },
  {
    key: "auth-middleware-keep-both",
    file: "apps/api/Program.cs",
    headBlock: "<<<<<<< HEAD\napp.UseRateLimiter();",
    incomingBlock: "app.UseCsrfProtection();\n>>>>>>> feat/csrf",
    prompt: { vi: "Main thêm RateLimiter, nhánh của bạn thêm lớp chống CSRF, cùng ở Program.cs. Bạn chọn cách nào?", en: "Main added rate limiting and your branch added CSRF protection. Which merge is safe?" },
    options: [
      { id: "ours", label: { vi: "Chỉ giữ RateLimiter (mất CSRF)", en: "Keep only RateLimiter" }, preview: "app.UseRateLimiter();", correct: false },
      { id: "theirs", label: { vi: "Chỉ giữ CSRF (mất RateLimiter)", en: "Keep only CSRF" }, preview: "app.UseCsrfProtection();", correct: false },
      { id: "both", label: { vi: "Giữ cả hai theo đúng thứ tự middleware", en: "Keep BOTH in middleware order" }, preview: "app.UseRateLimiter();\napp.UseCsrfProtection();", correct: true },
    ],
    explanation: { vi: "Đừng chọn bừa một bên khi cả hai thay đổi đều cần cho bảo mật.", en: "Never drop an unrelated security middleware during conflict resolution." },
  },
  {
    key: "env-secret-strip",
    file: "apps/api/appsettings.Production.json",
    headBlock: '<<<<<<< HEAD\n"AiApiKey": ""',
    incomingBlock: '"AiApiKey": "sk-live-REALKEY123"\n>>>>>>> feat/ai',
    prompt: { vi: "Nhánh sắp gộp vô tình chứa một API key thật. Cách gỡ nào an toàn nhất?", en: "Incoming diff accidentally embeds a real API key. How do you resolve safely?" },
    options: [
      { id: "keep-key", label: { vi: "Giữ lại key thật để chạy được ngay", en: "Keep the key so it works right away" }, preview: '"AiApiKey": "sk-live-..."', correct: false },
      { id: "strip-rotate", label: { vi: "Xóa key khỏi repo, đọc từ biến môi trường và đổi key mới", en: "Strip secret, read from env var, and rotate the exposed key" }, preview: '"AiApiKey": "" // env AI_API_KEY', correct: true },
      { id: "comment-key", label: { vi: "Comment dòng chứa key trong file JSON", en: "Comment out the secret line" }, preview: '// "sk-live-..."', correct: false },
    ],
    explanation: { vi: "Key đã từng nằm trong lịch sử Git thì coi như đã lộ, phải đổi key mới ngay.", en: "Any key committed to Git must be treated as leaked and rotated immediately." },
  },
];

export const GIT_CONFLICT_KEYS = GIT_CONFLICT_ITEMS.map((i) => i.key);

/* -------------------------------------------------------------------------- */
/*  5. SQL Query Optimizer                                                    */
/* -------------------------------------------------------------------------- */

/** Luật và lời của trò này nằm ở slow-query-rules.ts và slow-query-texts.ts. Khóa phải khớp PlayPolicy của API. */
export const SQL_OPTIMIZER_KEYS = ["add-fk-index", "fix-n-plus-one-include", "use-as-no-tracking", "sargable-date-range"] as const;

/* -------------------------------------------------------------------------- */
/*  6. CI Pipeline Domino                                                     */
/* -------------------------------------------------------------------------- */

export interface CiDominoStage {
  id: string;
  label: string;
}

export interface CiDominoItem {
  key: string;
  prompt: BiText;
  stages: readonly CiDominoStage[];
  expectedOrder: readonly string[];
  explanation: BiText;
}

export const CI_DOMINO_ITEMS: readonly CiDominoItem[] = [
  {
    key: "stage-lint-first",
    prompt: { vi: "Xếp 4 bước sao cho lỗi cú pháp bị phát hiện chỉ sau vài giây.", en: "Order 4 stages so syntax errors fail fast in seconds." },
    stages: [
      { id: "deploy", label: "deploy" },
      { id: "build", label: "build" },
      { id: "lint", label: "lint" },
      { id: "test", label: "test" },
    ],
    expectedOrder: ["lint", "test", "build", "deploy"],
    explanation: { vi: "Chạy lint và test trước thì bắt được lỗi sớm, không mất thời gian build và deploy.", en: "Running lint and tests first catches bugs before heavy builds or deploys." },
  },
  {
    key: "stage-test-before-build",
    prompt: { vi: "Xếp đủ 5 bước, nhớ quét bảo mật trước khi đưa lên mạng.", en: "Order the canonical 5-stage pipeline with security scanning before deploy." },
    stages: [
      { id: "scan", label: "security-scan" },
      { id: "deploy", label: "deploy" },
      { id: "lint", label: "lint" },
      { id: "build", label: "build" },
      { id: "test", label: "test" },
    ],
    expectedOrder: ["lint", "test", "build", "scan", "deploy"],
    explanation: { vi: "Thứ tự an toàn là lint, test, build, security-scan rồi deploy.", en: "Canonical safe pipeline: lint -> test -> build -> security-scan -> deploy." },
  },
  {
    key: "stage-scan-before-deploy",
    prompt: { vi: "Phát hành bản vá gấp: quét khóa bí mật và chạy migration trước khi cho người dùng vào.", en: "Order an urgent release keeping secret scan and migrate before deploy." },
    stages: [
      { id: "deploy", label: "deploy" },
      { id: "migrate", label: "db-migrate" },
      { id: "secret", label: "secret-scan" },
      { id: "test", label: "test" },
    ],
    expectedOrder: ["secret", "test", "migrate", "deploy"],
    explanation: { vi: "Quét khóa bí mật và test luôn chạy trước migrate và deploy, để khóa bị lộ không lên bản thật.", en: "Secret scanning and tests must gate database migrations and deployment." },
  },
  {
    key: "stage-fail-fast-gate",
    prompt: { vi: "Xếp các bước bảo vệ nhánh main, từ lúc mở PR tới lúc phát hành.", en: "Order the main-branch protection gate from PR open to live release." },
    stages: [
      { id: "release", label: "release" },
      { id: "merge", label: "squash-merge" },
      { id: "ci", label: "ci-green" },
      { id: "pr", label: "open-pr" },
    ],
    expectedOrder: ["pr", "ci", "merge", "release"],
    explanation: { vi: "Chờ CI xanh hết rồi mới squash-merge vào main và phát hành.", en: "Always require green CI checks before squash-merging to main and releasing." },
  },
];

export const CI_DOMINO_KEYS = CI_DOMINO_ITEMS.map((i) => i.key);

export function isCiOrderCorrect(chosen: readonly string[], item: CiDominoItem): boolean {
  return (
    chosen.length === item.expectedOrder.length &&
    chosen.every((id, idx) => id === item.expectedOrder[idx])
  );
}

export function buildOrderedResults(keys: readonly string[], misses: Record<string, number>): PlayResult[] {
  return keys.map((key) => ({ key, misses: misses[key] ?? 0 }));
}
