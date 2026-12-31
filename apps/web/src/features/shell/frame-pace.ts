/** Khoảng cách giữa hai khung vượt mức này thì máy đang đuối. */
const SLOW_MS = 45;
/** Vài khung đầu chậm vì dựng cảnh là bình thường, nên phải chậm liền nhau mới tính. */
const SLOW_IN_A_ROW = 4;
const SHARPNESS = [1, 0.6, 0.4] as const;
const LONGEST_REST_MS = 160;

/**
 * Giữ cảnh 3D không chiếm hết máy yếu: vẽ chậm nhiều khung liền thì giảm độ nét,
 * rồi nghỉ giữa hai khung để bấm nút và chuyển trang vẫn được xử lý ngay.
 */
export function createFramePace() {
  let level = 0;
  let slowRun = 0;
  let rest = 0;
  return {
    /** Nhân với độ nét của màn hình. */
    get sharpness(): number {
      return SHARPNESS[level]!;
    },
    /** Số mili giây nên nghỉ trước khung kế tiếp. Máy khỏe thì bằng 0. */
    get rest() {
      return rest;
    },
    /** Báo thời gian của khung vừa xong, không tính lúc nghỉ. Trả về true khi độ nét vừa đổi. */
    measure(frameMs: number): boolean {
      slowRun = frameMs > SLOW_MS ? slowRun + 1 : 0;
      if (level > 0) rest = Math.min(LONGEST_REST_MS, Math.max(16, frameMs));
      if (slowRun < SLOW_IN_A_ROW || level === SHARPNESS.length - 1) return false;
      level += 1;
      slowRun = 0;
      rest = Math.min(LONGEST_REST_MS, frameMs);
      return true;
    },
  };
}
