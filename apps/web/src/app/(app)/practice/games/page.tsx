import { redirect } from "next/navigation";

/** Sảnh trò chơi cũ đã gộp vào trang Luyện tập; giữ đường dẫn cho link đã lưu. */
export default function GamesPage() {
  redirect("/practice");
}
