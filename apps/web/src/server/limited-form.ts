import "server-only";

export class FormTooLargeError extends Error {}

/** Đọc form nhưng dừng ngay khi vượt trần. request.formData() nạp hết vào RAM rồi mới biết kích thước. */
export async function readFormWithin(request: Request, maxBytes: number): Promise<FormData> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) throw new FormTooLargeError();
  if (!request.body) return request.formData();

  let received = 0;
  let tooLarge = false;
  const counted = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > maxBytes) {
          tooLarge = true;
          controller.error(new FormTooLargeError());
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
  try {
    const type = request.headers.get("content-type") ?? "";
    return await new Response(counted, { headers: { "content-type": type } }).formData();
  } catch (error) {
    // formData() có thể bọc lỗi của luồng thành TypeError, nên không dựa vào kiểu lỗi nhận được.
    throw tooLarge ? new FormTooLargeError() : error;
  }
}
