/** Hình của bốn mục ở thanh dưới trên điện thoại và của nút đăng xuất. Chữ bên cạnh đã nói đủ nên trình đọc màn hình bỏ qua. */
const SHAPES = {
  dashboard: "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14",
  roadmaps: "M6 15V8a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v7a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2M6 10h12M9.5 13.7h.01M14.5 13.7h.01M8 17l-2 4M16 17l2 4",
  review: "M5 7h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2M8 4h11a2 2 0 0 1 2 2v9M7.5 12.5h6M7.5 16h4",
  notes: "M7 3h11v18H7zM4 7h4M4 12h4M4 17h4M11 8h4M11 12h4",
  "error-logs": "M12 4 3 20h18zM12 10v5M12 17.5h.01",
  logout: "M14 4H6v16h8M10 12h11M17 8l4 4-4 4",
} as const;

export function NavIcon({ page }: { page: keyof typeof SHAPES }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={SHAPES[page]} />
    </svg>
  );
}
