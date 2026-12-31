import type { LevelKey, PieceId, PlaceId } from "./slow-query-rules";

/** Câu đầu nói điều vừa xảy ra, câu sau nói vì sao. */
type Reason = readonly [what: string, why: string];

interface LevelText {
  title: string;
  task: string;
  how: string;
  /** Chú thích dưới cảnh: một toa là gì. */
  legend: string;
  outcomes: Record<string, Reason>;
}

export interface SlowQueryTexts {
  step: (now: number, all: number) => string;
  scene: string;
  run: string;
  runAgain: string;
  skip: string;
  reset: string;
  next: string;
  finish: string;
  ready: string;
  readyRange: string;
  held: string;
  pickFirst: string;
  original: string;
  runs: string;
  example: string;
  cannotRun: string;
  columns: string;
  places: Record<PlaceId, string>;
  /** Tên cách sửa trong danh sách các lần chạy. */
  tried: Record<string, string>;
  pieces: Record<PieceId, string>;
  loopGone: string;
  between: (from: string, to: string) => string;
  start: string;
  end: string;
  app: string;
  results: string;
  copies: string;
  copiesGone: string;
  count: Record<LevelKey, (count: string, rows: string) => string>;
  done: string;
  allRight: string;
  review: (names: string) => string;
  levels: Record<LevelKey, LevelText>;
}

