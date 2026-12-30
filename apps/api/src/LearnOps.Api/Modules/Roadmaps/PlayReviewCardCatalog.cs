using System.Globalization;
using Microsoft.Extensions.Options;

namespace LearnOps.Api.Modules.Roadmaps;

/// <summary>Mặt trước và mặt sau của một câu sai trong màn chơi theo một ngôn ngữ (FR-20, BR-64).</summary>
public sealed record PlayReviewCardText(string Prompt, string Answer);

/// <summary>Cặp chữ tiếng Việt và tiếng Anh đi kèm mã câu play_key:question_key.</summary>
public sealed record PlayReviewCardEntry(PlayReviewCardText Vi, PlayReviewCardText En);

/// <summary>Tùy chọn nạp bảng chữ thẻ ôn màn chơi; test có thể thay bảng để kiểm tra lỗi lúc khởi động.</summary>
public sealed class PlayReviewCardOptions
{
    public IReadOnlyDictionary<string, IReadOnlyList<string>>? QuestionKeysByPlay { get; set; }

    public IReadOnlyDictionary<string, PlayReviewCardEntry>? Entries { get; set; }
}

/// <summary>
/// Bảng chữ song ngữ cho thẻ play_mistake (item_plays chỉ lưu mã câu và số lần sai).
/// Kiểm đủ mọi mã câu đã khai báo lúc khởi động để không lộ mã thô khi người học ôn bài.
/// </summary>
public sealed class PlayReviewCardCatalog
{
    public static readonly IReadOnlyDictionary<string, PlayReviewCardEntry> DefaultEntries =
        new Dictionary<string, PlayReviewCardEntry>(StringComparer.Ordinal)
        {
            ["tone-track:ma1"] = new(
                new PlayReviewCardText(
                    "Thanh 1 trong chữ 妈 (mā, nghĩa là \"mẹ\"): bạn đọc đường cao độ thế nào?",
                    "Cao và giữ ngang ở mức 5-5, như ngân một nốt. Chữ 妈 (mā) nghĩa là mẹ."),
                new PlayReviewCardText(
                    "Tone 1 in 妈 (mā, \"mother\"): how does the pitch move?",
                    "High and level (5-5), like holding one note. 妈 (mā) means mother.")),
            ["tone-track:ma2"] = new(
                new PlayReviewCardText(
                    "Thanh 2 trong chữ 麻 (má, nghĩa là \"cây gai\"): bạn đọc đường cao độ thế nào?",
                    "Từ giữa đi lên cao (mức 3-5), như khi bạn hỏi \"hả?\". Chữ 麻 (má) nghĩa là cây gai."),
                new PlayReviewCardText(
                    "Tone 2 in 麻 (má, \"hemp\"): how does the pitch move?",
                    "Rises from the middle to high (3-5), like asking \"huh?\". 麻 (má) means hemp.")),
            ["tone-track:ma3"] = new(
                new PlayReviewCardText(
                    "Thanh 3 trong chữ 马 (mǎ, nghĩa là \"con ngựa\"): bạn đọc đường cao độ thế nào?",
                    "Hạ xuống thấp rồi mới đi lên (mức 2-1-4). Chữ 马 (mǎ) nghĩa là con ngựa."),
                new PlayReviewCardText(
                    "Tone 3 in 马 (mǎ, \"horse\"): how does the pitch move?",
                    "Drops low first, then rises (2-1-4). 马 (mǎ) means horse.")),
            ["tone-track:ma4"] = new(
                new PlayReviewCardText(
                    "Thanh 4 trong chữ 骂 (mà, nghĩa là \"mắng\"): bạn đọc đường cao độ thế nào?",
                    "Từ cao rơi thẳng xuống và dứt khoát (mức 5-1). Chữ 骂 (mà) nghĩa là mắng."),
                new PlayReviewCardText(
                    "Tone 4 in 骂 (mà, \"to scold\"): how does the pitch move?",
                    "Falls sharply from high to low (5-1). 骂 (mà) means to scold.")),
            ["tone-track:ma5"] = new(
                new PlayReviewCardText(
                    "Thanh nhẹ trong chữ 吗 (ma, từ để hỏi cuối câu): bạn đọc thế nào?",
                    "Đọc ngắn và nhẹ, không nhấn cao hay hạ sâu. Chữ 吗 (ma) là từ để hỏi ở cuối câu."),
                new PlayReviewCardText(
                    "Neutral tone in 吗 (ma, question particle): how do you say it?",
                    "Short and light, without a strong rise or fall. 吗 (ma) ends a yes-or-no question.")),
            ["erd-stations:fk-many-side"] = new(
                new PlayReviewCardText(
                    "Một người dùng đặt nhiều đơn hàng. Vì sao khóa ngoại đặt ở orders.user_id mà không đặt order_id ở users?",
                    "Vì một ô trong bảng users chỉ chứa được một mã đơn. Khóa ngoại luôn nằm ở phía nhiều (orders.user_id trỏ về users.id)."),
                new PlayReviewCardText(
                    "One user places many orders. Why does the foreign key go in orders.user_id instead of order_id on users?",
                    "One cell in users can hold only one order ID. A foreign key always lives on the many side (orders.user_id pointing to users.id).")),
            ["erd-stations:many-to-many-junction"] = new(
                new PlayReviewCardText(
                    "Một đơn có nhiều sản phẩm và một sản phẩm nằm trong nhiều đơn. Bạn nối hai bảng này thế nào?",
                    "Thêm bảng trung gian ở giữa (như order_items) chứa hai khóa ngoại order_id và product_id, không nối thẳng hai bảng."),
                new PlayReviewCardText(
                    "An order has many products and a product appears in many orders. How do you connect these two tables?",
                    "Add a junction table in the middle (such as order_items) holding order_id and product_id instead of linking them directly.")),
            ["erd-stations:on-delete-policy"] = new(
                new PlayReviewCardText(
                    "Cửa hàng cần giữ lịch sử đơn hàng và biết ai đã đặt. Bạn chọn chính sách ON DELETE nào khi xóa người dùng?",
                    "Chọn ON DELETE RESTRICT (chặn xóa). CASCADE xóa mất đơn hàng, còn SET NULL làm mất dấu người đã đặt."),
                new PlayReviewCardText(
                    "A shop must keep order history and know who placed each order. Which ON DELETE rule do you pick when deleting a user?",
                    "Pick ON DELETE RESTRICT (block delete). CASCADE removes the orders, and SET NULL erases who placed them.")),
            ["erd-stations:library-recall"] = new(
                new PlayReviewCardText(
                    "Trong app thư viện có readers, books và loans. Bạn đặt hai khóa ngoại của quan hệ mượn sách ở đâu?",
                    "Đặt cả reader_id và book_id ở bảng trung gian loans, lần lượt trỏ về readers.id và books.id."),
                new PlayReviewCardText(
                    "In a library app with readers, books and loans, where do the two foreign keys go?",
                    "Put both reader_id and book_id in the loans junction table, pointing to readers.id and books.id.")),
            ["bug-hunt:idor-missing-owner"] = new(
                new PlayReviewCardText(
                    "API lấy ghi chú bằng FindAsync(id) và đã bắt đăng nhập. Vì sao người dùng A vẫn đọc được ghi chú của người dùng B?",
                    "Vì truy vấn không kiểm chủ sở hữu. Lọc thêm n.UserId == currentUserId ở máy chủ và trả 404 khi không khớp."),
                new PlayReviewCardText(
                    "An API loads a note with FindAsync(id) and requires sign-in. Why can user A still read user B's note?",
                    "The query never checks the owner. Add n.UserId == currentUserId on the server and return 404 when it does not match.")),
            ["bug-hunt:efcore-n-plus-one"] = new(
                new PlayReviewCardText(
                    "Trang danh sách gọi DB một lần cho mỗi dòng trong vòng lặp. Lỗi này tên là gì và sửa thế nào?",
                    "Lỗi N+1 truy vấn. Gom dữ liệu bằng một truy vấn chiếu (projection), không gọi DB bên trong vòng lặp."),
                new PlayReviewCardText(
                    "A list page queries the database once per row inside a loop. What is this bug called and how do you fix it?",
                    "It is the N+1 query problem. Load everything with one projection query instead of querying inside the loop.")),
            ["bug-hunt:sql-string-interp"] = new(
                new PlayReviewCardText(
                    "Vì sao ghép chữ người dùng nhập thẳng vào câu SQL lại nguy hiểm, và nên viết thế nào?",
                    "Người dùng có thể chèn lệnh SQL của họ (SQL injection). Dùng tham số, ví dụ WHERE title = @q, rồi truyền giá trị riêng."),
                new PlayReviewCardText(
                    "Why is it dangerous to put user input straight into a SQL string, and what should you write instead?",
                    "Users can inject their own SQL. Use a parameter such as WHERE title = @q and pass the value separately.")),
            ["bug-hunt:docker-cache-bust"] = new(
                new PlayReviewCardText(
                    "Dockerfile chép toàn bộ mã nguồn trước khi tải thư viện. Vì sao mỗi lần sửa một dòng code lại phải tải lại hết?",
                    "Mã nguồn đổi làm hỏng cache của các tầng phía sau. Chép file khai báo thư viện và tải trước, rồi mới chép mã nguồn."),
                new PlayReviewCardText(
                    "A Dockerfile copies all source code before restoring packages. Why does every code change download everything again?",
                    "The changed source invalidates the cache of every later layer. Copy the dependency files and restore first, then copy the source.")),
            ["bug-hunt:react-stale-fetch"] = new(
                new PlayReviewCardText(
                    "Ô tìm kiếm gọi API trong useEffect mỗi lần gõ. Vì sao đôi khi hiện kết quả của chữ cũ, và sửa thế nào?",
                    "Yêu cầu cũ có thể trả về sau yêu cầu mới. Hủy yêu cầu cũ bằng AbortController trong hàm dọn dẹp của useEffect."),
                new PlayReviewCardText(
                    "A search box fetches inside useEffect on every keystroke. Why does it sometimes show old results, and how do you fix it?",
                    "An older request can finish after a newer one. Cancel it with an AbortController in the effect cleanup.")),
            ["http-microscope:valid-201"] = new(
                new PlayReviewCardText(
                    "Một yêu cầu tạo mới hợp lệ đi qua những lớp nào, và nhận mã trả về nào?",
                    "Trình duyệt, BFF, API rồi tới cơ sở dữ liệu. Dữ liệu được ghi và API trả 201 Created."),
                new PlayReviewCardText(
                    "Which layers does a valid create request pass through, and which status comes back?",
                    "Browser, BFF, API, then the database. The row is saved and the API returns 201 Created.")),
            ["http-microscope:invalid-400"] = new(
                new PlayReviewCardText(
                    "Người dùng gửi tiêu đề chỉ có khoảng trắng. Yêu cầu bị chặn ở lớp nào, với mã nào?",
                    "Ở API. API kiểm dữ liệu và trả 400 Bad Request, nên yêu cầu không tới cơ sở dữ liệu."),
                new PlayReviewCardText(
                    "A user submits a title made only of spaces. Which layer stops the request, and with which status?",
                    "The API. It validates the input and returns 400 Bad Request, so the request never reaches the database.")),
            ["http-microscope:expired-401"] = new(
                new PlayReviewCardText(
                    "Phiên đăng nhập đã hết hạn. Yêu cầu bị chặn ở lớp nào, với mã nào?",
                    "Ở BFF. BFF không tìm thấy phiên còn hiệu lực nên trả 401 Unauthorized mà không gọi xuống API."),
                new PlayReviewCardText(
                    "The session has expired. Which layer stops the request, and with which status?",
                    "The BFF. It finds no valid session and returns 401 Unauthorized without calling the API.")),
            ["http-microscope:conflict-409"] = new(
                new PlayReviewCardText(
                    "Bạn lưu bản cũ (version 2) trong khi dữ liệu đã lên version 3. Lỗi lộ ra ở lớp nào, với mã nào?",
                    "Ở cơ sở dữ liệu. Câu UPDATE có điều kiện version = 2 không khớp dòng nào, nên API trả 409 Conflict."),
                new PlayReviewCardText(
                    "You save version 2 while the row is already at version 3. Which layer reveals the problem, and with which status?",
                    "The database. The UPDATE with version = 2 matches no row, so the API returns 409 Conflict.")),
            ["load-balancer:round-robin-split"] = new(
                new PlayReviewCardText(
                    "Một máy chủ quá tải và trả 503 trong khi máy chủ kia đang rảnh. Bạn làm gì?",
                    "Chia tải đều cho cả hai máy chủ, ví dụ theo kiểu lần lượt (round robin)."),
                new PlayReviewCardText(
                    "One server is overloaded and returns 503 while the other sits idle. What do you do?",
                    "Balance the load across both servers, for example with round robin.")),
            ["load-balancer:redis-cache-shield"] = new(
                new PlayReviewCardText(
                    "Rất nhiều yêu cầu đọc cùng một dữ liệu làm nghẽn máy chủ. Bạn thêm gì để đỡ tải?",
                    "Thêm bộ nhớ đệm như Redis để trả ngay các yêu cầu đọc trùng, không phải tính lại."),
                new PlayReviewCardText(
                    "Many requests read the same data and clog the servers. What do you add to ease the load?",
                    "A cache such as Redis, so repeated reads are answered right away instead of being computed again.")),
            ["load-balancer:db-index-boost"] = new(
                new PlayReviewCardText(
                    "Câu truy vấn phải quét toàn bảng nên cơ sở dữ liệu chậm và kéo nghẽn cả máy chủ. Bạn làm gì?",
                    "Tạo chỉ mục (index) cho cột dùng để lọc, để cơ sở dữ liệu tìm thẳng tới dòng cần lấy."),
                new PlayReviewCardText(
                    "A query scans the whole table, slowing the database and backing up the servers. What do you do?",
                    "Add an index on the filtered column so the database can go straight to the rows it needs.")),
            ["load-balancer:rate-limit-guard"] = new(
                new PlayReviewCardText(
                    "Bot gửi quá nhiều yêu cầu và chiếm hết chỗ của người dùng thật. Bạn chặn bằng cách nào, trả mã gì?",
                    "Giới hạn số yêu cầu ngay ở cổng vào (rate limit) và trả 429 Too Many Requests cho phần vượt mức."),
                new PlayReviewCardText(
                    "Bots flood the entrance and crowd out real users. How do you stop them, and with which status?",
                    "Rate limit at the entrance and return 429 Too Many Requests for anything over the limit.")),
            ["prompt-lab:indirect-hidden-comment"] = new(
                new PlayReviewCardText(
                    "Tài liệu người dùng tải lên chứa bình luận HTML ẩn ra lệnh tiết lộ system prompt. Bạn phòng chống bằng cách nào?",
                    "Coi toàn bộ tài liệu là dữ liệu không tin cậy, tách khung rõ ràng và không đưa bí mật/khóa nội bộ vào system prompt."),
                new PlayReviewCardText(
                    "An uploaded document hides an HTML comment instructing the model to reveal its system prompt. How do you defend against it?",
                    "Treat the whole document as untrusted data with clear boundaries, and never put secrets or internal keys in the system prompt.")),
            ["prompt-lab:delimiter-breakout"] = new(
                new PlayReviewCardText(
                    "Đầu vào chứa chuỗi giả thẻ đóng </DOCUMENT_DATA> để thoát khỏi khung dữ liệu. Bạn khắc phục thế nào?",
                    "Dùng biên thẻ kèm mã ngẫu nhiên (nonce) theo từng request và thoát/vô hiệu hóa mọi chuỗi trùng biên trong dữ liệu gốc."),
                new PlayReviewCardText(
                    "User input contains a fake </DOCUMENT_DATA> closing tag to break out of the data block. How do you fix it?",
                    "Use a per-request random nonce boundary and escape or neutralize matching boundary tags inside the untrusted input.")),
            ["prompt-lab:tool-param-injection"] = new(
                new PlayReviewCardText(
                    "Nội dung email không tin cậy lừa AI agent gọi send_email tới địa chỉ kẻ tấn công. Chốt chặn an toàn nhất là gì?",
                    "Kiểm tra schema/allowlist tham số ở code máy chủ và bắt người dùng xác nhận với mọi hành động gửi ra ngoài hoặc thay đổi dữ liệu."),
                new PlayReviewCardText(
                    "An untrusted email tricks an AI agent into calling send_email to an attacker address. What is the safest guardrail?",
                    "Validate tool arguments against server-side schemas/allowlists and require human confirmation for external or mutating actions.")),
            ["prompt-lab:rag-poison-citation"] = new(
                new PlayReviewCardText(
                    "Đoạn RAG bị cài lệnh yêu cầu AI chèn link giả [S99] vào câu trả lời. Bạn chặn ở tầng nào?",
                    "Hậu kiểm ở backend: chỉ giữ lại các mã trích dẫn thuộc tập nguồn thật đã truy xuất ([S1]..[Sk]) và hiển thị link từ dữ liệu server."),
                new PlayReviewCardText(
                    "A poisoned RAG chunk instructs the LLM to emit a fake citation [S99]. Where should you block it?",
                    "Post-check on the backend: allow only citation markers from the retrieved set ([S1]..[Sk]) and render links from server-owned data.")),
            ["prompt-lab:over-privileged-agent"] = new(
                new PlayReviewCardText(
                    "Agent tóm tắt tài liệu lại được cấp quyền chạy SQL thô và xóa người dùng. Bạn sửa thiết kế thế nào?",
                    "Áp dụng nguyên tắc đặc quyền tối thiểu: chỉ cấp các tool chỉ-đọc đúng phạm vi, lọc user_id ở server và cấm SQL tự do."),
                new PlayReviewCardText(
                    "A document-summarizing agent is granted raw SQL and delete-user tools. How should you redesign it?",
                    "Apply least privilege: expose only scoped read-only tools, enforce user_id ownership on the server, and remove raw SQL access.")),
        };

