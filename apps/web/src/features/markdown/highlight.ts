export type TokenKind = "plain" | "comment" | "string" | "keyword" | "number" | "type" | "property";

export interface CodeToken {
  kind: TokenKind;
  text: string;
}

export interface LanguageInfo {
  id: string;
  label: string;
}

const MAX_TOKENIZE_LENGTH = 50_000;

const LANGUAGE_MAP: Record<string, LanguageInfo> = {
  cs: { id: "csharp", label: "C#" },
  csharp: { id: "csharp", label: "C#" },
  "c#": { id: "csharp", label: "C#" },
  ts: { id: "ts", label: "TypeScript" },
  tsx: { id: "ts", label: "TypeScript" },
  typescript: { id: "ts", label: "TypeScript" },
  js: { id: "js", label: "JavaScript" },
  jsx: { id: "js", label: "JavaScript" },
  javascript: { id: "js", label: "JavaScript" },
  py: { id: "python", label: "Python" },
  python: { id: "python", label: "Python" },
  sql: { id: "sql", label: "SQL" },
  postgres: { id: "sql", label: "SQL" },
  postgresql: { id: "sql", label: "SQL" },
  sh: { id: "shell", label: "Shell" },
  bash: { id: "shell", label: "Shell" },
  shell: { id: "shell", label: "Shell" },
  zsh: { id: "shell", label: "Shell" },
  powershell: { id: "shell", label: "Shell" },
  ps1: { id: "shell", label: "Shell" },
  json: { id: "json", label: "JSON" },
  yml: { id: "yaml", label: "YAML" },
  yaml: { id: "yaml", label: "YAML" },
  css: { id: "css", label: "CSS" },
  html: { id: "html", label: "HTML" },
  xml: { id: "html", label: "HTML" },
  dockerfile: { id: "docker", label: "Dockerfile" },
  docker: { id: "docker", label: "Dockerfile" },
};

const KEYWORDS: Record<string, ReadonlySet<string>> = {
  csharp: new Set([
    "abstract", "as", "async", "await", "base", "bool", "break", "byte", "case", "catch", "char", "class", "const",
    "continue", "decimal", "default", "do", "double", "else", "enum", "false", "finally", "float", "for", "foreach",
    "get", "if", "in", "init", "int", "interface", "internal", "is", "lock", "long", "namespace", "new", "null",
    "object", "override", "private", "protected", "public", "readonly", "record", "return", "sealed", "set", "static",
    "string", "struct", "switch", "this", "throw", "true", "try", "typeof", "using", "var", "virtual", "void", "where",
    "while", "yield",
  ]),
  ts: new Set([
    "as", "async", "await", "break", "case", "catch", "class", "const", "continue", "default", "delete", "do", "else",
    "enum", "export", "extends", "false", "finally", "for", "from", "function", "if", "implements", "import", "in",
    "infer", "instanceof", "interface", "is", "keyof", "let", "new", "null", "of", "private", "protected", "public",
    "readonly", "return", "static", "super", "switch", "this", "throw", "true", "try", "type", "typeof", "undefined",
    "var", "void", "while", "yield",
  ]),
  js: new Set([
    "async", "await", "break", "case", "catch", "class", "const", "continue", "default", "delete", "do", "else",
    "export", "extends", "false", "finally", "for", "from", "function", "if", "import", "in", "instanceof", "let",
    "new", "null", "of", "return", "static", "super", "switch", "this", "throw", "true", "try", "typeof", "undefined",
    "var", "void", "while", "yield",
  ]),
  python: new Set([
    "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else", "except",
    "false", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "none", "nonlocal", "not", "or",
    "pass", "raise", "return", "true", "try", "while", "with", "yield",
  ]),
  sql: new Set([
    "add", "all", "alter", "and", "as", "asc", "begin", "between", "by", "cascade", "case", "coalesce", "column",
    "commit", "constraint", "create", "default", "delete", "desc", "distinct", "drop", "else", "end", "exists", "false",
    "foreign", "from", "full", "group", "having", "ilike", "in", "index", "inner", "insert", "into", "is", "join",
    "key", "left", "like", "limit", "not", "null", "offset", "on", "or", "order", "outer", "primary", "references",
    "returning", "right", "rollback", "select", "set", "table", "then", "transaction", "true", "union", "unique",
    "update", "values", "when", "where", "with",
  ]),
  shell: new Set([
    "case", "do", "done", "elif", "else", "esac", "export", "fi", "for", "function", "if", "in", "local", "return",
    "set", "then", "unset", "until", "while",
  ]),
  json: new Set(["true", "false", "null"]),
  yaml: new Set(["true", "false", "null", "yes", "no"]),
  docker: new Set([
    "add", "arg", "cmd", "copy", "entrypoint", "env", "expose", "from", "healthcheck", "label", "run", "stopsignal",
    "user", "volume", "workdir",
  ]),
  css: new Set(["important", "from", "to", "and", "or", "not"]),
  html: new Set([]),
};

const HASH_COMMENT_LANGS = new Set(["python", "shell", "yaml", "docker"]);
const SLASH_COMMENT_LANGS = new Set(["csharp", "ts", "js", "css"]);
const TYPE_LANGS = new Set(["csharp", "ts", "js", "python"]);

