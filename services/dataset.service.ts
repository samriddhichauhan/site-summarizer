import type { DatasetRecord } from "@prisma/client";
import { ApiError, badRequest, notFound, unprocessable } from "@/lib/api/errors";
import { columnsOf, MAX_DATASET_COLUMNS, MAX_DATASET_ROWS, type DatasetRow } from "@/lib/dataset/table";
import { prisma } from "@/lib/prisma";
import { parseJsonArray } from "@/lib/utils";
import { CleanerService } from "@/services/cleaner.service";
import type { DatasetDetail, DatasetSummary } from "@/types/dataset";

const summaryFields = { id: true, name: true, description: true, rowCount: true, createdAt: true, updatedAt: true } as const;

function toSummary(d: Pick<DatasetRecord, keyof typeof summaryFields>): DatasetSummary {
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    rowCount: d.rowCount,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

const isRow = (value: unknown): value is DatasetRow => typeof value === "object" && value !== null && !Array.isArray(value);

/** Checks rows sent by a client. */
export function checkRows(value: unknown): DatasetRow[] {
  if (!Array.isArray(value)) throw badRequest("'rows' must be a list of records.");
  if (value.length > MAX_DATASET_ROWS) throw badRequest(`A dataset can have at most ${MAX_DATASET_ROWS} rows.`);
  if (!value.every(isRow)) throw badRequest("Every row must be an object with named columns.");
  if (columnsOf(value).length > MAX_DATASET_COLUMNS) {
    throw badRequest(`A dataset can have at most ${MAX_DATASET_COLUMNS} columns.`);
  }
  return value;
}

/** Stored rows. Very old or hand-made records may hold something else than a list of records. */
function storedRows(json: string): DatasetRow[] {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw unprocessable("The stored data of this dataset is damaged and cannot be read.");
  }
  if (!Array.isArray(value)) throw unprocessable("This dataset does not contain a table.");
  return value.map((row) => (isRow(row) ? row : { value: row }));
}

const rowData = (rows: DatasetRow[]) => ({
  dataJson: JSON.stringify(rows),
  rowCount: rows.length,
  qualityScore: CleanerService.cleanDatasetRows(rows).report.qualityScore,
});

export class DatasetService {
  static async list(): Promise<DatasetSummary[]> {
    const records = await prisma.datasetRecord.findMany({ select: summaryFields, orderBy: { updatedAt: "desc" } });
    return records.map(toSummary);
  }

  static async get(id: number): Promise<DatasetDetail> {
    const record = await prisma.datasetRecord.findUnique({ where: { id } });
    if (!record) throw notFound("Dataset not found.");
    return { ...toSummary(record), rows: storedRows(record.dataJson) };
  }

  static async create(input: { name: string; description?: string; rows: DatasetRow[] }): Promise<DatasetDetail> {
    const record = await prisma.datasetRecord.create({
      data: { name: input.name, description: input.description, format: "json", ...rowData(input.rows) },
    });
    return { ...toSummary(record), rows: input.rows };
  }

  /** One row per saved article: all of them, those of one folder, or the given ones. */
  static async articleRows({ collectionId, ids }: { collectionId?: number; ids?: number[] }): Promise<DatasetRow[]> {
    const notes = await prisma.note.findMany({
      where: { collectionId, id: ids && { in: ids } },
      orderBy: { createdAt: "desc" },
      take: MAX_DATASET_ROWS,
      include: { collection: { select: { name: true } } },
    });
    return notes.map((n) => ({
      title: n.title,
      url: n.url,
      domain: n.domainName,
      summary: n.summary,
      tldr: n.tldr,
      keywords: parseJsonArray(n.keywords),
      difficulty: n.difficulty,
      wordCount: n.wordCount,
      readingTime: n.readingTime,
      author: n.author,
      folder: n.collection?.name ?? null,
      savedAt: n.createdAt.toISOString(),
      content: n.content,
    }));
  }

  /**
   * Saves a new name or new rows. `updatedAt` is the version the client edited: if the
   * dataset was saved elsewhere since, nothing is changed and a 409 is returned.
   */
  static async update(
    id: number,
    input: { name?: string; description?: string; rows?: DatasetRow[]; updatedAt?: string }
  ): Promise<DatasetSummary> {
    const { count } = await prisma.datasetRecord.updateMany({
      where: { id, ...(input.updatedAt ? { updatedAt: new Date(input.updatedAt) } : {}) },
      data: { name: input.name, description: input.description, ...(input.rows ? rowData(input.rows) : {}), updatedAt: new Date() },
    });
    const record = await prisma.datasetRecord.findUnique({ where: { id }, select: summaryFields });
    if (!record) throw notFound("Dataset not found.");
    if (count === 0) {
      throw new ApiError(
        409,
        "conflict",
        "This dataset was changed somewhere else since you opened it. Save your version as a copy, or reload the dataset."
      );
    }
    return toSummary(record);
  }

  static async remove(id: number): Promise<void> {
    const { count } = await prisma.datasetRecord.deleteMany({ where: { id } });
    if (count === 0) throw notFound("Dataset not found.");
  }
}