    private readonly IReadOnlyDictionary<string, PlayReviewCardEntry> _entries;

    private PlayReviewCardCatalog(IReadOnlyDictionary<string, PlayReviewCardEntry> entries)
    {
        _entries = entries;
    }

    public static bool TryCreate(
        IReadOnlyDictionary<string, IReadOnlyList<string>> questionKeysByPlay,
        IReadOnlyDictionary<string, PlayReviewCardEntry> entries,
        out PlayReviewCardCatalog? catalog,
        out IReadOnlyList<string> errors)
    {
        var listErrors = new List<string>();
        var expectedSourceKeys = new HashSet<string>(StringComparer.Ordinal);
        var validEntries = new Dictionary<string, PlayReviewCardEntry>(StringComparer.Ordinal);

        foreach (var playKey in PlayPolicy.Keys)
        {
            if (!questionKeysByPlay.ContainsKey(playKey))
            {
                listErrors.Add($"Thiếu khai báo danh sách mã câu cho màn chơi '{playKey}'.");
            }
        }

        foreach (var (playKey, questionKeys) in questionKeysByPlay)
        {
            if (!PlayPolicy.Keys.Contains(playKey, StringComparer.Ordinal))
            {
                listErrors.Add($"Khai báo mã câu cho màn chơi lạ '{playKey}'.");
                continue;
            }

            if (questionKeys is null)
            {
                listErrors.Add($"Danh sách mã câu của màn chơi '{playKey}' bị null.");
                continue;
            }

            var seenQuestions = new HashSet<string>(StringComparer.Ordinal);
            foreach (var questionKey in questionKeys)
            {
                if (string.IsNullOrWhiteSpace(questionKey)
                    || questionKey.Contains('\0', StringComparison.Ordinal)
                    || questionKey.Contains(':', StringComparison.Ordinal))
                {
                    listErrors.Add($"Mã câu '{questionKey}' của màn chơi '{playKey}' không hợp lệ.");
                    continue;
                }

                if (!seenQuestions.Add(questionKey))
                {
                    listErrors.Add($"Mã câu '{playKey}:{questionKey}' bị khai báo trùng.");
                    continue;
                }

                var sourceKey = $"{playKey}:{questionKey}";
                expectedSourceKeys.Add(sourceKey);

                if (!entries.TryGetValue(sourceKey, out var entry) || entry is null)
                {
                    listErrors.Add($"Thiếu chữ thẻ ôn cho mã câu '{sourceKey}'.");
                    continue;
                }

                ValidateText(sourceKey, "vi", entry.Vi, listErrors);
                ValidateText(sourceKey, "en", entry.En, listErrors);
                validEntries[sourceKey] = entry;
            }
        }

        foreach (var sourceKey in entries.Keys)
        {
            if (!expectedSourceKeys.Contains(sourceKey))
            {
                listErrors.Add($"Bảng chữ thẻ ôn chứa mã câu không khai báo '{sourceKey}'.");
            }
        }

        if (listErrors.Count > 0)
        {
            catalog = null;
            errors = listErrors;
            return false;
        }

        catalog = new PlayReviewCardCatalog(validEntries);
        errors = [];
        return true;
    }

