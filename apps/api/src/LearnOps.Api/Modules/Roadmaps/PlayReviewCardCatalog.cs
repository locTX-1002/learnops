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
            ["minimal-pairs:ship-sheep"] = new(
                new PlayReviewCardText(
                    "Cặp âm ship (/ʃɪp/) và sheep (/ʃiːp/): khác nhau ở đâu khi nghe?",
                    "ship có nguyên âm ngắn /ɪ/ (thả lỏng môi, đọc gọn), còn sheep có nguyên âm dài /iː/ (kéo căng khóe miệng như đang cười)."),
                new PlayReviewCardText(
                    "How do ship (/ʃɪp/) and sheep (/ʃiːp/) differ when listening?",
                    "ship uses the short, relaxed vowel /ɪ/, while sheep uses the long, tense vowel /iː/ with lips spread slightly wider.")),
            ["minimal-pairs:live-leave"] = new(
                new PlayReviewCardText(
                    "Cặp âm live (/lɪv/, sống) và leave (/liːv/, rời đi): phân biệt bằng cách nào?",
                    "live dùng /ɪ/ ngắn và mở nhẹ miệng; leave dùng /iː/ dài và căng môi hơn. Đừng chỉ đoán theo ngữ cảnh."),
                new PlayReviewCardText(
                    "How do you distinguish live (/lɪv/, verb) from leave (/liːv/)?",
                    "live has the short, lax /ɪ/ vowel; leave has the long, tense /iː/ vowel. Contrast vowel quality, not just length.")),
            ["minimal-pairs:bat-bet"] = new(
                new PlayReviewCardText(
                    "Cặp âm bat (/bæt/) và bet (/bet/): vị trí hàm và lưỡi khác nhau thế nào?",
                    "bat có nguyên âm bẹt /æ/ (há hàm rộng hơn, hạ lưỡi thấp); bet có nguyên âm /e/ (khép hàm hơn, đọc gọn như \"e\" tiếng Việt)."),
                new PlayReviewCardText(
                    "How do bat (/bæt/) and bet (/bet/) differ in jaw and tongue position?",
                    "bat uses /æ/ with a wider, lower jaw drop; bet uses /e/ with a mid-height, more relaxed mouth opening.")),
            ["minimal-pairs:light-right"] = new(
                new PlayReviewCardText(
                    "Cặp âm light (/laɪt/) và right (/raɪt/): đầu lưỡi đặt khác nhau ra sao?",
                    "Với /l/ trong light, đầu lưỡi chạm lợi trên; với /r/ trong right, đầu lưỡi cong nhẹ ra sau và không chạm vòm miệng, môi hơi tròn."),
                new PlayReviewCardText(
                    "How does tongue placement differ between light (/laɪt/) and right (/raɪt/)?",
                    "For /l/ in light, the tongue tip touches the alveolar ridge; for /r/ in right, the tongue curls slightly back without touching and the lips round softly.")),
            ["minimal-pairs:think-sink"] = new(
                new PlayReviewCardText(
                    "Cặp âm think (/θɪŋk/) và sink (/sɪŋk/): phân biệt phụ âm đầu thế nào?",
                    "Âm /θ/ trong think đặt đầu lưỡi nhẹ giữa hai hàm răng rồi thổi hơi; âm /s/ trong sink giữ lưỡi sau răng và xì hơi sắc hơn."),
                new PlayReviewCardText(
                    "How do you tell the initial sound of think (/θɪŋk/) apart from sink (/sɪŋk/)?",
                    "/θ/ in think puts the tongue tip lightly between the teeth with soft airflow; /s/ in sink keeps the tongue behind the teeth for a sharper hiss.")),
            ["minimal-pairs:full-fool"] = new(
                new PlayReviewCardText(
                    "Cặp âm full (/fʊl/) và fool (/fuːl/): khẩu hình môi và độ dài khác gì nhau?",
                    "full dùng /ʊ/ ngắn, môi thả lỏng và hơi mở; fool dùng /uː/ dài, chu tròn môi chắc hơn."),
                new PlayReviewCardText(
                    "How do full (/fʊl/) and fool (/fuːl/) differ in lip shape and vowel quality?",
                    "full has the short, relaxed /ʊ/ vowel; fool has the long, tense /uː/ with tighter lip rounding.")),
            ["kana-match:shi-tsu"] = new(
                new PlayReviewCardText(
                    "Phân biệt katakana シ (shi) và ツ (tsu) theo hướng nét thế nào?",
                    "シ (shi) có hai nét ngắn xếp dọc và nét dài hất từ dưới lên phải; ツ (tsu) xếp hai nét ngắn ngang hàng phía trên và nét dài kéo từ trên xuống trái."),
                new PlayReviewCardText(
                    "How do you tell katakana シ (shi) and ツ (tsu) apart by stroke direction?",
                    "シ (shi) stacks its two short strokes vertically and sweeps the long stroke upward from bottom-left; ツ (tsu) places the two short strokes side by side and pulls the long stroke downward from the top.")),
            ["kana-match:so-n"] = new(
                new PlayReviewCardText(
                    "Phân biệt katakana ソ (so) và ン (n) theo góc nét thế nào?",
                    "ソ (so) đặt nét ngắn ở trên hướng xuống và kéo nét dài từ trên xuống trái; ン (n) đặt nét ngắn hơi ngang bên trái và hất nét dài từ dưới lên phải."),
                new PlayReviewCardText(
                    "How do you distinguish katakana ソ (so) from ン (n) by stroke angle?",
                    "ソ (so) drops its short stroke downward and pulls the long stroke down-left; ン (n) sits the short stroke flatter and sweeps the long stroke up-right from the bottom.")),
            ["kana-match:nu-me"] = new(
                new PlayReviewCardText(
                    "Hiragana ぬ (nu) và め (me) khác nhau ở chi tiết nét nào?",
                    "ぬ (nu) có vòng xoắn nhỏ ở đuôi nét cuối (như cuộn sợi mì / noodle); め (me) kết thúc bằng nét cong trơn, không có vòng xoắn."),
                new PlayReviewCardText(
                    "What stroke detail separates hiragana ぬ (nu) from め (me)?",
                    "ぬ (nu) ends with a little loop curl at the bottom right (think \"noodle\"); め (me) finishes smoothly with no loop.")),
            ["kana-match:ne-re"] = new(
                new PlayReviewCardText(
                    "Hiragana ね (ne) và れ (re) khác nhau ở đuôi nét phải như thế nào?",
                    "ね (ne) khép đuôi bằng một vòng xoắn cuộn vào trong; れ (re) vẩy nhẹ đuôi hướng ra ngoài, không thắt vòng."),
                new PlayReviewCardText(
                    "How does the ending stroke separate hiragana ね (ne) from れ (re)?",
                    "ね (ne) curls into a tight loop at the bottom right; れ (re) flicks outward with an open tail and no loop.")),
            ["kana-match:a-o"] = new(
                new PlayReviewCardText(
                    "Hiragana あ (a) và お (o) khác nhau ở đâu để không đọc nhầm?",
                    "あ (a) có nét dọc xuyên giữa rồi vòng cong tròn rộng, không có dấu riêng; お (o) cuộn vòng dưới rồi thêm một nét chấm ngắn ở góc trên phải."),
                new PlayReviewCardText(
                    "How do you avoid mixing up hiragana あ (a) and お (o)?",
                    "あ (a) crosses the center with a big smooth loop and no floating mark; お (o) turns straight into a bottom-right loop and adds a small separate tick at the top right.")),
            ["kana-match:ka-ga"] = new(
                new PlayReviewCardText(
                    "Hiragana か (ka) và が (ga) khác nhau về ký hiệu và âm đọc thế nào?",
                    "が (ga) thêm hai dấu phẩy nhỏ (dakuten ゛) ở góc trên phải của か (ka), biến âm vô thanh /k/ thành âm hữu thanh /g/."),
                new PlayReviewCardText(
                    "How do hiragana か (ka) and が (ga) differ in shape and sound?",
                    "が (ga) adds two small strokes (dakuten ゛) at the top right of か (ka), voicing the sound from /k/ to /g/.")),
            ["tone-sandhi:ni-hao"] = new(
                new PlayReviewCardText(
                    "Chữ 你好 có thanh gốc nǐ hǎo (3 + 3). Khi nói liền bạn đọc biến điệu thế nào?",
                    "Đọc thành ní hǎo (2 + 3). Quy tắc: hai thanh 3 đi liền thì chữ thứ nhất đổi sang thanh 2."),
                new PlayReviewCardText(
                    "你好 has base tones nǐ hǎo (3 + 3). How do you pronounce it smoothly in speech?",
                    "Say ní hǎo (2 + 3). Rule: when two 3rd tones meet, the first shifts to a 2nd tone.")),
            ["tone-sandhi:bu-dui"] = new(
                new PlayReviewCardText(
                    "Chữ 不对 có thanh gốc bù duì (4 + 4). Khi nói liền, chữ 不 đổi sang thanh mấy?",
                    "Đọc thành bú duì (2 + 4). Quy tắc: 不 (bù) đứng trước thanh 4 sẽ đổi lên thanh 2 (bú)."),
                new PlayReviewCardText(
                    "不对 has base tones bù duì (4 + 4). What tone does 不 shift to before a 4th tone?",
                    "Say bú duì (2 + 4). Rule: 不 (bù) changes to 2nd tone (bú) right before another 4th tone.")),
            ["tone-sandhi:yi-ge"] = new(
                new PlayReviewCardText(
                    "Cụm 一个 có thanh gốc yī gè (1 + 4). Khi nói tự nhiên bạn đọc chữ 一 thế nào?",
                    "Đọc thành yí gè (2 + 4). Quy tắc: 一 (yī) đứng trước thanh 4 sẽ đổi sang thanh 2 (yí)."),
                new PlayReviewCardText(
                    "一个 has base tones yī gè (1 + 4). How is 一 pronounced in natural speech?",
                    "Say yí gè (2 + 4). Rule: 一 (yī) shifts to 2nd tone (yí) before a 4th-tone syllable.")),
            ["tone-sandhi:yi-tian"] = new(
                new PlayReviewCardText(
                    "Cụm 一天 có thanh gốc yī tiān (1 + 1). Khi nói liền bạn đọc biến điệu thế nào?",
                    "Đọc thành yì tiān (4 + 1). Quy tắc: 一 (yī) đứng trước thanh 1, 2 hoặc 3 sẽ đổi sang thanh 4 (yì)."),
                new PlayReviewCardText(
                    "一天 has base tones yī tiān (1 + 1). How does tone sandhi change 一 here?",
                    "Say yì tiān (4 + 1). Rule: 一 (yī) shifts to 4th tone (yì) before any 1st, 2nd, or 3rd tone.")),
            ["tone-sandhi:hen-hao"] = new(
                new PlayReviewCardText(
                    "Cụm 很好 có thanh gốc hěn hǎo (3 + 3). Khi nói liền bạn đọc thế nào?",
                    "Đọc thành hén hǎo (2 + 3). Quy tắc: hai thanh 3 đi liền nhau thì âm đầu (很) nâng lên thành thanh 2 (hén)."),
                new PlayReviewCardText(
                    "很好 has base tones hěn hǎo (3 + 3). How do you pronounce it with tone sandhi?",
                    "Say hén hǎo (2 + 3). Rule: with two consecutive 3rd tones, the first (很) rises to a 2nd tone (hén).")),

            ["stroke-race:hanzi-ri"] = new(
                new PlayReviewCardText(
                    "Chữ 日 (rì, mặt trời / ngày) viết đúng thứ tự nét thế nào?",
                    "Nét sổ trái -> ngang gập móc phải -> nét ngang giữa -> nét ngang đóng đáy dưới (vào trước, đóng sau)."),
                new PlayReviewCardText(
                    "What is the stroke order for 日 (rì, sun / day)?",
                    "Left vertical -> top-right corner down -> middle horizontal -> bottom closing horizontal (inside before closing).")),
            ["stroke-race:hanzi-ben"] = new(
                new PlayReviewCardText(
                    "Chữ 本 (běn, gốc rễ / quyển) gồm những nét nào và viết từ đâu?",
                    "Ngang trên -> sổ giữa -> phẩy trái -> mác phải -> nét ngang ngắn cắt phần dưới (phát triển từ chữ 木)."),
                new PlayReviewCardText(
                    "How do you write 本 (běn, root / book)?",
                    "Top horizontal -> center vertical -> left sweep -> right sweep -> short bottom horizontal stroke across the stem.")),
            ["stroke-race:hanzi-shui"] = new(
                new PlayReviewCardText(
                    "Quy tắc thứ tự nét khi viết chữ 水 (shuǐ, nước) là gì?",
                    "Giữa trước, hai bên sau: viết nét sổ móc ở giữa trước, rồi mới tới cánh trái và hai nét bên phải."),
                new PlayReviewCardText(
                    "Which stroke-order rule governs 水 (shuǐ, water)?",
                    "Center before sides: draw the center vertical hook first, then the left strokes, then the two right strokes.")),
            ["stroke-race:kana-shi"] = new(
                new PlayReviewCardText(
                    "Làm sao phân biệt nét viết Katakana シ (shi) với ツ (tsu)?",
                    "Trong シ (shi), hai nét ngắn xếp dọc bên trái và nét hất đi từ DƯỚI LÊN trên sang phải (như mặt cười nghiêng)."),
                new PlayReviewCardText(
                    "How do you distinguish Katakana シ (shi) from ツ (tsu) by stroke direction?",
                    "In シ (shi), two short ticks stack vertically on the left and the long stroke sweeps UP from bottom-left to top-right.")),
            ["stroke-race:kana-tsu"] = new(
                new PlayReviewCardText(
                    "Nét dài của Katakana ツ (tsu) kéo từ hướng nào?",
                    "Hai nét ngắn nằm ngang ở phía trên, nét dài kéo từ TRÊN XUỐNG dưới về bên trái."),
                new PlayReviewCardText(
                    "Which way does the long stroke go in Katakana ツ (tsu)?",
                    "Two short ticks sit side by side along the top, and the long stroke sweeps DOWN from top-right to bottom-left.")),
            ["stroke-race:kana-so"] = new(
                new PlayReviewCardText(
                    "Cách viết Katakana ソ (so) khác ン (n) ở điểm nào?",
                    "ソ (so) có nét ngắn đặt cao gần thẳng đứng và nét dài kéo từ TRÊN XUỐNG trái; còn ン (n) hất từ dưới lên phải."),
                new PlayReviewCardText(
                    "How does Katakana ソ (so) differ from ン (n)?",
                    "ソ (so) places its short tick steeply at the top and sweeps the long stroke DOWN from top-right to left.")),

            ["shadowing-beat:daily-morning"] = new(
                new PlayReviewCardText(
                    "Trong câu 'I wake up early every morning', những từ nào mang trọng âm nhịp (content words)?",
                    "Nhấn mạnh wake, early, every, morning. Các từ chức năng nhỏ như I hay up đọc lướt nhanh hơn."),
                new PlayReviewCardText(
                    "In 'I wake up early every morning', which words carry the beat stress?",
                    "Stress wake, early, every, and morning. Function words like I stay short and reduced.")),
            ["shadowing-beat:daily-commute"] = new(
                new PlayReviewCardText(
                    "Câu 'I take the train to the office' nên giữ nhịp ngắt và nhấn âm ở đâu?",
                    "Nhấn vào take, train, office. Các mạo từ 'the' và giới từ 'to' đọc nối nhẹ /ðə/ và /tə/."),
                new PlayReviewCardText(
                    "Where do the main rhythm beats fall in 'I take the train to the office'?",
                    "Stress take, train, and office. Reduce 'the' and 'to' quickly between the main beats.")),
            ["shadowing-beat:daily-standup"] = new(
                new PlayReviewCardText(
                    "Câu họp nhóm 'We shipped two updates before lunch' có trọng âm và đuôi âm nào cần chú ý?",
                    "Nhấn shipped, two, updates, lunch. Bật rõ âm /t/ ở shipped và /s/ ở updates trước khi nối sang before."),
                new PlayReviewCardText(
                    "Which stressed beats and endings matter in 'We shipped two updates before lunch'?",
                    "Stress shipped, two, updates, and lunch. Keep the /t/ in shipped and /s/ in updates crisp.")),
            ["shadowing-beat:daily-coffee"] = new(
                new PlayReviewCardText(
                    "Trong câu 'She orders coffee on the way', từ nào cần nhấn mạnh và giữ âm đuôi?",
                    "Nhấn orders, coffee, way. Giữ âm /z/ cuối trong orders khi đọc theo nhịp nói tự nhiên."),
                new PlayReviewCardText(
                    "Which beats stand out in 'She orders coffee on the way'?",
                    "Stress orders, coffee, and way. Keep the final /z/ sound on orders clear.")),
            ["shadowing-beat:daily-wrap"] = new(
                new PlayReviewCardText(
                    "Khi nói 'I saved my notes and closed the laptop', đọc các đuôi -ed thế nào cho tự nhiên?",
                    "Nhấn saved, notes, closed, laptop. Đuôi saved và closed đều phát âm nhẹ /d/ rồi nối thẳng sang từ kế."),
                new PlayReviewCardText(
                    "How do the past endings sound in 'I saved my notes and closed the laptop'?",
                    "Stress saved, notes, closed, and laptop. Both saved and closed end in a clean /d/ sound.")),

            ["sentence-switchyard:ja-intro-wa"] = new(
                new PlayReviewCardText(
                    "Ghép câu tiếng Nhật 'Tôi là An': わたし, は, アン, です xếp thứ tự ra sao?",
                    "わたし は アン です (Chủ ngữ + trợ từ chủ đề は + danh từ + です ở cuối câu)."),
                new PlayReviewCardText(
                    "Order the Japanese sentence 'I am An': わたし, は, アン, です.",
                    "わたし は アン です (Topic + particle は + predicate + polite copula です at the end).")),
            ["sentence-switchyard:ja-cafe-de"] = new(
                new PlayReviewCardText(
                    "Câu 'Uống cà phê ở quán': カフェ, で, コーヒー, を, のみます dùng trợ từ thế nào?",
                    "カフェ で (nơi diễn ra hành động) -> コーヒー を (tân ngữ) -> のみます (động từ luôn đứng cuối)."),
                new PlayReviewCardText(
                    "Arrange 'Drink coffee at a cafe' in Japanese using で and を.",
                    "カフェ で (location of action) + コーヒー を (direct object) + のみます (verb last).")),
            ["sentence-switchyard:ja-book-wo"] = new(
                new PlayReviewCardText(
                    "Ghép câu 'Hôm nay tôi đọc sách': きょう, ほん, を, よみます đứng theo thứ tự nào?",
                    "きょう ほん を よみます (Thời gian đặt đầu câu, tân ngữ đi kèm を, động từ よみます đặt cuối)."),
                new PlayReviewCardText(
                    "Order 'Today I read a book' in Japanese: きょう, ほん, を, よみます.",
                    "きょう ほん を よみます (Time phrase first, object + を, verb よみます last).")),
            ["sentence-switchyard:zh-today-study"] = new(
                new PlayReviewCardText(
                    "Trong tiếng Trung, câu 'Hôm nay tôi học tiếng Trung' sắp xếp từ chỉ thời gian ở đâu?",
                    "我 今天 学习 中文 (hoặc 今天 我 学习 中文): thời gian luôn đứng trước động từ."),
                new PlayReviewCardText(
                    "Where does time go in Chinese 'Today I study Chinese'?",
                    "我 今天 学习 中文 (or 今天 我 学习 中文): time expressions always precede the verb.")),
            ["sentence-switchyard:en-train-leaves"] = new(
                new PlayReviewCardText(
                    "Sắp xếp câu tiếng Anh 'Chuyến tàu rời ga lúc 6 giờ': the train, leaves, the station, at six.",
                    "The train leaves the station at six (Chủ ngữ + động từ chia -s + nơi chốn + thời gian)."),
                new PlayReviewCardText(
                    "Order 'The train leaves the station at six'.",
                    "The train leaves the station at six (Subject + verb + object + time expression).")),

            ["git-conflict:config-port-merge"] = new(
                new PlayReviewCardText(
                    "Khi giải quyết merge conflict trong file cấu hình có dấu <<<<<<<, =======, >>>>>>>, cần làm gì trước khi commit?",
                    "Giữ đúng giá trị hợp nhất, XÓA sạch cả ba dòng marker conflict, chạy lại build/test rồi mới stage và commit."),
                new PlayReviewCardText(
                    "What must you do before committing a resolved merge conflict containing <<<<<<<, =======, >>>>>>>?",
                    "Combine the intended config value, REMOVE all three conflict markers, re-run build/tests, then stage and commit.")),
            ["git-conflict:migration-order"] = new(
                new PlayReviewCardText(
                    "Hai nhánh cùng thêm migration EF Core và đụng file ModelSnapshot.cs. Cách gỡ an toàn nhất là gì?",
                    "Cập nhật main vào nhánh, xóa migration mới của nhánh mình, chạy lại dotnet ef migrations add để sinh snapshot nhất quán."),
                new PlayReviewCardText(
                    "Two branches added EF Core migrations and conflicted in ModelSnapshot.cs. What is the safest fix?",
                    "Merge main into your branch, remove your branch's migration, and re-run dotnet ef migrations add so the snapshot matches cleanly.")),
            ["git-conflict:auth-middleware-keep-both"] = new(
                new PlayReviewCardText(
                    "Nhánh chính thêm rate limiting, nhánh bạn thêm CSRF check cùng ở Program.cs. Chọn phía nào?",
                    "Giữ CẢ HAI theo đúng thứ tự pipeline (Authentication -> Authorization -> RateLimiter/CSRF -> Endpoints), không bấm blindly accept theirs/ours."),
                new PlayReviewCardText(
                    "Main added rate limiting and your branch added CSRF check in Program.cs. Which side should you keep?",
                    "Keep BOTH in the proper middleware order instead of blindly taking only ours or theirs.")),
            ["git-conflict:env-secret-strip"] = new(
                new PlayReviewCardText(
                    "Phát hiện khóa API thật nằm trong phần incoming conflict của file appsettings.json. Xử lý sao?",
                    "Loại bỏ secret khỏi file code, chuyển sang biến môi trường/secret manager và nhớ xoay (rotate) khóa đã từng commit."),
                new PlayReviewCardText(
                    "An incoming conflict block adds a real API key into appsettings.json. How should you resolve it?",
                    "Strip the secret out, move it to environment variables or a secret store, and rotate the exposed key.")),

            ["sql-optimizer:add-fk-index"] = new(
                new PlayReviewCardText(
                    "Truy vấn lọc theo orders.user_id phải đọc cả bảng (Seq Scan) nên rất chậm. Bạn sửa trực tiếp bằng cách nào?",
                    "Tạo index B-Tree trên cột khóa ngoại orders(user_id). Khi chỉ cần ít dòng trong bảng lớn, Postgres thường chuyển sang Index Scan và không phải đọc cả bảng."),
                new PlayReviewCardText(
                    "Filtering by orders.user_id reads the whole table (Seq Scan) and is slow. What fixes it directly?",
                    "Add a B-Tree index on the foreign key column orders(user_id). When only a few rows of a large table match, Postgres usually switches to an Index Scan instead of reading the whole table.")),
            ["sql-optimizer:fix-n-plus-one-include"] = new(
                new PlayReviewCardText(
                    "Vòng lặp EF Core gọi query chi tiết 100 lần cho 100 dòng (lỗi N+1). Nên sửa thế nào?",
                    "Dùng projection Select(...) hoặc Include(...) để tải dữ liệu trong đúng 1 truy vấn SQL thay vì query trong vòng lặp."),
                new PlayReviewCardText(
                    "An EF Core loop fires 100 child queries for 100 parent rows (N+1). How do you eliminate it?",
                    "Use a Select(...) projection or Include(...) so all required data loads in one SQL round trip.")),
            ["sql-optimizer:use-as-no-tracking"] = new(
                new PlayReviewCardText(
                    "Endpoint GET chỉ đọc 5.000 dòng nhưng tốn RAM và CPU theo dõi trạng thái EF Core. Nên thêm gì?",
                    "Thêm .AsNoTracking() cho truy vấn chỉ đọc để bỏ change tracker overhead."),
                new PlayReviewCardText(
                    "A read-only GET endpoint loads 5,000 rows with unnecessary EF Core tracking overhead. What should you add?",
                    "Chain .AsNoTracking() on read-only queries to skip change-tracker snapshots.")),
            ["sql-optimizer:sargable-date-range"] = new(
                new PlayReviewCardText(
                    "Vì sao WHERE DATE(created_at) = '2026-12-31' không dùng được index trên created_at?",
                    "Bọc cột trong hàm DATE(...) làm mất tính SARGable. Đổi thành khoảng >= '2026-12-31' AND < '2027-01-01'."),
                new PlayReviewCardText(
                    "Why can't Postgres use an index for WHERE DATE(created_at) = '2026-12-31'?",
                    "Wrapping the indexed column in DATE(...) defeats the index. Rewrite as a range: >= '2026-12-31' AND < '2027-01-01'.")),

            ["ci-domino:stage-lint-first"] = new(
                new PlayReviewCardText(
                    "Trong pipeline CI, vì sao nên đặt bước lint/typecheck TRƯỚC bước build nặng và deploy?",
                    "Fail-fast: bắt lỗi cú pháp và kiểu dữ liệu chỉ trong vài giây thay vì chờ build image mất nhiều phút."),
                new PlayReviewCardText(
                    "Why should lint and typecheck run BEFORE heavy builds and deployment in CI?",
                    "Fail-fast: catch syntax and type errors in seconds instead of wasting minutes building a broken image.")),
            ["ci-domino:stage-test-before-build"] = new(
                new PlayReviewCardText(
                    "Thứ tự chuẩn của một CI pipeline an toàn gồm 5 bước là gì?",
                    "lint -> test -> build -> security-scan -> deploy. Không bao giờ deploy trước khi test và scan xanh."),
                new PlayReviewCardText(
                    "What is the safe canonical order for a 5-stage CI pipeline?",
                    "lint -> test -> build -> security-scan -> deploy. Never deploy before tests and scans pass.")),
            ["ci-domino:stage-scan-before-deploy"] = new(
                new PlayReviewCardText(
                    "Nếu bước security-scan phát hiện secret hoặc lỗ hổng HIGH/CRITICAL, pipeline cần làm gì?",
                    "Chặn đứng (fail) ngay trước bước deploy để không đẩy bản có rủi ro lên môi trường production."),
                new PlayReviewCardText(
                    "What should happen when security-scan flags a leaked secret or CRITICAL CVE?",
                    "Stop the pipeline before deploy so vulnerable code never reaches production.")),
            ["ci-domino:stage-fail-fast-gate"] = new(
                new PlayReviewCardText(
                    "Lợi ích của chốt chặn branch protection bắt buộc mọi CI check xanh trước khi merge là gì?",
                    "Giữ nhánh main luôn chạy được, tránh đẩy lỗi dây chuyền sang toàn bộ nhóm và bản deploy tự động."),
                new PlayReviewCardText(
                    "Why enable branch protection requiring green CI checks before merging?",
                    "It keeps main deployable and prevents broken commits from cascading across teammates and live deploys.")),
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
