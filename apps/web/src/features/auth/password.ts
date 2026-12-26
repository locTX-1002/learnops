export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_DISPLAY_NAME_LENGTH = 50;
const FEW_DISTINCT = 5;

export type PasswordRuleId = "length" | "case" | "digit" | "symbol";
export type MissingPart = "length" | "upper" | "lower" | "digit" | "symbol";
export type PasswordLevel = 0 | 1 | 2 | 3 | 4;

/** Chỉ độ dài là bắt buộc (BR-01); ba ý còn lại là gợi ý, thiếu vẫn lưu được. */
export const PASSWORD_RULES: readonly { id: PasswordRuleId; required: boolean }[] = [
  { id: "length", required: true },
  { id: "case", required: false },
  { id: "digit", required: false },
  { id: "symbol", required: false },
];

const has = {
  upper: (value: string) => /\p{Lu}/u.test(value),
  lower: (value: string) => /\p{Ll}/u.test(value),
  digit: (value: string) => /\d/.test(value),
  symbol: (value: string) => /[^\p{L}\d]/u.test(value),
};

export function meetsRule(id: PasswordRuleId, value: string): boolean {
  switch (id) {
    case "length":
      return value.length >= MIN_PASSWORD_LENGTH;
    case "case":
      return has.upper(value) && has.lower(value);
    default:
      return has[id](value);
  }
}

/** Độ dài nặng hơn loại ký tự: một câu dài toàn chữ thường vẫn lên được mức Khá. */
export function passwordLevel(value: string): PasswordLevel {
  if (!value) return 0;
  if (value.length < MIN_PASSWORD_LENGTH || isRepetitive(value)) return 1;
  const kinds = Object.values(has).filter((test) => test(value)).length;
  const lengths = [12, 16, 20].filter((length) => value.length >= length).length;
  const score = kinds + lengths;
  return score <= 2 ? 2 : score <= 4 ? 3 : 4;
}

export function isRepetitive(value: string): boolean {
  return new Set(value).size < FEW_DISTINCT;
}

/** Các gợi ý còn thiếu, nêu đúng phần thiếu chứ không nêu cả quy tắc. */
export function missingSuggestions(value: string): MissingPart[] {
  const missing: MissingPart[] = [];
  if (!has.upper(value)) missing.push("upper");
  if (!has.lower(value)) missing.push("lower");
  if (!has.digit(value)) missing.push("digit");
  if (!has.symbol(value)) missing.push("symbol");
  return missing;
}

export type RepeatCheck =
  | { state: "empty" | "same" }
  | { state: "remaining" | "extra"; count: number }
  | { state: "differs"; position: number };

/** So ô nhập lại với mật khẩu, chỉ ra ký tự đầu tiên bị lệch. */
export function compareRepeat(password: string, repeat: string): RepeatCheck {
  if (!repeat) return { state: "empty" };
  if (repeat === password) return { state: "same" };
  let same = 0;
  while (same < repeat.length && repeat[same] === password[same]) same++;
  if (same === repeat.length) return { state: "remaining", count: password.length - repeat.length };
  if (same === password.length) return { state: "extra", count: repeat.length - password.length };
  return { state: "differs", position: same + 1 };
}
