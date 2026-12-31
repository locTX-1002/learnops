export const USER_PROFILE_EVENT = "learnops:user-profile";
const STORAGE_KEY = "learnops:user-display-name";

/** Lấy ký tự đầu tiên để vẽ avatar chữ tròn giống trang Hồ sơ. */
export function pickAvatarInitial(name: string | null | undefined, locale: string): string | null {
  if (!name) return null;
  const trimmed = name.trim();
  if (!trimmed) return null;
  const first = [...trimmed][0];
  return first ? first.toLocaleUpperCase(locale) : null;
}

export function readCachedDisplayName(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.sessionStorage.getItem(STORAGE_KEY);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export function clearCachedDisplayName(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Silent fallback when storage is unavailable (private browsing / sandbox).
  }
  window.dispatchEvent(new CustomEvent<null>(USER_PROFILE_EVENT, { detail: null }));
}

export function emitUserDisplayName(displayName: string): void {
  if (typeof window === "undefined") return;
  const trimmed = displayName.trim();
  if (!trimmed) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage quota / privacy errors; event still updates mounted header.
  }
  window.dispatchEvent(new CustomEvent<string>(USER_PROFILE_EVENT, { detail: trimmed }));
}
