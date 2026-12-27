import type { ApiResult } from "@/features/api/api-client";
import type { Problem } from "@/features/auth/auth-client";

export const SAVE_AFTER_MS = 2_000;
const RETRY_FIRST_MS = 5_000;
const RETRY_MAX_MS = 60_000;

export interface Versioned<T> {
  content: T;
  version: number;
}

export type SaveOutcome<T> =
  /** correct: máy chủ lưu khác bản gửi (ví dụ bỏ liên kết tới mục đã xóa), áp cả lên chữ gõ sau đó. */
  | { kind: "saved"; version: number; correct?: (content: T) => T }
  /** server là null khi máy chủ không gửi kèm bản đang có. */
  | { kind: "conflict"; server: Versioned<T> | null }
  | { kind: "retry"; problem: Problem; afterMs?: number }
  | { kind: "rejected"; problem: Problem }
  | { kind: "gone" };

/** Mất mạng, máy chủ đang ngủ hay trang lạ đều coi như mất mạng: giữ nháp và thử lại (BR-43). */
export function failedOutcome(
  result: Extract<ApiResult<unknown>, { ok: false }>,
): Exclude<SaveOutcome<never>, { kind: "saved" | "conflict" }> {
  const { problem } = result;
  if (problem.status === 404) return { kind: "gone" };
  const refused = problem.status >= 400 && problem.status < 500 && ![401, 408, 429].includes(problem.status);
  if (refused) return { kind: "rejected", problem };
  return { kind: "retry", problem, afterMs: problem.retryAfterSeconds && problem.retryAfterSeconds * 1000 };
}

export type SaveStatus = "saved" | "unsaved" | "saving" | "retrying" | "conflict" | "rejected" | "gone";

export interface AutosaveState<T> {
  content: T;
  status: SaveStatus;
  server: Versioned<T> | null;
  problem: Problem | null;
}

export interface AutosaveOptions<T> {
  content: T;
  /** Phiên bản máy chủ mà content dựa vào. */
  version: number;
  /** Bản máy chủ đang có, null khi chưa đọc được. */
  saved: T | null;
  status?: "conflict" | "gone";
  server?: Versioned<T>;
  same: (a: T, b: T) => boolean;
  /** Đủ phần bắt buộc để gửi chưa. Chưa đủ thì chỉ giữ nháp trong trình duyệt. */
  ready?: (content: T) => boolean;
  send: (content: T, version: number, overwrite: boolean) => Promise<SaveOutcome<T>>;
  keepDraft: (content: T, version: number) => void;
  dropDraft: () => void;
}

/** Tự lưu một bản ghi: ngừng gõ 2 giây thì gửi, mỗi lúc một lần gửi, hỏng thì giữ nháp và thử lại (FR-05). */
export class Autosave<T> {
  private state: AutosaveState<T>;
  private version: number;
  private saved: T | null;
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<void> | null = null;
  private retryMs = RETRY_FIRST_MS;
  private active = false;
  private stopped = false;

