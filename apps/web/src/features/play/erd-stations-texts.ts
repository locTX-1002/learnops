import type { Locale } from "@/i18n";
import type { DeleteAction, ErdOutcomeCode, ErdQuestionKey, StageIndex } from "./erd-stations-rules";

export interface StageText {
  badge: string;
  title: string;
  task: string;
  idleHint: string;
}

export interface ErdTexts {
  sceneLabel: string;
  stages: Record<StageIndex, StageText>;
  questions: Record<ErdQuestionKey, string>;
  outcomes: Record<ErdOutcomeCode, string>;
  deleteStops: Record<DeleteAction, { code: string; label: string; short: string }>;
  carOrder7: string;
  carOrder8: string;
  carLoan12: string;
  dropZoneLabel: string;
  dockLabel: string;
  deleteTargetNote: string;
  nullBadge: string;
  deletedBadge: string;
  leverTitle: string;
  leverHint: string;
  keyboardToggle: string;
  keyboardHintPorts: string;
  keyboardHintStage2: string;
  keyboardHintStage3: string;
  keyboardStepFrom: string;
  keyboardStepTo: (from: string) => string;
  keyboardCancel: string;
  keyboardPlaceJunction: string;
  keyboardTryDirect: string;
  nextStage: string;
  seeResults: string;
  endTitle: string;
  endAllRight: string;
  endReview: (items: string) => string;
  noHintTag: string;
  dragHint: string;
}

