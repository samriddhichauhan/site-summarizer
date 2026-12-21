export interface SiteCheck {
  id: number;
  at: string;
  result: "unchanged" | "changed" | "failed";
  wordCount: number;
  error: string | null;
  summary: string | null;
  /** Lines that appeared or disappeared; long lists are cut. */
  added: string[];
  removed: string[];
}

export interface MonitoredSite {
  id: number;
  url: string;
  name: string;
  frequencyHours: number;
  paused: boolean;
  /** The page changed and nobody has marked the change as reviewed. */
  unreviewedChange: boolean;
  /** Why the latest check failed; null after a good one. */
  lastError: string | null;
  changesCount: number;
  lastCheckedAt: string | null;
  /** null while paused. */
  nextCheckAt: string | null;
  createdAt: string;
  /** Newest first. */
  checks: SiteCheck[];
}
