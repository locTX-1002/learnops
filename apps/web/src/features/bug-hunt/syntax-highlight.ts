export type CodeTokenKind = "plain" | "comment" | "string" | "keyword" | "number" | "type";

export interface CodeToken {
  kind: CodeTokenKind;
  text: string;
}

const KEYWORDS = new Set([
  "app",
  "async",
  "await",
  "const",
  "def",
  "else",
  "export",
  "false",
  "for",
  "from",
  "function",
  "if",
  "import",
  "in",
  "is",
  "let",
  "new",
  "none",
  "null",
  "public",
  "return",
  "select",
  "true",
  "try",
  "catch",
  "finally",
  "var",
  "void",
  "where",
  "yield",
  "DELETE",
  "FROM",
  "INSERT",
  "INTO",
  "JOIN",
  "LIMIT",
  "NULL",
  "ORDER",
  "SELECT",
  "SET",
  "UPDATE",
  "VALUES",
  "WHERE",
]);

const TOKEN_RE =
  /(\/\/.*$|#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

/** Lightweight, XSS-safe tokenizer for bug-hunt code lines (rendered as plain React spans). */
export function highlightCodeLine(line: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  let lastIndex = 0;

  for (const match of line.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      tokens.push({ kind: "plain", text: line.slice(lastIndex, start) });
    }
    const [full, comment, str, num, ident] = match;
    if (comment) tokens.push({ kind: "comment", text: full });
    else if (str) tokens.push({ kind: "string", text: full });
    else if (num) tokens.push({ kind: "number", text: full });
    else if (ident) {
      if (KEYWORDS.has(ident)) tokens.push({ kind: "keyword", text: full });
      else if (/^[A-Z][A-Za-z0-9_]*$/.test(ident)) tokens.push({ kind: "type", text: full });
      else tokens.push({ kind: "plain", text: full });
    }
    lastIndex = start + full.length;
  }

  if (lastIndex < line.length) {
    tokens.push({ kind: "plain", text: line.slice(lastIndex) });
  }
  return tokens;
}