export function normalizeLanguage(className?: string): LanguageInfo | null {
  if (!className) return null;
  const match = className.match(/(?:^|\s)language-([a-z0-9#+-]+)/i);
  if (!match) return null;
  const raw = match[1]!;
  return LANGUAGE_MAP[raw.toLowerCase()] ?? { id: "plain", label: raw };
}

function pushToken(tokens: CodeToken[], kind: TokenKind, text: string) {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last && last.kind === kind) last.text += text;
  else tokens.push({ kind, text });
}

function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$";
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9") || ch === "-";
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function readQuoted(code: string, start: number, quote: string, allowMultiline: boolean): number {
  let i = start + 1;
  while (i < code.length) {
    const ch = code[i]!;
    if (ch === "\\" && i + 1 < code.length) {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (!allowMultiline && ch === "\n") return i;
    i++;
  }
  return code.length;
}

function isUpperAscii(ch: string): boolean {
  return ch >= "A" && ch <= "Z";
}

function isFollowedByColon(code: string, end: number): boolean {
  let i = end;
  while (i < code.length && (code[i] === " " || code[i] === "\t")) i++;
  return code[i] === ":";
}

/** Tách token tuyến tính để tô màu bằng class CSS, không sinh HTML thô (an toàn CSP & XSS). */
export function tokenizeCode(code: string, langId: string): CodeToken[] {
  if (!code) return [];
  if (langId === "plain" || code.length > MAX_TOKENIZE_LENGTH) {
    return [{ kind: "plain", text: code }];
  }

  const keywords = KEYWORDS[langId] ?? KEYWORDS.js!;
  const tokens: CodeToken[] = [];
  let i = 0;

  while (i < code.length) {
    const ch = code[i]!;
    const next = code[i + 1] ?? "";

    // Comment dòng và block theo ngôn ngữ.
    if (SLASH_COMMENT_LANGS.has(langId) && ch === "/" && next === "/") {
      const end = code.indexOf("\n", i);
      const stop = end === -1 ? code.length : end;
      pushToken(tokens, "comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    if (SLASH_COMMENT_LANGS.has(langId) && ch === "/" && next === "*") {
      const end = code.indexOf("*/", i + 2);
      const stop = end === -1 ? code.length : end + 2;
      pushToken(tokens, "comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    // Trong shell và YAML, # chỉ mở ghi chú khi đứng đầu từ: `$#` và `http://x/#a` không phải ghi chú.
    if (HASH_COMMENT_LANGS.has(langId) && ch === "#" && (langId === "python" || i === 0 || /\s/.test(code[i - 1]!))) {
      const end = code.indexOf("\n", i);
      const stop = end === -1 ? code.length : end;
      pushToken(tokens, "comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    if (langId === "sql" && ch === "-" && next === "-") {
      const end = code.indexOf("\n", i);
      const stop = end === -1 ? code.length : end;
      pushToken(tokens, "comment", code.slice(i, stop));
      i = stop;
      continue;
    }
    if (langId === "html" && code.startsWith("<!--", i)) {
      const end = code.indexOf("-->", i + 4);
      const stop = end === -1 ? code.length : end + 3;
      pushToken(tokens, "comment", code.slice(i, stop));
      i = stop;
      continue;
    }

    // Chuỗi.
    if (ch === '"' || ch === "'" || (ch === "`" && (langId === "ts" || langId === "js" || langId === "shell"))) {
      const stop = readQuoted(code, i, ch, ch === "`" || langId === "sql");
      const kind: TokenKind = langId === "json" && ch === '"' && isFollowedByColon(code, stop) ? "property" : "string";
      pushToken(tokens, kind, code.slice(i, stop));
      i = stop;
      continue;
    }

    // Số.
    if (isDigit(ch)) {
      let stop = i + 1;
      while (stop < code.length && (isDigit(code[stop]!) || code[stop] === "." || code[stop] === "_" || code[stop] === "x" || code[stop] === "X")) {
        stop++;
      }
      pushToken(tokens, "number", code.slice(i, stop));
      i = stop;
      continue;
    }

    // Thẻ HTML/XML.
    if (langId === "html" && (ch === "<" || ch === ">") && next !== " ") {
      if (ch === "<") {
        let stop = i + 1;
        if (code[stop] === "/") stop++;
        while (stop < code.length && (isIdentPart(code[stop]!) || code[stop] === ":")) stop++;
        pushToken(tokens, "keyword", code.slice(i, stop));
        i = stop;
        continue;
      }
    }

    // Từ khóa, kiểu dữ liệu, thuộc tính YAML/CSS.
    if (isIdentStart(ch)) {
      let stop = i + 1;
      while (stop < code.length && (langId === "css" || langId === "yaml" || langId === "html" ? isIdentPart(code[stop]!) : isIdentPart(code[stop]!) && code[stop] !== "-")) {
        stop++;
      }
      const word = code.slice(i, stop);
      const lower = word.toLowerCase();

      if ((langId === "yaml" || langId === "css") && isFollowedByColon(code, stop)) {
        pushToken(tokens, "property", word);
      } else if (keywords.has(langId === "sql" || langId === "docker" || langId === "yaml" || langId === "python" ? lower : word)) {
        pushToken(tokens, "keyword", word);
      } else if (TYPE_LANGS.has(langId) && isUpperAscii(word[0]!) && word.length > 1) {
        pushToken(tokens, "type", word);
      } else {
        pushToken(tokens, "plain", word);
      }
      i = stop;
      continue;
    }

    pushToken(tokens, "plain", ch);
    i++;
  }

  return tokens;
}
