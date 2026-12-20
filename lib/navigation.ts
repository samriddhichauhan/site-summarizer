import type { IconName } from "@/components/ui/Icon";

export const VIEWS = {
  overview: { label: "Overview", icon: "home" },
  scraper: { label: "Web Scraper", icon: "globe" },
  crawler: { label: "Domain Crawler", icon: "crawl" },
  monitoring: { label: "Site Monitor", icon: "activity" },
  articles: { label: "Articles", icon: "article" },
  datasets: { label: "Dataset Studio", icon: "database" },
  assistant: { label: "AI Assistant", icon: "sparkles" },
  workflows: { label: "Workflows", icon: "workflow" },
  integrations: { label: "Integrations", icon: "plug" },
  developer: { label: "API Keys", icon: "key" },
} satisfies Record<string, { label: string; icon: IconName }>;

export type ViewId = keyof typeof VIEWS;

/** The playground opens over the current page, so it is an action and not a view. */
export type NavItem = ViewId | "playground";

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  { label: "Workspace", items: ["overview"] },
  { label: "Data Collection", items: ["scraper", "crawler", "monitoring"] },
  { label: "Data Management", items: ["articles", "datasets"] },
  { label: "Artificial Intelligence", items: ["assistant"] },
  { label: "Automation", items: ["workflows", "integrations"] },
  { label: "Developer", items: ["developer", "playground"] },
];

export const groupOf = (view: ViewId) => NAV_GROUPS.find((g) => g.items.includes(view))!.label;

export function parseView(hash: string): ViewId {
  const id = hash.replace(/^#/, "");
  return Object.hasOwn(VIEWS, id) ? (id as ViewId) : "overview";
}
