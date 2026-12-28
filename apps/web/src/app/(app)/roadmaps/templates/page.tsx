import { redirect } from "next/navigation";

/** Sân ga nằm trong trang Khóa học (FR-18). Giữ địa chỉ cũ cho ai đã lưu lại. */
export default function TemplatesPage() {
  redirect("/roadmaps");
}
