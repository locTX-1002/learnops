import type { Locale } from "@/i18n";

export const BUG_HUNT_PLAY_KEY = "bug-hunt";
export const BUG_HUNT_DURATION_SEC = 120;

export interface BugHuntPlayResult {
  key: string;
  misses: number;
}

export interface LocalizedText {
  vi: string;
  en: string;
}

export interface BugLine {
  line: number;
  code: string;
  wrongHint?: LocalizedText;
}

export interface BugFixOption {
  id: string;
  label: LocalizedText;
  correct: boolean;
  feedback: LocalizedText;
}

export interface BugHuntCase {
  key: string;
  tag: string;
  title: LocalizedText;
  scenario: LocalizedText;
  lines: readonly BugLine[];
  bugLine: number;
  fixes: readonly BugFixOption[];
  takeaway: LocalizedText;
}

export type BugHuntStep = "pick_line" | "pick_fix" | "solved" | "done";

export type BugHuntFeedbackTone = "good" | "warn";

export interface BugHuntState {
  caseIndex: number;
  step: BugHuntStep;
  currentMisses: number;
  results: BugHuntPlayResult[];
  lastFeedback: LocalizedText | null;
  lastFeedbackTone: BugHuntFeedbackTone | null;
  lastWrongLine: number | null;
  timed: boolean;
}

