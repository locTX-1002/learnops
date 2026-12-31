import { expect, it } from "vitest";
import { FormTooLargeError, readFormWithin } from "@/server/limited-form";

const LIMIT = 1_000;

function formRequest(size: number, declareLength: boolean) {
  const boundary = "b";
  const text = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\n${"x".repeat(size)}\r\n--${boundary}--\r\n`;
  const bytes = new TextEncoder().encode(text);
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(sent, sent + 100));
      sent += 100;
    },
  });
  const headers: Record<string, string> = { "content-type": `multipart/form-data; boundary=${boundary}` };
  if (declareLength) headers["content-length"] = String(bytes.length);
  const request = new Request("https://learnops.test/", { method: "POST", headers, body, duplex: "half" } as RequestInit);
  return { request, sent: () => sent };
}

it("form trong giới hạn thì đọc được file", async () => {
  const form = await readFormWithin(formRequest(300, true).request, LIMIT);
  expect((form.get("file") as File).size).toBe(300);
});

it("khai kích thước vượt trần thì từ chối mà chưa đọc", async () => {
  const { request, sent } = formRequest(50_000, true);
  await expect(readFormWithin(request, LIMIT)).rejects.toBeInstanceOf(FormTooLargeError);
  expect(sent()).toBeLessThanOrEqual(100);
});

it("không khai kích thước thì dừng ngay khi vượt trần", async () => {
  const { request, sent } = formRequest(50_000, false);
  await expect(readFormWithin(request, LIMIT)).rejects.toBeInstanceOf(FormTooLargeError);
  expect(sent()).toBeLessThan(LIMIT + 1_000);
});