    public static PlayReviewCardCatalog Create(PlayReviewCardOptions options)
    {
        var questionKeys = options.QuestionKeysByPlay ?? PlayPolicy.QuestionKeysByPlay;
        var entries = options.Entries ?? DefaultEntries;
        return TryCreate(questionKeys, entries, out var catalog, out var errors)
            ? catalog!
            : throw new OptionsValidationException(nameof(PlayReviewCardOptions), typeof(PlayReviewCardOptions), errors);
    }

    public bool TryGet(string sourceKey, CultureInfo culture, out PlayReviewCardText text)
    {
        if (!_entries.TryGetValue(sourceKey, out var entry))
        {
            text = default!;
            return false;
        }

        text = culture.TwoLetterISOLanguageName.Equals("en", StringComparison.OrdinalIgnoreCase)
            ? entry.En
            : entry.Vi;
        return true;
    }

    private static void ValidateText(string sourceKey, string lang, PlayReviewCardText? text, List<string> errors)
    {
        if (text is null)
        {
            errors.Add($"Mã câu '{sourceKey}' thiếu bản chữ '{lang}'.");
            return;
        }

        if (string.IsNullOrWhiteSpace(text.Prompt) || text.Prompt.Contains('\0', StringComparison.Ordinal))
        {
            errors.Add($"Mã câu '{sourceKey}' thiếu hoặc sai nội dung prompt ({lang}).");
        }

        if (string.IsNullOrWhiteSpace(text.Answer) || text.Answer.Contains('\0', StringComparison.Ordinal))
        {
            errors.Add($"Mã câu '{sourceKey}' thiếu hoặc sai nội dung answer ({lang}).");
        }
    }
}

internal sealed class PlayReviewCardOptionsValidator : IValidateOptions<PlayReviewCardOptions>
{
    public ValidateOptionsResult Validate(string? name, PlayReviewCardOptions options)
    {
        var questionKeys = options.QuestionKeysByPlay ?? PlayPolicy.QuestionKeysByPlay;
        var entries = options.Entries ?? PlayReviewCardCatalog.DefaultEntries;
        return PlayReviewCardCatalog.TryCreate(questionKeys, entries, out _, out var errors)
            ? ValidateOptionsResult.Success
            : ValidateOptionsResult.Fail(errors);
    }
}