export const BUG_HUNT_CASES: readonly BugHuntCase[] = [
  {
    key: "idor-missing-owner",
    tag: "ASP.NET Core",
    title: {
      vi: "Lỗ hổng xem trộm ghi chú người khác",
      en: "Cross-user note access (IDOR)",
    },
    scenario: {
      vi: "Người dùng A gửi mã ghi chú của người dùng B và vẫn đọc được nội dung.",
      en: "User A passes user B's note id and still receives the note.",
    },
    lines: [
      { line: 1, code: "app.MapGet(\"/api/notes/{id:guid}\", async (" },
      { line: 2, code: "  Guid id, ClaimsPrincipal user, Db db) => {" },
      { line: 3, code: "  var note = await db.Notes.FindAsync(id);", },
      { line: 4, code: "  if (note is null) return Results.NotFound();" },
      { line: 5, code: "  return Results.Ok(note);" },
      { line: 6, code: "}).RequireAuthorization();" },
    ],
    bugLine: 3,
    fixes: [
      {
        id: "filter-owner",
        label: {
          vi: "Lọc thêm điều kiện n.UserId == currentUserId trước khi trả về",
          en: "Filter by n.UserId == currentUserId before returning",
        },
        correct: true,
        feedback: {
          vi: "Chính xác! Khi không khớp chủ sở hữu, trả 404 để không lộ bản ghi tồn tại.",
          en: "Correct! Returning 404 when the owner does not match avoids leaking record existence.",
        },
      },
      {
        id: "hide-id-ui",
        label: {
          vi: "Ẩn mã id khỏi thanh địa chỉ trình duyệt",
          en: "Hide the note id from the browser URL bar",
        },
        correct: false,
        feedback: {
          vi: "Chưa đúng: kẻ xấu vẫn có thể gọi thẳng API bằng id đoán được.",
          en: "Not enough: callers can still hit the API directly with a guessed id.",
        },
      },
      {
        id: "return-401",
        label: {
          vi: "Thay RequireAuthorization bằng kiểm tra cookie thủ công",
          en: "Replace RequireAuthorization with a manual cookie check",
        },
        correct: false,
        feedback: {
          vi: "Chưa đúng: vấn đề ở quyền sở hữu dữ liệu (AuthZ), không phải đăng nhập (AuthN).",
          en: "Not quite: this is an ownership (AuthZ) bug, not a login (AuthN) bug.",
        },
      },
    ],
    takeaway: {
      vi: "Đã đăng nhập không có nghĩa là được đọc mọi bản ghi. Luôn lọc theo chủ sở hữu ở máy chủ.",
      en: "Being signed in does not grant access to every record. Always filter by owner on the server.",
    },
  },
  {
    key: "efcore-n-plus-one",
    tag: "EF Core",
    title: {
      vi: "Trang lộ trình chậm vì N+1 truy vấn",
      en: "Slow roadmap list from N+1 queries",
    },
    scenario: {
      vi: "Chỉ có 30 tuần học nhưng API bắn ra 31 câu lệnh SQL mỗi lần mở trang.",
      en: "Loading 30 weeks triggers 31 SQL queries on every page view.",
    },
    lines: [
      { line: 1, code: "var weeks = await db.Weeks" },
      { line: 2, code: "  .Where(w => w.RoadmapId == id).ToListAsync();" },
      { line: 3, code: "var result = new List<WeekSummary>();" },
      { line: 4, code: "foreach (var w in weeks) {" },
      { line: 5, code: "  var itemCount = await db.Items.CountAsync(i => i.WeekId == w.Id);" },
      { line: 6, code: "  result.Add(new(w.Id, itemCount));" },
      { line: 7, code: "}" },
    ],
    bugLine: 5,
    fixes: [
      {
        id: "group-projection",
        label: {
          vi: "Gom số đếm ngay trong một truy vấn Select/GroupBy phía DB",
          en: "Compute counts inside a single Select/GroupBy database query",
        },
        correct: true,
        feedback: {
          vi: "Chuẩn rồi! Từ 31 lượt gọi DB giảm xuống còn đúng 1 câu SQL gọn nhẹ.",
          en: "Spot on! That collapses 31 round trips into a single SQL query.",
        },
      },
      {
        id: "add-asnotracking",
        label: {
          vi: "Thêm AsNoTracking() vào câu truy vấn dòng 1",
          en: "Add AsNoTracking() to the query on line 1",
        },
        correct: false,
        feedback: {
          vi: "AsNoTracking giảm RAM theo dõi entity nhưng vẫn bắn đủ 31 câu SQL.",
          en: "AsNoTracking saves tracking memory, yet it still executes 31 SQL queries.",
        },
      },
      {
        id: "parallel-task",
        label: {
          vi: "Dùng Task.WhenAll để chạy CountAsync song song",
          en: "Use Task.WhenAll to run CountAsync in parallel",
        },
        correct: false,
        feedback: {
          vi: "EF Core DbContext không an toàn đa luồng và vẫn tạo N+1 truy vấn.",
          en: "EF Core DbContext is not thread-safe and still causes N+1 queries.",
        },
      },
    ],
    takeaway: {
      vi: "Không gọi DB bên trong vòng lặp. Gom dữ liệu bằng một truy vấn chiếu (projection).",
      en: "Avoid hitting the database inside a loop. Aggregate with a single projection query.",
    },
  },
  {
    key: "sql-string-interp",
    tag: "SQL",
    title: {
      vi: "Nguy cơ SQL Injection ở ô tìm kiếm",
      en: "SQL Injection in search filter",
    },
    scenario: {
      vi: "Khi người dùng gõ dấu nháy đơn vào ô tìm kiếm, câu SQL lỗi và có nguy cơ lộ toàn bộ bảng.",
      en: "A single quote in the search box breaks the query and risks exposing all rows.",
    },
    lines: [
      { line: 1, code: "app.MapGet(\"/api/search\", async (string q, NpgsqlConnection db) => {" },
      { line: 2, code: "  await using var cmd = db.CreateCommand();" },
      { line: 3, code: "  cmd.CommandText = $\"SELECT id, title FROM notes WHERE title = '{q}'\";" },
      { line: 4, code: "  await using var reader = await cmd.ExecuteReaderAsync();" },
      { line: 5, code: "  return Results.Ok(await ReadTitlesAsync(reader));" },
      { line: 6, code: "});" },
    ],
    bugLine: 3,
    fixes: [
      {
        id: "sql-param",
        label: {
          vi: "Dùng tham số WHERE title = @q và AddWithValue(\"q\", q)",
          en: "Use a parameterized query WHERE title = @q with AddWithValue",
        },
        correct: true,
        feedback: {
          vi: "Đúng rồi! DB tách biệt rõ dữ liệu đầu vào với cú pháp câu lệnh SQL.",
          en: "Right! The database strictly separates parameter data from SQL syntax.",
        },
      },
      {
        id: "trim-spaces",
        label: {
          vi: "Gọi q.Trim() trước khi ghép vào chuỗi SQL",
          en: "Call q.Trim() before interpolating into SQL",
        },
        correct: false,
        feedback: {
          vi: "Trim() chỉ cắt khoảng trắng hai đầu, không chặn ký tự điều khiển SQL.",
          en: "Trim() only strips outer whitespace and does not block SQL injection.",
        },
      },
      {
        id: "limit-length",
        label: {
          vi: "Giới hạn độ dài q tối đa 50 ký tự",
          en: "Cap q length to 50 characters",
        },
        correct: false,
        feedback: {
          vi: "Chuỗi ' OR 1=1 -- chỉ dài 11 ký tự, giới hạn 50 không đủ an toàn.",
          en: "' OR 1=1 -- is only 11 characters long, so a length cap cannot stop it.",
        },
      },
    ],
    takeaway: {
      vi: "Không bao giờ nối chuỗi input người dùng vào SQL. Luôn dùng truy vấn tham số hóa.",
      en: "Never interpolate user input into SQL. Always use parameterized queries.",
    },
  },
  {
    key: "docker-cache-bust",
    tag: "Docker",
    title: {
      vi: "Docker build lại từ đầu mỗi lần sửa 1 dòng code",
      en: "Docker build busts cache on every code edit",
    },
    scenario: {
      vi: "Chỉ sửa một dòng thông báo trong Controller nhưng CI phải tải lại toàn bộ gói NuGet mất 3 phút.",
      en: "Editing one message in a controller forces CI to re-download every NuGet package.",
    },
    lines: [
      { line: 1, code: "FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build" },
      { line: 2, code: "WORKDIR /src" },
      { line: 3, code: "COPY . ." },
      { line: 4, code: "RUN dotnet restore LearnOps.Api.csproj" },
      { line: 5, code: "RUN dotnet publish -c Release -o /out" },
      { line: 6, code: "FROM mcr.microsoft.com/dotnet/aspnet:10.0" },
    ],
    bugLine: 3,
    fixes: [
      {
        id: "copy-csproj-first",
        label: {
          vi: "COPY file .csproj trước, chạy dotnet restore, rồi mới COPY . .",
          en: "Copy the .csproj file first, run dotnet restore, then COPY . .",
        },
        correct: true,
        feedback: {
          vi: "Chuẩn xác! Docker sẽ giữ nguyên tầng cache restore miễn là .csproj chưa đổi.",
          en: "Exact! Docker reuses the restore layer as long as .csproj is unchanged.",
        },
      },
      {
        id: "no-cache",
        label: {
          vi: "Thêm cờ --no-cache vào lệnh docker build",
          en: "Add --no-cache to the docker build command",
        },
        correct: false,
        feedback: {
          vi: "Ngược lại: --no-cache làm build chậm hơn vì bỏ qua mọi tầng cache.",
          en: "That makes builds slower by discarding every cached layer.",
        },
      },
      {
        id: "combine-one-run",
        label: {
          vi: "Gộp COPY và dotnet publish vào cùng một bước RUN",
          en: "Combine restore and publish into a single RUN instruction",
        },
        correct: false,
        feedback: {
          vi: "Gộp lại vẫn khiến mỗi thay đổi mã nguồn phá cache của bước restore.",
          en: "Combining them still invalidates package restore on every source edit.",
        },
      },
    ],
    takeaway: {
      vi: "Đặt các tầng ít thay đổi (file khai báo thư viện) lên trước, mã nguồn thay đổi thường xuyên xuống sau.",
      en: "Put rarely changed dependency files before frequently edited source code.",
    },
  },
  {
    key: "react-stale-fetch",
    tag: "React",
    title: {
      vi: "Kết quả tìm kiếm cũ ghi đè kết quả mới",
      en: "Stale search response overwrites newer data",
    },
    scenario: {
      vi: "Gõ nhanh \"ef\" rồi \"ef core\"; phản hồi mạng của \"ef\" về chậm hơn nên đè mất kết quả đúng.",
      en: "Typing 'ef' then 'ef core' shows old 'ef' results when its slower request finishes last.",
    },
    lines: [
      { line: 1, code: "useEffect(() => {" },
      { line: 2, code: "  fetch(`/bff/api/notes?q=${encodeURIComponent(query)}`)" },
      { line: 3, code: "    .then((res) => res.json())" },
      {
        line: 4,
        code: "    .then((data) => setNotes(data.items));",
        wrongHint: {
          vi: "Bạn đã nhìn đúng chỗ kết quả cũ ghi đè state, nhưng cách sửa gốc là gắn AbortController ngay ở lệnh fetch dòng 2.",
          en: "Good eye spotting where stale data overwrites state; the root fix belongs with AbortController on the fetch call at line 2.",
        },
      },
      { line: 5, code: "}, [query]);" },
    ],
    bugLine: 2,
    fixes: [
      {
        id: "abort-cleanup",
        label: {
          vi: "Dùng AbortController và gọi controller.abort() trong hàm dọn dẹp",
          en: "Use AbortController and abort the previous request in cleanup",
        },
        correct: true,
        feedback: {
          vi: "Đúng rồi! Request cũ bị hủy ngay khi query đổi, không thể ghi đè state mới.",
          en: "Correct! Old requests cancel as soon as query changes, preventing stale overwrites.",
        },
      },
      {
        id: "remove-dep",
        label: {
          vi: "Bỏ query ra khỏi mảng dependency của useEffect",
          en: "Remove query from the useEffect dependency array",
        },
        correct: false,
        feedback: {
          vi: "Làm vậy thì khi gõ từ khóa mới, app không tìm kiếm lại nữa.",
          en: "That stops the effect from refetching when the search query changes.",
        },
      },
      {
        id: "wrap-try-catch",
        label: {
          vi: "Bọc fetch trong khối try/catch",
          en: "Wrap fetch in a try/catch block",
        },
        correct: false,
        feedback: {
          vi: "try/catch chỉ bắt lỗi ngoại lệ, không ngăn được race condition giữa hai request.",
          en: "try/catch catches errors but does not prevent response race conditions.",
        },
      },
    ],
    takeaway: {
      vi: "Mọi request phụ thuộc input trong useEffect cần cơ chế hủy (AbortController) hoặc bỏ qua bản cũ.",
      en: "Any input-driven fetch inside useEffect needs cancellation or stale-result guarding.",
    },
  },
];