  constructor(private readonly options: AutosaveOptions<T>) {
    this.version = options.version;
    this.saved = options.saved;
    this.state = {
      content: options.content,
      status: options.status ?? "saved",
      server: options.server ?? null,
      problem: null,
    };
    if (!options.status && this.isDirty()) this.state.status = "unsaved";
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getState = () => this.state;

  get hasUnsaved() {
    return this.state.status !== "saved" && !this.stopped;
  }

  /** Bắt đầu lúc màn hình hiện. Có nháp mở lại thì gửi luôn, không chờ gõ thêm. */
  start() {
    this.active = true;
    if (this.state.status === "unsaved" || this.state.status === "retrying") this.schedule(0);
  }

  edit(change: Partial<T>) {
    this.set({ content: { ...this.state.content, ...change } });
    if (!this.sending && this.state.status !== "conflict" && this.state.status !== "gone" && !this.isDirty()) {
      clearTimeout(this.timer);
      this.set({ status: "saved", problem: null });
      this.options.dropDraft();
      return;
    }
    this.options.keepDraft(this.state.content, this.version);
    if (this.isBlocked()) return;
    if (!this.sending) this.set({ status: this.state.status === "retrying" ? "retrying" : "unsaved", problem: null });
    this.schedule(SAVE_AFTER_MS);
  }

  /** Lưu ngay phần còn lại. Trả về false khi vẫn còn chữ chưa lên máy chủ. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.sending) await this.sending;
    while (this.isDirty() && this.canSend() && !this.stopped) {
      clearTimeout(this.timer);
      await this.save();
      if (this.state.status !== "saved" && this.state.status !== "unsaved") break;
    }
    return !this.hasUnsaved;
  }

  /** Rời màn hình: lưu nốt, hỏng thì nháp còn trong trình duyệt và không hẹn thử lại ở đây nữa. */
  async leave() {
    this.active = false;
    await this.flush();
    clearTimeout(this.timer);
  }

  /** Bỏ hẳn, không lưu gì thêm. Dùng khi bản ghi đã xóa hoặc đang đăng xuất. */
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** Có mạng lại thì thử ngay, không chờ hết giờ hẹn. */
  wake() {
    if (this.state.status === "retrying") this.schedule(0);
  }

  async keepMine() {
    const { server } = this.state;
    if (this.state.status !== "conflict" || !server) return;
    await this.save(server.version);
  }

  /** Bỏ phần đang gõ và dùng bản máy chủ, là bản kèm trong lần báo xung đột hoặc bản vừa tải lại. */
  useServer(server = this.state.server) {
    if (!server) return;
    this.version = server.version;
    this.saved = server.content;
    this.options.dropDraft();
    this.set({ content: server.content, status: "saved", server: null, problem: null });
  }

  private isDirty() {
    return this.saved === null || !this.options.same(this.state.content, this.saved);
  }

  private isBlocked() {
    return this.state.status === "conflict" || this.state.status === "gone";
  }

  private canSend() {
    return !this.isBlocked() && (this.options.ready?.(this.state.content) ?? true);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    if (this.active && !this.stopped) {
      this.timer = setTimeout(() => {
        if (this.canSend()) void this.save();
      }, ms);
    }
  }

  /** overwriteVersion là phiên bản máy chủ mà người dùng đã xem và chọn ghi đè. */
  private save(overwriteVersion?: number): Promise<void> {
    // Đang gửi thì lần gửi đó xong sẽ tự hẹn lượt sau, vì chữ mới cần số phiên bản mới.
    this.sending ??= this.sendOnce(overwriteVersion).finally(() => {
      this.sending = null;
    });
    return this.sending;
  }

  private async sendOnce(overwriteVersion?: number) {
    const overwrite = overwriteVersion !== undefined;
    const sent = this.state.content;
    // Giữ hai bản trên màn hình tới khi ghi đè xong, lỡ hỏng thì người dùng vẫn chọn lại được.
    const { server } = this.state;
    this.set({ status: "saving", problem: null });
    const outcome = await this.options.send(sent, overwriteVersion ?? this.version, overwrite);
    if (this.stopped) return;
    if (outcome.kind !== "retry") this.retryMs = RETRY_FIRST_MS;
    if (overwrite && "problem" in outcome) return this.set({ status: "conflict", server, problem: outcome.problem });
    switch (outcome.kind) {
      case "saved": {
        const correct = outcome.correct ?? ((content: T) => content);
        this.version = outcome.version;
        this.saved = correct(sent);
        this.set({ content: correct(this.state.content), server: null, status: "saved" });
        if (!this.isDirty()) return this.options.dropDraft();
        this.options.keepDraft(this.state.content, this.version);
        this.set({ status: "unsaved" });
        return this.schedule(SAVE_AFTER_MS);
      }
      case "conflict":
        return this.set({ status: "conflict", server: outcome.server, problem: null });
      case "retry":
        this.set({ status: "retrying" });
        this.schedule(outcome.afterMs ?? this.retryMs);
        this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
        return;
      case "rejected":
        return this.set({ status: "rejected", problem: outcome.problem });
      case "gone":
        return this.set({ status: "gone", server: null });
    }
  }

  private set(change: Partial<AutosaveState<T>>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }
}
