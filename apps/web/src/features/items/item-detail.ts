import type { ItemStatus } from "@/features/dashboard/dashboard-data";

export interface ItemDetail {
  id: string;
  roadmapId: string;
  title: string;
  descriptionMd: string | null;
  resourceUrl: string | null;
  status: ItemStatus;
  version: number;
  notes: { id: string; displayTitle: string }[];
  errorLogs: { id: string; symptom: string }[];
}