export const SLOW_QUERY_TEXTS: Record<"vi" | "en", SlowQueryTexts> = {
  vi: {
    step: (now, all) => `Truy vấn ${now} trên ${all}`,
    scene: "Bãi tàu nhìn từ trên xuống, tàu chạy theo cách PostgreSQL lấy dữ liệu",
    run: "Cho tàu chạy",
    runAgain: "Chạy lại",
    skip: "Xem ngay kết quả",
    reset: "Về câu gốc",
    next: "Sang truy vấn tiếp theo",
    finish: "Xem kết quả",
    ready: "Bạn đã đặt xong. Hãy cho tàu chạy thử.",
    readyRange: "Câu lệnh đã đổi theo hai cọc. Hãy cho tàu chạy thử.",
    held: "Bạn đang cầm mảnh này. Hãy chọn ô muốn đặt.",
    pickFirst: "Bạn hãy chọn một mảnh màu vàng trước.",
    original: "Câu gốc",
    runs: "Các lần chạy",
    example: "Số mili giây là ví dụ để bạn so sánh, không phải kết quả đo thật.",
    cannotRun: "không chạy được",
    columns: "Các cột của bảng orders",
    places: {
      id: "id",
      user_id: "user_id",
      created_at: "created_at",
      total: "total",
      include: "Nối vào câu này",
      "before-loop": "Lấy trước vòng lặp",
      "in-query": "Nối vào câu truy vấn",
      "after-query": "Thêm một dòng sau đó",
    },
    tried: {
      id: "Index trên id",
      user_id: "Index trên user_id",
      created_at: "Index trên created_at",
      total: "Index trên total",
      "before-loop": "Lấy hết trước vòng lặp",
      include: "Nối bằng Include",
      "no-tracking@in-query": "AsNoTracking trong câu",
      "no-tracking@after-query": "AsNoTracking ở dòng sau",
      "split-query@in-query": "AsSplitQuery trong câu",
      "split-query@after-query": "AsSplitQuery ở dòng sau",
      "save-changes@in-query": "SaveChangesAsync trong câu",
      "save-changes@after-query": "SaveChangesAsync ở dòng sau",
    },
    pieces: { index: "index", items: "câu lấy bài học", "no-tracking": "AsNoTracking", "split-query": "AsSplitQuery", "save-changes": "SaveChangesAsync" },
    loopGone: "// Không cần vòng lặp nữa.",
    between: (from, to) => `Từ ${from} đến trước ${to}`,
    start: "Cọc đầu",
    end: "Cọc cuối",
    app: "Ứng dụng",
    results: "Thẻ lấy về",
    copies: "Bản sao để dò thay đổi",
    copiesGone: "Không còn bản sao nào",
    count: {
      "add-fk-index": (count) => `đọc ${count} dòng`,
      "fix-n-plus-one-include": (count, rows) => `${count} chuyến, ${rows} dòng`,
      "use-as-no-tracking": (count) => `giữ ${count} bản ghi`,
      "sargable-date-range": (count) => `đọc ${count} dòng`,
    },
    done: "Bạn đã sửa xong bốn truy vấn",
    allRight: "Bạn sửa đúng ngay từ lần đầu ở cả bốn truy vấn.",
    review: (names) => `Bạn nên xem lại: ${names}.`,
    levels: {
      "add-fk-index": {
        title: "Tìm đơn của một khách",
        task: "Khách số 42 có 18 đơn, nằm lẫn trong 250.000 dòng của bảng orders. Index giống mục lục của một cuốn sách: bạn đặt nó lên cột nào thì PostgreSQL tra nhanh theo cột đó.",
        how: "Kéo index vào một cột, hoặc chạm vào cột bạn chọn.",
        legend: "Mỗi toa là 5.000 dòng. Toa mở ra có hàng màu xanh là toa có đơn của khách 42.",
        outcomes: {
          start: ["PostgreSQL đã mở cả 250.000 dòng để tìm 18 đơn.", "Nó không biết đơn của khách 42 nằm ở đâu, nên phải xem từng dòng một."],
          id: ["Tàu vẫn phải dừng ở mọi toa.", "Cột id đã có sẵn index của khóa chính. Câu lệnh này lại tìm theo user_id, nên index trên id không giúp được gì."],
          created_at: ["Tàu vẫn phải dừng ở mọi toa.", "Index này xếp đơn theo ngày tạo, còn câu lệnh thì hỏi user_id. PostgreSQL vẫn không biết đơn của khách 42 nằm ở đâu."],
          total: ["Tàu vẫn phải dừng ở mọi toa.", "Index này xếp đơn theo số tiền, còn câu lệnh thì hỏi user_id. PostgreSQL vẫn không biết đơn của khách 42 nằm ở đâu."],
          user_id: ["Tàu đi thẳng tới 18 đơn của khách 42.", "Index xếp sẵn theo user_id, nên PostgreSQL tra là biết ngay chỗ của từng đơn. Đổi lại, mỗi đơn mới phải được ghi thêm vào index, nên bạn chỉ tạo index cho cột hay dùng để tìm."],
        },
      },
      "fix-n-plus-one-include": {
        title: "Lấy bài học của 100 lộ trình",
        task: "Trang này hiện 100 lộ trình kèm bài học của chúng. Câu màu vàng nằm trong vòng lặp, nên cứ mỗi lộ trình lại có thêm một chuyến tới cơ sở dữ liệu.",
        how: "Kéo câu màu vàng ra khỏi vòng lặp, hoặc chạm vào ô bạn chọn.",
        legend: "Toa có hàng màu xanh là dữ liệu trang này cần. Ở câu gốc, mỗi vạch là một chuyến đi về.",
        outcomes: {
          start: ["Tàu đã chạy 101 chuyến.", "Chuyến đầu lấy 100 lộ trình, rồi thêm 100 chuyến để lấy bài học của từng lộ trình. Chuyến nào cũng mất thời gian đi và về."],
          "before-loop": ["Chỉ còn 2 chuyến, nhưng tàu phải chở 40.100 dòng.", "Câu này không lọc gì nên lấy về mọi bài học trong bảng. Trang chỉ cần 600 bài, phần còn lại vẫn phải chở về và chiếm bộ nhớ."],
          include: ["Tàu chỉ chạy một chuyến.", "Include bảo EF Core ghép hai bảng bằng JOIN, nên 100 lộ trình và 600 bài học của chúng về cùng một lượt."],
        },
      },
      "use-as-no-tracking": {
        title: "Tải thẻ chỉ để xem",
        task: "Trang này hiện 5.000 thẻ và không sửa thẻ nào. Vậy mà EF Core vẫn giữ thêm một bản sao của từng thẻ, để lát nữa dò xem bạn có sửa gì không.",
        how: "Kéo một mảnh vào ô nét đứt, hoặc chạm vào mảnh rồi chạm vào ô.",
        legend: "Mỗi toa là 250 thẻ. Hàng trên là thẻ bạn cần, hàng dưới là bản sao EF Core tự giữ.",
        outcomes: {
          start: ["Bộ nhớ phải giữ 10.000 bản ghi cho 5.000 thẻ.", "Một nửa là bản sao dùng để dò thay đổi. Trang chỉ đọc thì không bao giờ cần đến chúng."],
          "split-query@in-query": ["EF Core vẫn giữ đủ 5.000 bản sao.", "AsSplitQuery chỉ có tác dụng khi câu truy vấn có Include một danh sách. Câu này không có, nên không có gì thay đổi."],
          "save-changes@after-query": ["Trang còn chậm hơn lúc đầu.", "SaveChangesAsync đem 5.000 thẻ so với 5.000 bản sao, không thấy gì khác nên cũng không ghi gì."],
          "save-changes@in-query": ["Code không biên dịch được, nên tàu chưa rời ga.", "SaveChangesAsync là lệnh của db chứ không phải của câu truy vấn, nên bạn không nối nó vào giữa câu được."],
          "no-tracking@after-query": ["Code không biên dịch được, nên tàu chưa rời ga.", "Sau ToListAsync thì cards đã là một danh sách và bản sao cũng đã tạo xong. AsNoTracking phải nằm trong câu truy vấn, trước khi dữ liệu được tải."],
          "split-query@after-query": ["Code không biên dịch được, nên tàu chưa rời ga.", "Sau ToListAsync thì cards đã là một danh sách, không còn là câu truy vấn để tách ra nữa."],
          "no-tracking@in-query": ["Bộ nhớ chỉ còn giữ đúng 5.000 thẻ bạn cần.", "AsNoTracking báo trước cho EF Core rằng bạn chỉ đọc. PostgreSQL vẫn đọc chừng ấy dòng, phần nhẹ đi nằm ở ứng dụng. Nếu trang có sửa thẻ rồi lưu lại thì bạn đừng dùng cách này."],
        },
      },
      "sargable-date-range": {
        title: "Lọc lượt ôn của một ngày",
        task: "Bạn cần các lượt ôn trong ngày 31/12. Bảng đã có index xếp theo reviewed_at, nhưng câu lệnh lại bọc cột đó trong DATE(...). Hãy thay nó bằng một khoảng thời gian.",
        how: "Kéo hai cọc vàng tới hai đầu của ngày bạn cần. Bạn cũng có thể chạm vào một cọc rồi chạm vào mốc trên dải ngày.",
        legend: "Mỗi toa là một ngày, khoảng 1.200 lượt ôn. Dải bên dưới phóng to năm ngày cuối.",
        outcomes: {
          start: ["PostgreSQL đã đọc cả 60.000 dòng dù bảng có index.", "Index xếp theo reviewed_at chứ không theo DATE(reviewed_at). PostgreSQL phải tính DATE cho từng dòng rồi mới so sánh được."],
          empty: ["Tàu về không, chẳng có dòng nào.", "Cọc cuối phải nằm sau cọc đầu thì giữa hai cọc mới có dữ liệu."],
          "other-days": ["Tàu chạy nhanh, nhưng kết quả không có ngày 31/12.", "Index đã được dùng, chỉ là hai cọc đang đánh dấu những ngày khác. Hãy đặt cọc đầu ở lúc bắt đầu ngày 31/12."],
          "too-wide": ["Tàu chạy nhanh, nhưng chở về cả những ngày khác.", "Index đã được dùng rồi. Bạn chỉ cần kéo hai cọc sát vào hai đầu của ngày 31/12."],
          "one-day": ["Tàu đi thẳng tới đúng ngày 31/12.", "Cột đứng một mình nên PostgreSQL tra được trong index. Dấu < cùng với 0 giờ ngày hôm sau giúp bạn lấy đủ cả những lượt ôn sát nửa đêm."],
        },
      },
    },
  },
  en: {
    step: (now, all) => `Query ${now} of ${all}`,
    scene: "A rail yard seen from above. The train moves the way PostgreSQL fetches data",
    run: "Run the train",
    runAgain: "Run it again",
    skip: "Skip to the result",
    reset: "Back to the original",
    next: "Go to the next query",
    finish: "See your results",
    ready: "It is in place. Now run the train.",
    readyRange: "The query now follows your two posts. Run the train.",
    held: "You are holding this piece. Choose where it goes.",
    pickFirst: "Pick up a yellow piece first.",
    original: "Original query",
    runs: "Your runs",
    example: "The milliseconds are example numbers for comparison, not real measurements.",
    cannotRun: "did not run",
    columns: "Columns of the orders table",
    places: {
      id: "id",
      user_id: "user_id",
      created_at: "created_at",
      total: "total",
      include: "Join it to this query",
      "before-loop": "Load before the loop",
      "in-query": "Add it to the query",
      "after-query": "Add a line after it",
    },
    tried: {
      id: "Index on id",
      user_id: "Index on user_id",
      created_at: "Index on created_at",
      total: "Index on total",
      "before-loop": "Load all before the loop",
      include: "Joined with Include",
      "no-tracking@in-query": "AsNoTracking in the query",
      "no-tracking@after-query": "AsNoTracking on a new line",
      "split-query@in-query": "AsSplitQuery in the query",
      "split-query@after-query": "AsSplitQuery on a new line",
      "save-changes@in-query": "SaveChangesAsync in the query",
      "save-changes@after-query": "SaveChangesAsync on a new line",
    },
    pieces: { index: "index", items: "lesson query", "no-tracking": "AsNoTracking", "split-query": "AsSplitQuery", "save-changes": "SaveChangesAsync" },
    loopGone: "// The loop is no longer needed.",
    between: (from, to) => `From ${from} until ${to}`,
    start: "Start post",
    end: "End post",
    app: "Your app",
    results: "Cards fetched",
    copies: "Copies kept to spot changes",
    copiesGone: "No copies left",
    count: {
      "add-fk-index": (count) => `${count} rows read`,
      "fix-n-plus-one-include": (count, rows) => `${count} ${count === "1" ? "trip" : "trips"}, ${rows} rows`,
      "use-as-no-tracking": (count) => `${count} records held`,
      "sargable-date-range": (count) => `${count} rows read`,
    },
    done: "You fixed all four queries",
    allRight: "You got all four right on the first try.",
    review: (names) => `Worth another look: ${names}.`,
    levels: {
      "add-fk-index": {
        title: "Find one customer's orders",
        task: "Customer 42 has 18 orders, scattered among the 250,000 rows of the orders table. An index is like the index of a book: PostgreSQL can look things up quickly by whichever column you put it on.",
        how: "Drag the index onto a column, or tap the column you want.",
        legend: "Each wagon is 5,000 rows. An open wagon with green cargo holds orders from customer 42.",
        outcomes: {
          start: ["PostgreSQL opened all 250,000 rows to find 18 orders.", "It has no idea where customer 42's orders are, so it has to look at every row."],
          id: ["The train still stops at every wagon.", "The id column already has the primary key index. This query searches by user_id, so an index on id cannot help."],
          created_at: ["The train still stops at every wagon.", "This index sorts orders by creation date, but the query asks about user_id. PostgreSQL still cannot tell where customer 42's orders are."],
          total: ["The train still stops at every wagon.", "This index sorts orders by amount, but the query asks about user_id. PostgreSQL still cannot tell where customer 42's orders are."],
          user_id: ["The train goes straight to customer 42's 18 orders.", "The index is sorted by user_id, so one lookup tells PostgreSQL where each order is. The cost is that every new order must also be written to the index, so only index columns you often search by."],
        },
      },
      "fix-n-plus-one-include": {
        title: "Load the lessons of 100 roadmaps",
        task: "This page shows 100 roadmaps with their lessons. The yellow query sits inside the loop, so every roadmap costs one more trip to the database.",
        how: "Drag the yellow query out of the loop, or tap the slot you want.",
        legend: "Green cargo is the data this page needs. In the original query, each line is one round trip.",
        outcomes: {
          start: ["The train made 101 trips.", "The first trip fetched 100 roadmaps, then 100 more fetched the lessons of each one. Every trip takes time to go there and back."],
          "before-loop": ["Only 2 trips now, but the train hauled 40,100 rows.", "This query has no filter, so it fetched every lesson in the table. The page needs 600 of them. The rest still had to be hauled and kept in memory."],
          include: ["The train made a single trip.", "Include tells EF Core to combine the two tables with a JOIN, so 100 roadmaps and their 600 lessons arrive together."],
        },
      },
      "use-as-no-tracking": {
        title: "Load cards just to show them",
        task: "This page shows 5,000 cards and never edits them. EF Core still keeps an extra copy of each card, so it can check later whether you changed anything.",
        how: "Drag a piece into a dashed slot, or tap the piece and then the slot.",
        legend: "Each wagon is 250 cards. The top rows are the cards you need, the bottom rows are copies EF Core keeps.",
        outcomes: {
          start: ["Memory holds 10,000 records for 5,000 cards.", "Half of them are copies used to spot changes. A page that only reads never needs them."],
          "split-query@in-query": ["EF Core still keeps all 5,000 copies.", "AsSplitQuery only matters when a query uses Include on a list. This one does not, so nothing changes."],
          "save-changes@after-query": ["The page is even slower than before.", "SaveChangesAsync compares 5,000 cards with 5,000 copies, finds no difference and writes nothing."],
          "save-changes@in-query": ["The code does not compile, so the train never left.", "SaveChangesAsync belongs to db, not to a query, so you cannot chain it in the middle."],
          "no-tracking@after-query": ["The code does not compile, so the train never left.", "After ToListAsync, cards is already a list and the copies already exist. AsNoTracking has to be part of the query, before the data is loaded."],
          "split-query@after-query": ["The code does not compile, so the train never left.", "After ToListAsync, cards is already a list. There is no query left to split."],
          "no-tracking@in-query": ["Memory holds only the 5,000 cards you need.", "AsNoTracking tells EF Core up front that you are only reading. PostgreSQL still reads the same rows; the saving is inside your app. If the page edits cards and saves them, do not use it."],
        },
      },
      "sargable-date-range": {
        title: "Filter reviews from one day",
        task: "You need the reviews from 31 December. The table already has an index sorted by reviewed_at, but the query wraps that column in DATE(...). Replace it with a time range.",
        how: "Drag the two yellow posts to the two ends of the day you need. You can also tap a post, then tap a point on the strip.",
        legend: "Each wagon is one day, about 1,200 reviews. The strip below zooms in on the last five days.",
        outcomes: {
          start: ["PostgreSQL read all 60,000 rows even though there is an index.", "The index is sorted by reviewed_at, not by DATE(reviewed_at). PostgreSQL has to work out DATE for every row before it can compare."],
          empty: ["The train came back empty.", "The end post has to be after the start post for anything to lie between them."],
          "other-days": ["The train was fast, but 31 December is missing.", "The index was used, but your posts mark other days. Put the start post where 31 December begins."],
          "too-wide": ["The train was fast, but it brought back other days too.", "The index is already being used. Just move the posts in to the two ends of 31 December."],
          "one-day": ["The train goes straight to 31 December.", "The column stands alone, so PostgreSQL can look it up in the index. Using < with midnight of the next day keeps every review up to the last moment."],
        },
      },
    },
  },
};
