// Pure typed data & deterministic validation engines for the 6 new LearnOps mini-games.
// Every question key matches apps/api/src/LearnOps.Api/Modules/Roadmaps/PlayPolicy.cs 1-to-1!
import type { PlayResult } from "./tones";

export interface BiText {
  vi: string;
  en: string;
}

export const STROKE_RACE_KEY = "stroke-race" as const;
export const SHADOWING_BEAT_KEY = "shadowing-beat" as const;
export const SENTENCE_SWITCHYARD_KEY = "sentence-switchyard" as const;
export const GIT_CONFLICT_KEY = "git-conflict" as const;
export const SQL_OPTIMIZER_KEY = "sql-optimizer" as const;
export const CI_DOMINO_KEY = "ci-domino" as const;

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
  role: string;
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
      { id: "desu", text: "です", role: "Copula" },
      { id: "an", text: "アン", role: "Name" },
      { id: "wa", text: "は", role: "Particle" },
      { id: "watashi", text: "わたし", role: "Topic" },
    ],
    expectedOrder: ["watashi", "wa", "an", "desu"],
    explanation: { vi: "わたし は アン です (Chủ đề + は + tên + です ở cuối).", en: "わたし は アン です (Topic + は + name + polite です last)." },
  },
  {
    key: "ja-cafe-de",
    lang: "ja",
    meaning: { vi: "Uống cà phê ở quán.", en: "Drink coffee at a cafe." },
    tokens: [
      { id: "wo", text: "を", role: "Object" },
      { id: "nomimasu", text: "のみます", role: "Verb" },
      { id: "de", text: "で", role: "Place" },
      { id: "cafe", text: "カフェ", role: "Location" },
      { id: "coffee", text: "コーヒー", role: "Noun" },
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
      { id: "yomimasu", text: "よみます", role: "Verb" },
      { id: "hon", text: "ほん", role: "Object" },
      { id: "kyou", text: "きょう", role: "Time" },
      { id: "wo", text: "を", role: "Particle" },
    ],
    expectedOrder: ["kyou", "hon", "wo", "yomimasu"],
    explanation: { vi: "きょう ほん を よみます (Thời gian đầu câu, động từ cuối câu).", en: "きょう ほん を よみます (Time first, object + を, verb last)." },
  },
  {
    key: "zh-today-study",
    lang: "zh",
    meaning: { vi: "Hôm nay tôi học tiếng Trung.", en: "Today I study Chinese." },
    tokens: [
      { id: "zhongwen", text: "中文", role: "Object" },
      { id: "jintian", text: "今天", role: "Time" },
      { id: "xuexi", text: "学习", role: "Verb" },
      { id: "wo", text: "我", role: "Subject" },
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
      { id: "atsix", text: "at six.", role: "Time" },
      { id: "leaves", text: "leaves", role: "Verb" },
      { id: "station", text: "the station", role: "Object" },
      { id: "train", text: "The train", role: "Subject" },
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
    prompt: { vi: "Gộp cấu hình cổng 8080 và đường dẫn /health mà không để sót marker conflict.", en: "Combine Port 8080 with /health and leave zero conflict markers." },
    options: [
      { id: "keep-head", label: { vi: "Giữ HEAD (mất /health)", en: "Keep HEAD (drops /health)" }, preview: '"Port": 8080', correct: false },
      { id: "keep-markers", label: { vi: "Giữ nguyên marker ======= rồi commit", en: "Keep conflict markers and commit" }, preview: '=======\n"Port": 5000', correct: false },
      { id: "merge-clean", label: { vi: "Gộp sạch: Port 8080 + HealthPath /health, xóa marker", en: "Merge cleanly: Port 8080 + HealthPath /health, strip markers" }, preview: '"Port": 8080,\n"HealthPath": "/health"', correct: true },
    ],
    explanation: { vi: "Luôn xóa sạch <<<<<<<, =======, >>>>>>> và chạy lại build/test trước khi commit.", en: "Always remove all conflict markers and re-run tests before committing." },
  },
  {
    key: "migration-order",
    file: "Data/Migrations/AppDbContextModelSnapshot.cs",
    headBlock: "<<<<<<< HEAD\n// AddReviewIndex snapshot",
    incomingBlock: "// AddActivityHeatmap snapshot\n>>>>>>> feat/heatmap",
    prompt: { vi: "Hai nhánh cùng tạo migration EF Core và đụng ModelSnapshot.cs. Cách xử lý chuẩn?", en: "Two branches added EF Core migrations and conflicted on ModelSnapshot.cs. What is safest?" },
    options: [
      { id: "hand-edit", label: { vi: "Xóa bừa một nửa ModelSnapshot", en: "Delete half of ModelSnapshot by hand" }, preview: "// partial snapshot", correct: false },
      { id: "regen", label: { vi: "Cập nhật main, xóa migration mới của nhánh rồi chạy lại dotnet ef migrations add", en: "Merge main, drop branch migration, re-run dotnet ef migrations add" }, preview: "dotnet ef migrations add ...", correct: true },
      { id: "force-push", label: { vi: "Force-push ghi đè nhánh main", en: "Force-push over main" }, preview: "git push --force origin main", correct: false },
    ],
    explanation: { vi: "Sinh lại migration giúp EF Core giữ ModelSnapshot nhất quán 100%.", en: "Regenerating keeps EF Core's snapshot completely consistent." },
  },
  {
    key: "auth-middleware-keep-both",
    file: "apps/api/Program.cs",
    headBlock: "<<<<<<< HEAD\napp.UseRateLimiter();",
    incomingBlock: "app.UseCsrfProtection();\n>>>>>>> feat/csrf",
    prompt: { vi: "Main thêm RateLimiter, nhánh bạn thêm CSRF protection ở Program.cs. Chọn phương án nào?", en: "Main added rate limiting and your branch added CSRF protection. Which merge is safe?" },
    options: [
      { id: "ours", label: { vi: "Chỉ giữ RateLimiter (mất CSRF)", en: "Keep only RateLimiter" }, preview: "app.UseRateLimiter();", correct: false },
      { id: "theirs", label: { vi: "Chỉ giữ CSRF (mất RateLimiter)", en: "Keep only CSRF" }, preview: "app.UseCsrfProtection();", correct: false },
      { id: "both", label: { vi: "Giữ cả hai theo đúng thứ tự middleware", en: "Keep BOTH in middleware order" }, preview: "app.UseRateLimiter();\napp.UseCsrfProtection();", correct: true },
    ],
    explanation: { vi: "Không bao giờ bấm blindly accept ours/theirs khi hai tính năng bảo mật đều cần thiết.", en: "Never drop an unrelated security middleware during conflict resolution." },
  },
  {
    key: "env-secret-strip",
    file: "apps/api/appsettings.Production.json",
    headBlock: '<<<<<<< HEAD\n"AiApiKey": ""',
    incomingBlock: '"AiApiKey": "sk-live-REALKEY123"\n>>>>>>> feat/ai',
    prompt: { vi: "Nhánh incoming vô tình chứa API key thật! Cách gỡ an toàn nhất là gì?", en: "Incoming diff accidentally embeds a real API key. How do you resolve safely?" },
    options: [
      { id: "keep-key", label: { vi: "Giữ lại key thật để chạy được ngay", en: "Keep the key so it works right away" }, preview: '"AiApiKey": "sk-live-..."', correct: false },
      { id: "strip-rotate", label: { vi: "Xóa secret khỏi repo, chuyển sang biến môi trường và xoay (rotate) key", en: "Strip secret, read from env var, and rotate the exposed key" }, preview: '"AiApiKey": "" // env AI_API_KEY', correct: true },
      { id: "comment-key", label: { vi: "Comment dòng chứa key trong file JSON", en: "Comment out the secret line" }, preview: '// "sk-live-..."', correct: false },
    ],
    explanation: { vi: "Secret đã từng vào git history đều phải xem là lộ và xoay khóa mới ngay.", en: "Any key committed to Git must be treated as leaked and rotated immediately." },
  },
];

