export const USER_PROFILE_EVENT = "learnops:user-profile";
// Kept strictly in memory (never written to web storage) so display names are not persisted in clear text.
let cachedDisplayName: string | null = null;

/** Lấy ký tự đầu tiên để vẽ avatar chữ tròn giống trang Hồ sơ. */
export function pickAvatarInitial(name: string | null | undefined, locale: string): string | null {
  if (!name) return null;
  const trimmed = name.trim();
  if (!trimmed) return null;
  const first = [...trimmed][0];
  return first ? first.toLocaleUpperCase(locale) : null;
}

export function readCachedDisplayName(): string | null {
  return cachedDisplayName;
}

export function clearCachedDisplayName(): void {
  cachedDisplayName = null;
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<null>(USER_PROFILE_EVENT, { detail: null }));
}

export function emitUserDisplayName(displayName: string): void {
  const trimmed = displayName.trim();
  if (!trimmed) return;
  cachedDisplayName = trimmed;
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<string>(USER_PROFILE_EVENT, { detail: trimmed }));
}
