import { describe, expect, it } from "vitest";
import { highlightCodeLine } from "@/features/bug-hunt/syntax-highlight";

describe("highlightCodeLine", () => {
  it("tokenizes keywords, types, strings, and comments cleanly", () => {
    const tokens = highlightCodeLine('var note = await db.Notes.FindAsync(id); // IDOR');
    expect(tokens.map((t) => t.text).join("")).toBe('var note = await db.Notes.FindAsync(id); // IDOR');
    expect(tokens.some((t) => t.kind === "keyword" && t.text === "var")).toBe(true);
    expect(tokens.some((t) => t.kind === "keyword" && t.text === "await")).toBe(true);
    expect(tokens.some((t) => t.kind === "type" && t.text === "Notes")).toBe(true);
    expect(tokens.some((t) => t.kind === "comment" && t.text === "// IDOR")).toBe(true);
  });

  it("handles strings containing comment markers without truncating", () => {
    const tokens = highlightCodeLine('const url = "https://example.com";');
    expect(tokens.some((t) => t.kind === "string" && t.text === '"https://example.com"')).toBe(true);
    expect(tokens.some((t) => t.kind === "comment")).toBe(false);
  });
});
