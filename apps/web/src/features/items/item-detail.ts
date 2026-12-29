import type { ItemStatus } from "@/features/dashboard/dashboard-data";
import type { PlayResult } from "@/features/play/tones";

export interface ItemPlace {
  weekPosition: number;
  itemIndex: number;
  weekItemCount: number;
  nextItemId: string | null;
  nextItemTitle: string | null;
  weekHomeworkId: string | null;
}

export interface ItemDetail {
  id: string;
  roadmapId: string;
  title: string;
  descriptionMd: string | null;
  resourceUrl: string | null;
  status: ItemStatus;
  version: number;
  /** Bài tập chưa nộp ở tuần trước đang giữ tuần này đóng (BR-51). */
  blockingHomeworkId?: string | null;
  notes: { id: string; displayTitle: string }[];
  errorLogs: { id: string; symptom: string }[];
  place?: ItemPlace | null;
  /** Màn chơi gắn với bài và lượt chơi gần nhất (FR-19). */
  playKey?: string | null;
  lastPlay?: { results: PlayResult[] } | null;
}
