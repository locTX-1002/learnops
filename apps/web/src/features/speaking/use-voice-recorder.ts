"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const MAX_RECORD_SECONDS = 60;
const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

const subscribeNoop = () => () => {};
const isRecorderSupported = () =>
  typeof MediaRecorder !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
const pickMimeType = () => MIME_TYPES.find((type) => MediaRecorder.isTypeSupported?.(type));

export type RecordError = "denied" | "failed" | "limit";

/** Ghi âm và nghe lại ngay trên máy. Bản ghi chỉ nằm trong bộ nhớ; rời phần luyện thì tắt micro và xóa bản ghi. */
export function useVoiceRecorder(onRecorded?: () => void) {
  const isSupported = useSyncExternalStore(subscribeNoop, isRecorderSupported, () => true);
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<RecordError | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const urlRef = useRef<string | null>(null);
  /** Tăng mỗi lần bắt đầu hoặc hủy, để lượt cũ biết mình đã bị bỏ. */
  const attemptRef = useRef(0);
  const onRecordedRef = useRef(onRecorded);
  useEffect(() => {
    onRecordedRef.current = onRecorded;
  }, [onRecorded]);

  /** Tắt micro, đồng hồ và bản ghi cũ mà không đụng tới state, nên gọi được cả lúc rời trang. */
  const release = useCallback(() => {
    attemptRef.current += 1;
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  }, []);
  useEffect(() => release, [release]);

  const reset = useCallback(() => {
    release();
    setIsRecording(false);
    setSeconds(0);
    setUrl(null);
    setError(null);
  }, [release]);

  const stop = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (!isRecorderSupported()) return;
    reset();
    const attempt = attemptRef.current;
    const fail = (reason: RecordError) => {
      release();
      setIsRecording(false);
      setError(reason);
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Người học có thể rời đi trong lúc trình duyệt còn hỏi quyền; khi đó phải tắt micro vừa mở.
      if (attempt !== attemptRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => fail("failed");
      recorder.onstop = () => {
        release();
        setIsRecording(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
        if (blob.size === 0) return;
        urlRef.current = URL.createObjectURL(blob);
        setUrl(urlRef.current);
        onRecordedRef.current?.();
      };
      recorder.start();
      setIsRecording(true);
      let elapsed = 0;
      timerRef.current = window.setInterval(() => {
        elapsed += 1;
        setSeconds(elapsed);
        if (elapsed < MAX_RECORD_SECONDS) return;
        setError("limit");
        stop();
      }, 1000);
    } catch (reason) {
      if (attempt !== attemptRef.current) return;
      const name = reason instanceof DOMException ? reason.name : "";
      fail(["NotAllowedError", "PermissionDeniedError", "NotFoundError"].includes(name) ? "denied" : "failed");
    }
  }, [release, reset, stop]);

  return { isSupported, isRecording, seconds, url, error, start, stop, reset };
}
