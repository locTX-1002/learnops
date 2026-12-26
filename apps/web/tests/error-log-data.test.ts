import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Autosave, type SaveOutcome } from "@/features/drafts/autosave";
import { sendDraft } from "@/features/drafts/send-draft";
import {
  addTags,
  createErrorLog,
  emptyErrorLog,
  errorLogDraftKey,
  hasSymptom,
  newErrorLogDraftKey,
  readErrorLogDraft,
  sameErrorLog,
  saveErrorLog,
  type ErrorLogContent,
} from "@/features/error-logs/error-log-data";

const log: ErrorLogContent = { ...emptyErrorLog("m1", "Mục"), symptom: "FK lỗi", tags: ["b", "a"] };
const draft = (key: string, content: unknown) => ({ userId: "u", key, content, version: 4, savedAt: 0 });

function answer(...replies: [number, object][]) {
  const calls: { method: string; url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ method: init.method!, url, body: JSON.parse(init.body as string) as Record<string, unknown> });
    const [status, body] = replies.shift()!;
    return Response.json(body, { status });
  });
  return calls;
}
const itemRefused: [number, object] = [400, { code: "validation_failed", errors: { itemId: ["Mục học không tồn tại."] } }];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("tag (BR-31)", () => {
  it("chữ thường, bỏ rỗng, gộp trùng, giữ thứ tự", () => {
    expect(addTags(["docker"], " EF-Core , ,docker,ef-core")).toEqual(["docker", "ef-core"]);
  });
  it("tối đa 10 tag, mỗi tag 30 ký tự", () => {
    expect(addTags([], "a,b,c,d,e,f,g,h,i,j,k")).toHaveLength(10);
    expect(addTags([], "x".repeat(31))).toEqual(["x".repeat(30)]);
  });
});

it("hai bản giống nhau khi chỉ khác thứ tự tag hoặc khoảng trắng quanh hiện tượng", () => {
  expect(sameErrorLog(log, { ...log, symptom: " FK lỗi ", tags: ["a", "b"] })).toBe(true);
  expect(sameErrorLog(log, { ...log, tags: ["a"] })).toBe(false);
  expect(sameErrorLog(log, { ...log, itemId: null })).toBe(false);
  expect(sameErrorLog(log, { ...log, fixMd: "x" })).toBe(false);
});

describe("tạo bản ghi", () => {
  it("mục đã bị xóa thì lưu lại không kèm mục, không để mất chữ", async () => {
    const calls = answer(itemRefused, [201, { id: "e1", version: 0 }]);
    const { id, outcome } = await createErrorLog(log, "vi");
    expect(id).toBe("e1");
    expect(calls.map((call) => call.body.itemId)).toEqual(["m1", null]);
    expect(outcome).toMatchObject({ kind: "saved", version: 0 });
    const { correct } = outcome as Extract<SaveOutcome<ErrorLogContent>, { kind: "saved" }>;
    expect(correct!(log)).toMatchObject({ itemId: null, itemTitle: null, symptom: "FK lỗi" });
    expect(correct!({ ...log, itemId: "m2" }).itemId).toBe("m2");
  });
  it("bị từ chối vì lý do khác thì không gửi lại", async () => {
    const calls = answer([400, { code: "validation_failed", errors: { tags: ["quá nhiều"] } }]);
    expect(await createErrorLog(log, "vi")).toMatchObject({ id: null, outcome: { kind: "rejected" } });
    expect(calls).toHaveLength(1);
  });
});

it("TC-184 xung đột thì báo xung đột, không gửi cờ ghi đè", async () => {
  const calls = answer([409, { code: "version_conflict", currentVersion: 6 }]);
  expect(await saveErrorLog("e1", log, 3, "vi")).toEqual({ kind: "conflict", server: null });
  expect(calls[0]!.body).toEqual({ symptom: "FK lỗi", rootCauseMd: null, fixMd: null, tags: ["b", "a"], itemId: "m1", version: 3 });
});

describe("nháp còn sót", () => {
  it("nhận đúng loại từ khóa nháp", () => {
    expect(readErrorLogDraft(draft(errorLogDraftKey("e1"), log))).toMatchObject({ id: "e1", itemId: null });
    expect(readErrorLogDraft(draft(newErrorLogDraftKey("m1"), log))).toMatchObject({ id: null, itemId: "m1" });
    expect(readErrorLogDraft(draft(newErrorLogDraftKey(null), log))).toMatchObject({ id: null, itemId: null });
    expect(readErrorLogDraft(draft("note:n1", log))).toBeNull();
    expect(readErrorLogDraft(draft(errorLogDraftKey("e1"), { symptom: 1 }))).toBeNull();
    expect(readErrorLogDraft(draft(errorLogDraftKey("e1"), null))).toBeNull();
  });
  it("bản mới gửi bằng POST, bản cũ bằng PUT, thiếu hiện tượng thì không gửi", async () => {
    const calls = answer([201, { id: "e9", version: 0 }], [200, { itemId: "m1", version: 5 }]);
    expect(await sendDraft(draft(newErrorLogDraftKey(null), log), "vi")).toMatchObject({ kind: "saved" });
    expect(await sendDraft(draft(errorLogDraftKey("e1"), log), "vi")).toMatchObject({ kind: "saved", version: 5 });
    expect(await sendDraft(draft(newErrorLogDraftKey(null), { ...log, symptom: "  " }), "vi")).toBeNull();
    expect(calls.map((call) => call.method)).toEqual(["POST", "PUT"]);
    expect(calls[1]!.body.version).toBe(4);
  });
});

describe("tự lưu bản chưa đủ phần bắt buộc", () => {
  beforeEach(() => void vi.useFakeTimers());
  const setUp = (send: () => Promise<SaveOutcome<ErrorLogContent>>) => {
    const empty = emptyErrorLog(null, null);
    const kept: ErrorLogContent[] = [];
    const autosave = new Autosave<ErrorLogContent>({
      content: empty, version: 0, saved: empty, same: sameErrorLog, ready: hasSymptom, send,
      keepDraft: (content) => void kept.push(content), dropDraft: () => {},
    });
    autosave.start();
    return { autosave, kept };
  };

  it("TC-122 giữ nháp mà không gửi, kể cả lúc rời trang; có hiện tượng mới gửi", async () => {
    const send = vi.fn(async () => ({ kind: "saved", version: 0 }) as const);
    const { autosave, kept } = setUp(send);
    autosave.edit({ rootCauseMd: "x" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await autosave.flush()).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(kept.at(-1)!.rootCauseMd).toBe("x");
    autosave.edit({ symptom: "có rồi" });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(send).toHaveBeenCalledOnce();
    expect(autosave.getState().status).toBe("saved");
  });

  it("TC-23 xung đột không kèm bản máy chủ: giữ chữ, chờ người dùng tải lại", async () => {
    const send = vi.fn(async () => ({ kind: "conflict", server: null }) as const);
    const { autosave } = setUp(send);
    autosave.edit({ symptom: "của tôi" });
    await vi.advanceTimersByTimeAsync(2_000);
    await autosave.keepMine();
    autosave.useServer();
    autosave.edit({ fixMd: "gõ tiếp" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(send).toHaveBeenCalledOnce();
    expect(autosave.getState()).toMatchObject({ status: "conflict", content: { symptom: "của tôi", fixMd: "gõ tiếp" } });
    autosave.useServer({ content: log, version: 9 });
    expect(autosave.getState()).toMatchObject({ status: "saved", content: { symptom: "FK lỗi" } });
  });
});
