import "server-only";

export interface BffLogger {
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

interface LogSink {
  info(line: string): void;
  warn(line: string): void;
  error(line: string): void;
}

const defaultSink: LogSink = {
  info: (line) => console.info(line),
  warn: (line) => console.warn(line),
  error: (line) => console.error(line),
};

export function createJsonLogger(sink: LogSink = defaultSink): BffLogger {
  const write =
    (level: "info" | "warn" | "error") =>
    (event: string, fields: Record<string, unknown> = {}) => {
      const payload = {
        time: new Date().toISOString(),
        level,
        event,
        ...fields,
      };
      sink[level](JSON.stringify(payload));
    };

  return {
    info: write("info"),
    warn: write("warn"),
    error: write("error"),
  };
}

export const defaultLogger: BffLogger = createJsonLogger();
