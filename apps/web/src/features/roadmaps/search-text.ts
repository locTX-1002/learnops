/** Bỏ dấu và viết thường, để gõ "tieng nhat" vẫn ra "Tiếng Nhật". */
export function plainText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();
}
