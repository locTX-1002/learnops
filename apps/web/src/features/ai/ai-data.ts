export interface AiStatus {
  consented: boolean;
  enabled: boolean;
  dailyLimitTokens: number;
  tokensUsedToday: number;
  usedPercent: number;
  pausedUntil: string | null;
  regionBlocked: boolean;
  configured: boolean;
}

export interface AiQuestion {
  id: string;
  position: number;
  question: string;
  answer: string;
  citation: string;
}

export interface AiQuestionSet {
  id: string;
  noteRowVersion: number;
  isNoteModified: boolean;
  provider: string;
  model: string;
  promptVersion: string;
  language: string;
  status: string;
  inputTokens: number | null;
  outputTokens: number | null;
  createdAt: string;
  completedAt: string | null;
  questions: AiQuestion[];
}

export type CopilotMode = "explain" | "socratic" | "debug";

export async function streamAiChat(params: {
  message: string;
  contextText: string;
  mode: CopilotMode;
  locale: string;
  byokKey?: string;
  signal: AbortSignal;
  onDelta: (chunk: string) => void;
}): Promise<{ ok: true } | { ok: false; status: number; code: string }> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "accept-language": params.locale,
  };
  const trimmedKey = params.byokKey?.trim();
  if (trimmedKey) headers["x-learnops-byok-key"] = trimmedKey;

  let response: Response;
  try {
    response = await fetch("/bff/ai/chat/stream", {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: params.message,
        contextText: params.contextText,
        mode: params.mode,
      }),
      signal: params.signal,
    });
  } catch {
    return { ok: false, status: 0, code: params.signal.aborted ? "aborted" : "network" };
  }

  if (!response.ok || !response.body) {
    const body = (await response.json().catch(() => null)) as { code?: string } | null;
    return { ok: false, status: response.status, code: body?.code ?? "ai_unavailable" };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        for (const line of block.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") return { ok: true };
          try {
            const parsed = JSON.parse(payload) as { delta?: string; error?: string };
            if (typeof parsed.delta === "string") params.onDelta(parsed.delta);
            if (typeof parsed.error === "string") {
              return { ok: false, status: 424, code: parsed.error };
            }
          } catch {
            // Skip malformed partial frame
          }
        }
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 0, code: params.signal.aborted ? "aborted" : "network" };
  }
}
