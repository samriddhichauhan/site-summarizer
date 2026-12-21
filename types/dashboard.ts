export type ActivityKind = "scrape" | "crawl" | "extraction" | "workflow" | "monitor";
export type ActivityStatus = "completed" | "running" | "failed" | "interrupted" | "empty" | "changed";

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  title: string;
  /** Host name of the page, when the activity is about one. */
  domain: string | null;
  /** Address of the page (http or https only). */
  url: string | null;
  status: ActivityStatus;
  /** Extra fact, such as an error message or a page count. */
  detail: string | null;
  at: string;
  /** Saved article to open, if there is one. */
  noteId: number | null;
}

export interface RecentDataset {
  id: number;
  name: string;
  rowCount: number;
  /** Websites the rows came from; empty when the rows do not say. */
  sources: string[];
  updatedAt: string;
}

export interface DashboardStats {
  scrapedPages: number;
  savedArticles: number;
  datasets: number;
  datasetRows: number;
  extractedRecords: number;
  extractionRuns: number;
  crawls: number;
  crawledPages: number;
  activeCrawls: number;
  activeWorkflows: number;
  totalWorkflows: number;
  monitoredSites: number;
  /** Sites with a change nobody has reviewed yet. */
  sitesChanged: number;
  /** Sites whose latest check failed. */
  sitesFailing: number;
  activityLast7Days: number;
}

/** GET /api/dashboard */
export interface DashboardData {
  stats: DashboardStats;
  activity: ActivityItem[];
  datasets: RecentDataset[];
}
