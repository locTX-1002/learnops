/** Màn chơi đã dựng trên web. Bài mang mã khác thì hiện như bài thường. */
const PLAY_KEYS = [
  "tone-track",
  "erd-stations",
  "bug-hunt",
  "http-microscope",
  "load-balancer",
  "prompt-lab",
  "minimal-pairs",
  "kana-match",
  "tone-sandhi",
  "stroke-race",
  "shadowing-beat",
  "sentence-switchyard",
  "git-conflict",
  "sql-optimizer",
  "ci-domino",
] as const;
export type PlayKey = (typeof PLAY_KEYS)[number];

export const isPlayable = (key: string | null | undefined): key is PlayKey => PLAY_KEYS.some((known) => known === key);
