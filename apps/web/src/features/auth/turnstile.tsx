"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TOKEN_WAIT_MS = 10_000;

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
    script.onerror = () => reject(new Error("turnstile"));
    document.head.append(script);
  }).catch((error: unknown) => {
    // Cho phép thử nạp lại, ví dụ sau khi người dùng tắt tiện ích chặn quảng cáo.
    scriptPromise = null;
    throw error;
  });
  return scriptPromise;
}

/** Ref cho khung thử thách, và hàm lấy token. Token chỉ dùng được một lần; null là không lấy được, để máy chủ quyết. */
export type TurnstileHandle = readonly [RefObject<HTMLDivElement | null>, () => Promise<string | null>];

/** Kiểm tra chống bot (BR-46). Bình thường không hiện gì, chỉ hiện thử thách khi Cloudflare nghi ngờ. */
export function useTurnstile(siteKey: string, enabled: boolean): TurnstileHandle {
  const { locale, isDark } = usePreferences();
  const containerRef = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  const token = useRef<string | null>(null);
  const waiting = useRef<((value: string | null) => void) | null>(null);
  const failed = useRef(false);

  const receive = useCallback((value: string | null) => {
    if (waiting.current) {
      waiting.current(value);
      waiting.current = null;
      token.current = null;
    } else {
      token.current = value;
    }
  }, []);

  useEffect(() => {
    if (!enabled || !siteKey) return;
    let active = true;
    failed.current = false;
    loadTurnstile()
      .then((api) => {
        if (!active || !containerRef.current) return;
        const id = api.render(containerRef.current, {
          sitekey: siteKey,
          appearance: "interaction-only",
          size: "flexible",
          language: locale,
          theme: isDark ? "dark" : "light",
          callback: (value: string) => receive(value),
          "expired-callback": () => (token.current = null),
          "error-callback": () => receive(null),
        });
        widget.current = { api, id };
      })
      .catch(() => {
        if (!active) return;
        failed.current = true;
        receive(null);
      });
    return () => {
      active = false;
      token.current = null;
      if (widget.current) widget.current.api.remove(widget.current.id);
      widget.current = null;
    };
  }, [enabled, siteKey, locale, isDark, receive]);

  const takeToken = useCallback(async () => {
    let value = token.current;
    token.current = null;
    if (!value && !failed.current) {
      value = await new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => {
          waiting.current = null;
          resolve(null);
        }, TOKEN_WAIT_MS);
        waiting.current = (received) => {
          clearTimeout(timer);
          resolve(received);
        };
      });
    }
    if (widget.current) widget.current.api.reset(widget.current.id);
    return value;
  }, []);

  return [containerRef, takeToken];
}