export function initialBugHuntState(timed = true): BugHuntState {
  return {
    caseIndex: 0,
    step: "pick_line",
    currentMisses: 0,
    results: [],
    lastFeedback: null,
    lastFeedbackTone: null,
    lastWrongLine: null,
    timed,
  };
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// Trộn cố định theo mã câu và lượt chơi để máy chủ và trình duyệt cùng thứ tự, tránh lệch hydration.
export function shuffleFixes(item: BugHuntCase, round = 0): BugFixOption[] {
  const out = [...item.fixes];
  let seed = hashSeed(`${item.key}:${round}`) || 1;
  for (let i = out.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const current = out[i];
    const swapped = out[j];
    if (current && swapped) {
      out[i] = swapped;
      out[j] = current;
    }
  }
  return out;
}

export function pickBugLine(state: BugHuntState, item: BugHuntCase, lineNumber: number): BugHuntState {
  if (state.step !== "pick_line") return state;
  if (lineNumber === item.bugLine) {
    return {
      ...state,
      step: "pick_fix",
      lastWrongLine: null,
      lastFeedbackTone: "good",
      lastFeedback: {
        vi: "Đúng dòng lỗi rồi! Giờ chọn cách sửa tốt nhất bên dưới.",
        en: "You found the buggy line! Now pick the best fix below.",
      },
    };
  }
  const wrongLine = item.lines.find((entry) => entry.line === lineNumber);
  return {
    ...state,
    currentMisses: state.currentMisses + 1,
    lastWrongLine: lineNumber,
    lastFeedbackTone: "warn",
    lastFeedback: wrongLine?.wrongHint ?? {
      vi: `Dòng ${lineNumber} chưa phải nguyên nhân gốc. Bạn soi lại kỹ hơn nhé.`,
      en: `Line ${lineNumber} is not the root cause. Look a bit closer.`,
    },
  };
}

export function pickBugFix(state: BugHuntState, item: BugHuntCase, fixId: string): BugHuntState {
  if (state.step !== "pick_fix") return state;
  const chosen = item.fixes.find((fix) => fix.id === fixId);
  if (!chosen) return state;
  if (chosen.correct) {
    return {
      ...state,
      step: "solved",
      lastFeedbackTone: "good",
      lastFeedback: chosen.feedback,
      results: [...state.results, { key: item.key, misses: state.currentMisses }],
    };
  }
  return {
    ...state,
    currentMisses: state.currentMisses + 1,
    lastFeedbackTone: "warn",
    lastFeedback: chosen.feedback,
  };
}

export function nextBugCase(state: BugHuntState, totalCases: number = BUG_HUNT_CASES.length): BugHuntState {
  if (state.step !== "solved") return state;
  const nextIndex = state.caseIndex + 1;
  if (nextIndex >= totalCases) {
    return { ...state, step: "done", lastFeedback: null, lastFeedbackTone: null, lastWrongLine: null };
  }
  return {
    ...state,
    caseIndex: nextIndex,
    step: "pick_line",
    currentMisses: 0,
    lastFeedback: null,
    lastFeedbackTone: null,
    lastWrongLine: null,
  };
}

export function toPlayPayload(
  state: BugHuntState,
  playKey: string = BUG_HUNT_PLAY_KEY,
): { playKey: string; results: BugHuntPlayResult[] } {
  return {
    playKey,
    results: state.results.map((entry) => ({
      key: entry.key,
      misses: Math.max(0, Math.min(99, entry.misses)),
    })),
  };
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const min = Math.floor(safe / 60);
  const sec = safe % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function localized(text: LocalizedText, locale: Locale): string {
  return text[locale];
}
