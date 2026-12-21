import type { DatasetRow } from "@/lib/dataset/table";

export interface DatasetSummary {
  id: number;
  name: string;
  description: string | null;
  rowCount: number;
  createdAt: string;
  /** Also the version: sent back when saving, so a newer save is not overwritten. */
  updatedAt: string;
}

export interface DatasetDetail extends DatasetSummary {
  rows: DatasetRow[];
}