export const ERD_TEXTS: Record<Locale, ErdTexts> = {
  vi: {
    sceneLabel: "Sân ga nối bảng ERD bằng đường ray khóa ngoại",
    stages: {
      0: {
        badge: "Chặng 1/4",
        title: "Nối đơn hàng về đúng người đặt",
        task: "Kéo đường ray từ cột orders.user_id thả vào users.id để toa Đơn #7 về đúng ga.",
        idleHint: "Nhấn giữ chấm tròn bên cạnh cột orders.user_id rồi kéo sang chấm tròn ở users.id.",
      },
      1: {
        badge: "Chặng 2/4",
        title: "Tách quan hệ nhiều - nhiều",
        task: "Một đơn có nhiều sản phẩm, một sản phẩm nằm trong nhiều đơn. Kéo ga order_items vào giữa hai ga để ray thông.",
        idleHint: "Thử nối thẳng orders tới products để xem toa dồn cục, rồi kéo order_items vào khung giữa.",
      },
      2: {
        badge: "Chặng 3/4",
        title: "Chọn cách xử lý khi xóa người dùng",
        task: "Cửa hàng cần giữ lịch sử đơn hàng và biết ai đã đặt. Gạt cần chọn chính sách xóa cho Lan (id=3).",
        idleHint: "Kéo tay gạt hoặc bấm trực tiếp vào một trong ba nấc: Chặn xóa, Xóa theo, Để trống.",
      },
      3: {
        badge: "Chặng 4/4",
        title: "Tự nhớ: app quản lý thư viện",
        task: "Không còn gợi ý. Nối đủ hai khóa ngoại của bảng loans tới đúng hai bảng còn lại.",
        idleHint: "Kéo từng đường ray từ các cột khóa ngoại của loans sang readers và books.",
      },
    },
    questions: {
      "fk-many-side": "Đặt khóa ngoại ở phía nhiều",
      "many-to-many-junction": "Dùng bảng giữa cho nhiều - nhiều",
      "on-delete-policy": "Chọn chính sách ON DELETE giữ lịch sử",
      "library-recall": "Tự nhớ: nối bảng thư viện",
    },
    outcomes: {
      "fk-ok": "Chuẩn rồi! Khóa ngoại orders.user_id trỏ về users.id nên toa Đơn #7 về đúng ga.",
      "fk-reverse": "Một ô chỉ chứa được một đơn. Khóa ngoại phải nằm ở phía nhiều.",
      "fk-wrong-table": "Toa Đơn #7 cần về người đặt ở ga users, chưa phải ga products.",
      "fk-wrong-column": "Bạn đang nối từ khóa chính orders.id. Hãy kéo từ cột khóa ngoại orders.user_id sang users.id.",
      "junction-jam": "Nối thẳng orders với products làm toa dồn cục vì một ô không chứa được danh sách sản phẩm. Bạn kéo ga order_items vào giữa nhé.",
      "junction-ok": "Thông rồi! Ga order_items đứng giữa nhận hai khóa ngoại order_id và product_id nên mỗi đơn chứa bao nhiêu sản phẩm cũng gọn.",
      "delete-restrict-ok": "Chính xác! Chặn xóa (RESTRICT) giữ nguyên người dùng Lan cùng hai đơn #7 và #8 để không mất lịch sử đặt hàng.",
      "delete-cascade-warn": "Xóa theo (CASCADE) đã xóa luôn hai đơn #7 và #8. Cách này làm mất lịch sử đơn hàng của cửa hàng.",
      "delete-set-null-warn": "Để trống (SET NULL) giữ được đơn nhưng xóa mất dấu người đặt (user_id = NULL). Bạn gạt sang Chặn xóa nhé.",
      "recall-reader-ok": "Đã nối xong phía bạn đọc (loans.reader_id tới readers.id). Còn một khóa ngoại nữa!",
      "recall-book-ok": "Đã nối xong phía sách (loans.book_id tới books.id). Còn một khóa ngoại nữa!",
      "recall-all-ok": "Xong cả ba ga! Bạn tự nối đúng cả hai khóa ngoại của phiếu mượn rồi.",
      "recall-reverse": "Một ô chỉ chứa được một phiếu mượn. Khóa ngoại phải nằm ở phía nhiều (bảng loans).",
      "recall-direct-jam": "Bạn đọc và sách là quan hệ nhiều - nhiều, nối thẳng sẽ dồn cục. Hãy nối qua bảng ở giữa là loans.",
      "recall-wrong-target": "Đường ray này chưa trỏ đúng cặp khóa ngoại và khóa chính. Bạn kiểm tra lại tên cột nhé.",
      "recall-already-connected": "Đường ray này đã nối rồi. Bạn nối khóa ngoại còn lại nhé.",
      "same-station": "Bạn vừa thả vào cùng một ga. Kéo sang ga khác để tạo đường ray nhé.",
    },
    deleteStops: {
      restrict: { code: "RESTRICT", label: "Chặn xóa (RESTRICT)", short: "Chặn xóa" },
      cascade: { code: "CASCADE", label: "Xóa theo (CASCADE)", short: "Xóa theo" },
      "set-null": { code: "SET NULL", label: "Để trống (SET NULL)", short: "Để trống" },
    },
    carOrder7: "Đơn #7",
    carOrder8: "Đơn #8",
    carLoan12: "Phiếu #12",
    dropZoneLabel: "Thả ga trung gian vào đây",
    dockLabel: "Kéo ga order_items lên giữa",
    deleteTargetNote: "Thử xóa Lan (id=3)",
    nullBadge: "user_id = NULL",
    deletedBadge: "ĐÃ XÓA",
    leverTitle: "Cần gạt ON DELETE",
    leverHint: "Chính sách xóa dòng cha",
    keyboardToggle: "Chơi bằng bàn phím",
    keyboardHintPorts: "Chọn cột bắt đầu, sau đó chọn cột đích để nối đường ray.",
    keyboardHintStage2: "Dùng các nút dưới đây để đặt ga trung gian hoặc thử nối thẳng.",
    keyboardHintStage3: "Dùng các nút dưới đây hoặc phím mũi tên trái/phải để gạt cần ON DELETE.",
    keyboardStepFrom: "Bước 1: chọn cột bắt đầu",
    keyboardStepTo: (from) => `Bước 2: nối từ ${from} tới cột nào?`,
    keyboardCancel: "Hủy chọn",
    keyboardPlaceJunction: "Đặt ga order_items vào giữa",
    keyboardTryDirect: "Thử nối thẳng orders tới products",
    nextStage: "Chặng tiếp theo",
    seeResults: "Xem kết quả",
    endTitle: "Bạn đã nối xong mạng đường ray ERD",
    endAllRight: "Chặng nào bạn cũng nối đúng ngay lần đầu.",
    endReview: (items) => `Bạn nên xem lại: ${items}.`,
    noHintTag: "Tự nhớ",
    dragHint: "Kéo",
  },
  en: {
    sceneLabel: "Station yard for connecting ERD tables with foreign key rails",
    stages: {
      0: {
        badge: "Stage 1/4",
        title: "Connect orders to the buyer",
        task: "Drag a rail from orders.user_id to users.id so car Order #7 reaches the right station.",
        idleHint: "Hold the dot next to orders.user_id and drag it to the dot next to users.id.",
      },
      1: {
        badge: "Stage 2/4",
        title: "Split a many-to-many link",
        task: "An order holds many products, and a product sits in many orders. Drag order_items between them to clear the line.",
        idleHint: "Try linking orders straight to products to see cars pile up, then drag order_items into the middle zone.",
      },
      2: {
        badge: "Stage 3/4",
        title: "Pick what happens when a user is deleted",
        task: "The shop must keep order history and know who placed each order. Throw the switch for deleting Lan (id=3).",
        idleHint: "Drag the lever or click one of the three stops: Restrict, Cascade, or Set Null.",
      },
      3: {
        badge: "Stage 4/4",
        title: "Recall: library app",
        task: "No hints left. Connect both foreign keys on loans to the right tables.",
        idleHint: "Drag each rail from the foreign key columns on loans to readers and books.",
      },
    },
    questions: {
      "fk-many-side": "Place foreign key on the many side",
      "many-to-many-junction": "Use a junction table for many-to-many",
      "on-delete-policy": "Pick ON DELETE rule to keep history",
      "library-recall": "Recall: wire the library tables",
    },
    outcomes: {
      "fk-ok": "Right! orders.user_id points to users.id, so Order #7 glides straight to its buyer.",
      "fk-reverse": "One cell can only hold one order. The foreign key belongs on the many side.",
      "fk-wrong-table": "Order #7 belongs to the user at users, not products.",
      "fk-wrong-column": "You dragged from primary key orders.id. Drag from foreign key orders.user_id to users.id.",
      "junction-jam": "Linking orders directly to products jams the cars because one cell cannot hold a product list. Drag order_items into the middle.",
      "junction-ok": "Clear track! order_items sits in the middle holding order_id and product_id, so orders can carry any number of products.",
      "delete-restrict-ok": "Exact! RESTRICT keeps Lan along with orders #7 and #8 so order history stays intact.",
      "delete-cascade-warn": "CASCADE deleted both orders #7 and #8 too. That wipes out the shop's order history.",
      "delete-set-null-warn": "SET NULL keeps the orders but erases who placed them (user_id = NULL). Switch to RESTRICT.",
      "recall-reader-ok": "Connected the reader side (loans.reader_id to readers.id). One more foreign key to go!",
      "recall-book-ok": "Connected the book side (loans.book_id to books.id). One more foreign key to go!",
      "recall-all-ok": "All three stations wired! You connected both foreign keys on loans without hints.",
      "recall-reverse": "One cell can only hold one loan. The foreign key belongs on the many side (loans).",
      "recall-direct-jam": "Readers and books are many-to-many, so a direct rail jams. Wire both through loans in the middle.",
      "recall-wrong-target": "That rail does not match the right foreign key and primary key pair. Check the column names.",
      "recall-already-connected": "That rail is already in place. Connect the remaining foreign key.",
      "same-station": "You dropped on the same station. Drag to another station to build a rail.",
    },
    deleteStops: {
      restrict: { code: "RESTRICT", label: "Block delete (RESTRICT)", short: "Restrict" },
      cascade: { code: "CASCADE", label: "Delete children (CASCADE)", short: "Cascade" },
      "set-null": { code: "SET NULL", label: "Clear link (SET NULL)", short: "Set null" },
    },
    carOrder7: "Order #7",
    carOrder8: "Order #8",
    carLoan12: "Loan #12",
    dropZoneLabel: "Drop junction station here",
    dockLabel: "Drag order_items to center",
    deleteTargetNote: "Try deleting Lan (id=3)",
    nullBadge: "user_id = NULL",
    deletedBadge: "DELETED",
    leverTitle: "ON DELETE switch",
    leverHint: "Parent delete policy",
    keyboardToggle: "Play with keyboard",
    keyboardHintPorts: "Pick a starting column, then pick a target column to lay a rail.",
    keyboardHintStage2: "Use the buttons below to place the junction station or test a direct link.",
    keyboardHintStage3: "Use the buttons below or left/right arrow keys to flip the ON DELETE lever.",
    keyboardStepFrom: "Step 1: pick starting column",
    keyboardStepTo: (from) => `Step 2: connect ${from} to which column?`,
    keyboardCancel: "Cancel",
    keyboardPlaceJunction: "Place order_items in the middle",
    keyboardTryDirect: "Try linking orders straight to products",
    nextStage: "Next stage",
    seeResults: "See results",
    endTitle: "You wired the full ERD rail yard",
    endAllRight: "You got every stage right the first time.",
    endReview: (items) => `Worth another look: ${items}.`,
    noHintTag: "Recall",
    dragHint: "Drag",
  },
};
