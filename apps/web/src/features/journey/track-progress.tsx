/** Đường ray thu gọn cho danh sách. Con số nằm ngay bên cạnh nên trình đọc màn hình bỏ qua hình này. */
export function TrackProgress({ percent, color }: { percent: number; color: number }) {
  // Tàu nằm trọn trên ray ở mọi mức: 0% đuôi chạm đầu ray, 100% mũi chạm cuối ray.
  const at = `${percent}%`;
  const nudge = `translate(${88 * (1 - percent / 100)})`;
  return (
    <div className="track-progress" data-color={color} aria-hidden="true">
      <svg width="100%" height="44">
        <line className="track-ties" x1="0" x2="100%" y1="34" y2="34" />
        <line className="track-rail" x1="0" x2="100%" y1="34" y2="34" />
        <line className="track-done" x1="0" x2={at} y1="34" y2="34" />
        <svg x={at} overflow="visible">
          <g transform={nudge}>
            <path className="track-train" d="M-88 12h70c9 0 15 6 18 17h-88z" />
            <path className="track-window" d="M-80 16h10v6h-10zm15 0h10v6h-10zm15 0h10v6h-10zm15 0h10v6h-10zm17 0c5 0 8 2 10 6h-10z" />
          </g>
        </svg>
      </svg>
    </div>
  );
}
