import "server-only";

export type BffLanguage = "vi" | "en";

export type BffErrorCode =
  | "validation_failed"
  | "origin_rejected"
  | "payload_too_large"
  | "not_found"
  | "unauthenticated"
  | "api_unavailable";

interface LocalizedText {
  title: string;
  detail: string;
}

const MESSAGES: Record<BffErrorCode, Record<BffLanguage, LocalizedText>> = {
  validation_failed: {
    vi: {
      title: "Dữ liệu không hợp lệ",
      detail: "Kiểm tra lại thông tin đã nhập rồi thử lại.",
    },
    en: {
      title: "Invalid data",
      detail: "Check the information you entered and try again.",
    },
  },
  origin_rejected: {
    vi: {
      title: "Nguồn yêu cầu không hợp lệ",
      detail: "Yêu cầu không xuất phát từ trang LearnOps hợp lệ.",
    },
    en: {
      title: "Invalid request origin",
      detail: "The request did not come from an allowed LearnOps origin.",
    },
  },
  payload_too_large: {
    vi: {
      title: "Nội dung quá lớn",
      detail: "Rút gọn nội dung rồi thử lại.",
    },
    en: {
      title: "Content is too large",
      detail: "Shorten the content and try again.",
    },
  },
  not_found: {
    vi: { title: "Không tìm thấy", detail: "Đường dẫn không có hoặc đã bị xóa." },
    en: { title: "Not found", detail: "This address does not exist or was deleted." },
  },
  unauthenticated: {
    vi: { title: "Phiên đã hết hạn", detail: "Đăng nhập lại để tiếp tục." },
    en: { title: "Session expired", detail: "Sign in again to continue." },
  },
  api_unavailable: {
    vi: {
      title: "Dịch vụ tạm thời gián đoạn",
      detail: "Không thể kết nối tới máy chủ lúc này. Vui lòng thử lại sau.",
    },
    en: {
      title: "Service temporarily unavailable",
      detail: "Unable to reach the server right now. Please try again later.",
    },
  },
};

export function resolveAcceptLanguage(header: string | null | undefined): BffLanguage {
  if (!header) {
    return "vi";
  }

  let bestLang: BffLanguage | null = null;
  let bestWeight = -1;

  for (const part of header.split(",")) {
    const [rawTag, ...params] = part.trim().split(";");
    const primary = rawTag?.trim().toLowerCase().split("-")[0];
    if (primary !== "vi" && primary !== "en") {
      continue;
    }

    let weight = 1;
    let invalidWeight = false;
    for (const param of params) {
      const [key, value] = param.trim().split("=");
      if (key?.trim().toLowerCase() === "q") {
        const parsed = Number.parseFloat(value?.trim() ?? "");
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
          invalidWeight = true;
          break;
        }
        weight = parsed;
      }
    }

    if (invalidWeight || weight <= 0) {
      continue;
    }
    if (weight > bestWeight) {
      bestWeight = weight;
      bestLang = primary;
    }
  }

  return bestLang ?? "vi";
}

export function getBffErrorMessage(code: BffErrorCode, language: BffLanguage): LocalizedText {
  return MESSAGES[code][language];
}