export const GIT_CONFLICT_KEYS = GIT_CONFLICT_ITEMS.map((i) => i.key);

/* -------------------------------------------------------------------------- */
/*  5. SQL Query Optimizer                                                    */
/* -------------------------------------------------------------------------- */

export interface SqlFixOption {
  id: string;
  label: string;
  latencyMs: number;
  plan: string;
  correct: boolean;
}

export interface SqlOptimizerItem {
  key: string;
  query: string;
  baselineMs: number;
  targetMs: number;
  explainBefore: string;
  prompt: BiText;
  options: readonly SqlFixOption[];
  explanation: BiText;
}

export const SQL_OPTIMIZER_ITEMS: readonly SqlOptimizerItem[] = [
  {
    key: "add-fk-index",
    query: "SELECT * FROM orders WHERE user_id = @uid;",
    baselineMs: 840,
    targetMs: 12,
    explainBefore: "Seq Scan on orders (rows=250000, cost=5120.4)",
    prompt: { vi: "Lọc đơn hàng theo khóa ngoại user_id đang quét toàn bộ bảng.", en: "Filtering orders by user_id triggers a full sequential scan." },
    options: [
      { id: "distinct", label: "SELECT DISTINCT * FROM orders ...", latencyMs: 920, plan: "HashAggregate -> Seq Scan", correct: false },
      { id: "index", label: "CREATE INDEX ix_orders_user_id ON orders (user_id);", latencyMs: 9, plan: "Index Scan using ix_orders_user_id (cost=0.43..12.1)", correct: true },
      { id: "nolock", label: "Tắt foreign key constraint", latencyMs: 830, plan: "Seq Scan on orders", correct: false },
    ],
    explanation: { vi: "Index trên cột khóa ngoại biến Seq Scan O(N) thành Index Scan O(log N).", en: "Indexing the foreign key switches Postgres from Seq Scan to Index Scan." },
  },
  {
    key: "fix-n-plus-one-include",
    query: "foreach (var r in roadmaps) { r.Items = db.Items.Where(i => i.RoadmapId == r.Id).ToList(); }",
    baselineMs: 620,
    targetMs: 25,
    explainBefore: "1 + 100 round-trips (N+1 query storm)",
    prompt: { vi: "Mỗi dòng trong vòng lặp lại bắn thêm 1 query xuống PostgreSQL.", en: "The loop fires 100 extra queries inside a loop (N+1)." },
    options: [
      { id: "sleep", label: "Thêm Task.Delay(5) giữa các vòng", latencyMs: 1120, plan: "1 + 100 round-trips (slower)", correct: false },
      { id: "select", label: "db.Roadmaps.Select(r => new { r.Title, Items = r.Items.ToList() })", latencyMs: 18, plan: "1 SQL projection query (Hash Join)", correct: true },
      { id: "tolist-first", label: "Gọi db.Items.ToList() trước rồi lọc trong vòng lặp", latencyMs: 490, plan: "Full table load into RAM", correct: false },
    ],
    explanation: { vi: "Dùng Select(...) projection hoặc Include(...) để tải đủ dữ liệu trong 1 round-trip.", en: "A single projection or Include query removes all N+1 round-trips." },
  },
  {
    key: "use-as-no-tracking",
    query: "db.ReviewCards.Where(c => c.DueAt <= now).ToListAsync(); // GET read-only",
    baselineMs: 280,
    targetMs: 45,
    explainBefore: "ChangeTracker allocates 5,000 entity snapshots",
    prompt: { vi: "Endpoint GET chỉ đọc dữ liệu nhưng tốn RAM/CPU theo dõi trạng thái.", en: "A read-only GET endpoint wastes memory tracking entity snapshots." },
    options: [
      { id: "as-no-tracking", label: "Chain .AsNoTracking() on the query", latencyMs: 38, plan: "Zero ChangeTracker allocation", correct: true },
      { id: "save-changes", label: "Gọi SaveChangesAsync() sau mỗi SELECT", latencyMs: 340, plan: "Unnecessary transaction overhead", correct: false },
      { id: "parallel", label: "Chạy Task.WhenAll cùng một DbContext", latencyMs: 500, plan: "InvalidOperationException: concurrent DbContext!", correct: false },
    ],
    explanation: { vi: ".AsNoTracking() bỏ chi phí snapshot cho truy vấn chỉ đọc và không bao giờ chạy song song chung 1 DbContext.", en: "Use .AsNoTracking() for read-only endpoints and never run concurrent queries on one DbContext." },
  },
  {
    key: "sargable-date-range",
    query: "SELECT id FROM review_logs WHERE DATE(reviewed_at) = '2026-12-31';",
    baselineMs: 510,
    targetMs: 15,
    explainBefore: "Seq Scan (Filter: date(reviewed_at) = ...)",
    prompt: { vi: "Bọc cột trong hàm DATE(...) khiến PostgreSQL bỏ qua index!", en: "Wrapping reviewed_at in DATE(...) prevents index usage." },
    options: [
      { id: "range", label: "WHERE reviewed_at >= '2026-12-31' AND reviewed_at < '2027-01-01'", latencyMs: 11, plan: "Index Only Scan on ix_review_logs_reviewed_at", correct: true },
      { id: "tochar", label: "WHERE TO_CHAR(reviewed_at, 'YYYY-MM-DD') = '2026-12-31'", latencyMs: 590, plan: "Seq Scan (still non-SARGable)", correct: false },
      { id: "like", label: "WHERE reviewed_at::text LIKE '2026-12-31%'", latencyMs: 610, plan: "Seq Scan (cast kills index)", correct: false },
    ],
    explanation: { vi: "Biểu thức khoảng [start, nextDay) giữ tính SARGable để dùng thẳng index thời gian.", en: "Half-open ranges preserve SARGability so Postgres uses the timestamp index." },
  },
];

