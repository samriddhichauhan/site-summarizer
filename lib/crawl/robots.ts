import { safeGet } from "@/lib/security/safe-http";
import { badGateway } from "@/lib/api/errors";

/** Name looked up in robots.txt, and sent with every crawl request. */
export const CRAWLER_NAME = "DataForgeBot";
export const CRAWLER_USER_AGENT = `Mozilla/5.0 (compatible; ${CRAWLER_NAME}/1.0)`;

const MAX_ROBOTS_BYTES = 500 * 1024;
const MAX_CRAWL_DELAY_MS = 5 * 60_000;

interface Rule {
  allow: boolean;
  pattern: string;
}

export interface RobotsRules {
  rules: Rule[];
  crawlDelayMs: number;
}

const ALLOW_ALL: RobotsRules = { rules: [], crawlDelayMs: 0 };

/** One spelling for paths that mean the same: "/%7Ea" and "/~a", "/é" and "/%C3%A9". */
function canonical(path: string): string {
  return path
    .replace(/[^\x00-\x7f]+/gu, (s) => encodeURIComponent(s))
    .replace(/%[0-9a-f]{2}/gi, (code) => {
      const char = String.fromCharCode(parseInt(code.slice(1), 16));
      return /[A-Za-z0-9\-._~]/.test(char) ? char : code.toUpperCase();
    });
}

/** "*" matches anything and a final "$" the end. Written without a regex, so a hostile pattern cannot be slow. */
function matches(pattern: string, path: string): boolean {
  const toEnd = pattern.endsWith("$");
  const parts = (toEnd ? pattern.slice(0, -1) : pattern).split("*");
  if (!path.startsWith(parts[0])) return false;
  if (parts.length === 1) return !toEnd || path === parts[0];
  let at = parts[0].length;
  const last = parts.length - 1;
  for (let i = 1; i < last; i++) {
    const found = path.indexOf(parts[i], at);
    if (found < 0) return false;
    at = found + parts[i].length;
  }
  return toEnd
    ? path.length - parts[last].length >= at && path.endsWith(parts[last])
    : path.indexOf(parts[last], at) >= 0;
}

/** Rules for this crawler (RFC 9309): its own group if there is one, otherwise the "*" group. */
export function parseRobots(text: string): RobotsRules {
  const groups = new Map<string, RobotsRules>();
  let agents: string[] = [];
  let inRules = false;
  for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*/, "");
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      if (inRules) agents = [];
      inRules = false;
      const agent = value.split("/")[0].trim().toLowerCase();
      agents.push(agent);
      if (!groups.has(agent)) groups.set(agent, { rules: [], crawlDelayMs: 0 });
      continue;
    }
    if (field !== "allow" && field !== "disallow" && field !== "crawl-delay") continue;
    inRules = true;
    for (const agent of agents) {
      const group = groups.get(agent)!;
      if (field === "crawl-delay") {
        const seconds = Number(value);
        if (seconds > 0) group.crawlDelayMs = Math.min(seconds * 1000, MAX_CRAWL_DELAY_MS);
      } else if (value) {
        group.rules.push({ allow: field === "allow", pattern: canonical(value) });
      }
    }
  }
  return groups.get(CRAWLER_NAME.toLowerCase()) ?? groups.get("*") ?? ALLOW_ALL;
}

/** The longest matching rule decides; Allow wins a tie. */
export function isAllowed(robots: RobotsRules, url: URL): boolean {
  const path = canonical(url.pathname + url.search);
  let best: Rule | null = null;
  for (const rule of robots.rules) {
    if (!matches(rule.pattern, path)) continue;
    const length = best?.pattern.length ?? -1;
    if (rule.pattern.length > length || (rule.allow && rule.pattern.length === length)) best = rule;
  }
  return best?.allow ?? true;
}

/**
 * Reads a site's robots.txt. A missing file (4xx) allows everything. Throws when the site
 * has a server error or cannot be reached: the rules are unknown then, so nothing may be crawled.
 */
export async function fetchRobots(
  origin: string,
  options: { timeoutMs: number; signal?: AbortSignal }
): Promise<RobotsRules> {
  const res = await safeGet(`${origin}/robots.txt`, {
    ...options,
    maxBytes: MAX_ROBOTS_BYTES,
    headers: { "User-Agent": CRAWLER_USER_AGENT, Accept: "text/plain,*/*;q=0.5" },
  });
  if (res.status === 429 || res.status >= 500) throw badGateway(`It returned HTTP ${res.status}.`);
  return res.status >= 200 && res.status < 300 ? parseRobots(res.body) : ALLOW_ALL;
}
