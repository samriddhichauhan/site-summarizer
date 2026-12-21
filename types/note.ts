import { Collection } from "./collection";
import { Tag } from "./tag";
import { ExtractedSmartData } from "./scraper";

export type DifficultyLevel = "Beginner" | "Intermediate" | "Advanced";

export interface Note {
  id: number;
  url: string;
  title: string;
  summary: string;
  tldr?: string | null;
  takeaways?: string | null; // JSON string of string[]
  keywords?: string | null; // JSON string of string[]
  difficulty?: DifficultyLevel | string | null;
  /** Missing in lists (GET /api/notes); load the article by id to get it. Same for extractedData. */
  content?: string;
  wordCount: number;
  readingTime: number;
  domainName?: string | null;
  articleImage?: string | null;
  author?: string | null;
  publishedAt?: string | Date | null;
  isFavorite: boolean;
  lastOpenedAt?: string | Date | null;
  embedding?: string | null;
  extractedData?: string | null; // JSON stringified ExtractedSmartData
  finalUrl?: string | null;
  contentHash?: string | null;
  scrapedAt?: string | Date | null;
  summaryMethod?: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;
  collectionId?: number | null;
  collection?: Collection | null;
  tags?: Tag[];
}

export interface StructuredSummary {
  overview: string;
  tldr: string;
  keyPoints: string[];
  takeaways: string[];
  keywords: string[];
  readingTime: number;
  /** null when the model did not provide one; never guessed. */
  difficulty: DifficultyLevel | null;
}

export interface NoteCreateInput {
  url: string;
  title: string;
  content: string;
  summary: string;
  tldr?: string;
  takeaways?: string[];
  keywords?: string[];
  difficulty?: DifficultyLevel | null;
  wordCount: number;
  readingTime: number;
  domainName?: string;
  articleImage?: string;
  author?: string;
  publishedAt?: Date;
  collectionId?: number;
  tagNames?: string[];
  extractedData?: ExtractedSmartData;
  /** Provenance of the content */
  finalUrl?: string;
  contentHash?: string;
  scrapedAt?: Date;
  summaryMethod?: string;
}

export interface NoteUpdateInput {
  title?: string;
  summary?: string;
  tldr?: string;
  takeaways?: string[];
  keywords?: string[];
  difficulty?: DifficultyLevel;
  isFavorite?: boolean;
  collectionId?: number | null;
  tagNames?: string[];
}

export interface NoteFilter {
  search?: string;
  collectionId?: number;
  tag?: string;
  isFavorite?: boolean;
  difficulty?: string;
  isSemantic?: boolean;
  sortBy?: "newest" | "oldest" | "title" | "readingTime";
}