export const SQL_OPTIMIZER_KEYS = SQL_OPTIMIZER_ITEMS.map((i) => i.key);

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
    prompt: { vi: "Xếp đúng thứ tự 4 bước để fail-fast trong vài giây khi sai cú pháp.", en: "Order 4 stages so syntax errors fail fast in seconds." },
    stages: [
      { id: "deploy", label: "deploy" },
      { id: "build", label: "build" },
      { id: "lint", label: "lint" },
      { id: "test", label: "test" },
    ],
    expectedOrder: ["lint", "test", "build", "deploy"],
    explanation: { vi: "Chạy lint và test trước giúp phát hiện lỗi nhanh trước khi tốn phút build và deploy.", en: "Running lint and tests first catches bugs before heavy builds or deploys." },
  },
  {
    key: "stage-test-before-build",
    prompt: { vi: "Xếp pipeline đầy đủ 5 bước có quét bảo mật trước khi lên mạng.", en: "Order the canonical 5-stage pipeline with security scanning before deploy." },
    stages: [
      { id: "scan", label: "security-scan" },
      { id: "deploy", label: "deploy" },
      { id: "lint", label: "lint" },
      { id: "build", label: "build" },
      { id: "test", label: "test" },
    ],
    expectedOrder: ["lint", "test", "build", "scan", "deploy"],
    explanation: { vi: "Chuẩn an toàn: lint -> test -> build -> security-scan -> deploy.", en: "Canonical safe pipeline: lint -> test -> build -> security-scan -> deploy." },
  },
  {
    key: "stage-scan-before-deploy",
    prompt: { vi: "Đưa bản vá khẩn cấp kèm bước quét secret và migrate trước khi chuyển traffic.", en: "Order an urgent release keeping secret scan and migrate before deploy." },
    stages: [
      { id: "deploy", label: "deploy" },
      { id: "migrate", label: "db-migrate" },
      { id: "secret", label: "secret-scan" },
      { id: "test", label: "test" },
    ],
    expectedOrder: ["secret", "test", "migrate", "deploy"],
    explanation: { vi: "Quét secret và test luôn đi trước migrate/deploy để không đẩy khóa lộ lên production.", en: "Secret scanning and tests must gate database migrations and deployment." },
  },
  {
    key: "stage-fail-fast-gate",
    prompt: { vi: "Hoàn thiện chốt chặn nhánh main: kiểm tra PR trước khi squash-merge và phát hành.", en: "Order the main-branch protection gate from PR open to live release." },
    stages: [
      { id: "release", label: "release" },
      { id: "merge", label: "squash-merge" },
      { id: "ci", label: "ci-green" },
      { id: "pr", label: "open-pr" },
    ],
    expectedOrder: ["pr", "ci", "merge", "release"],
    explanation: { vi: "Luôn đợi CI xanh 100% rồi mới squash-merge vào main và phát hành.", en: "Always require green CI checks before squash-merging to main and releasing." },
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
