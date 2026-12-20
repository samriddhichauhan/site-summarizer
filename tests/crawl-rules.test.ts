import { describe, expect, it } from "vitest";
import { isAllowed, parseRobots } from "@/lib/crawl/robots";
import { cleanUrl, isCrawlable, isSameSite, urlKey } from "@/lib/crawl/urls";

const allowed = (robots: string, path: string) => isAllowed(parseRobots(robots), new URL(path, "https://example.com"));

describe("robots.txt rules", () => {
  it.each([
    ["User-agent: *\nDisallow: /", "/a", false],
    ["User-agent: *\nDisallow:", "/a", true],
    ["", "/a", true],
    ["User-agent: OtherBot\nDisallow: /", "/a", true],
    ["User-agent: *\nDisallow: /\n\nUser-agent: dataforgebot\nAllow: /", "/a", true],
    ["User-agent: *\nAllow: /\n\nUser-agent: DataForgeBot/1.0\nDisallow: /x", "/x", false],
    ["User-agent: A\nUser-agent: *\nDisallow: /x", "/x", false],
    ["User-agent: *\nDisallow: /a\nAllow: /a/b", "/a/b/c", true],
    ["User-agent: *\nDisallow: /a\nAllow: /a", "/a", true],
    ["User-agent: *\nDisallow: /*.php$", "/x/y.php", false],
    ["User-agent: *\nDisallow: /*.php$", "/x/y.php?a=1", true],
    ["User-agent: *\nDisallow: /*?sort=", "/list?sort=up", false],
    ["User-agent: *\nDisallow: /a*b*c", "/a-b-", true],
    ["User-agent: *\nDisallow: /%7Ejoe", "/~joe/x", false],
    ["User-agent: *\nDisallow: /caf\u00e9", "/caf%c3%a9", false],
    ["\uFEFFUSER-AGENT: * # all\r\nDISALLOW: /x # no\r\n", "/x", false],
  ])("%j on %s: allowed is %s", (robots, path, expected) => {
    expect(allowed(robots, path)).toBe(expected);
  });

  it("is fast on a hostile pattern", () => {
    const started = Date.now();
    allowed(`User-agent: *\nDisallow: /${"*a".repeat(2000)}$`, `/${"a".repeat(1900)}b`);
    expect(Date.now() - started).toBeLessThan(200);
  });

  it("reads Crawl-delay and caps it", () => {
    expect(parseRobots("User-agent: *\nCrawl-delay: 2.5").crawlDelayMs).toBe(2500);
    expect(parseRobots("User-agent: *\nCrawl-delay: 99999").crawlDelayMs).toBe(300_000);
    expect(parseRobots("User-agent: *\nCrawl-delay: soon").crawlDelayMs).toBe(0);
  });
});

describe("addresses", () => {
  it("gives one key to spellings of the same page and different keys to different pages", () => {
    const key = urlKey("https://example.com/a?x=1&y=2");
    for (const same of ["http://www.example.com/a/?y=2&x=1#top", "https://EXAMPLE.com:443//a?x=1&utm_campaign=z&y=2"]) {
      expect(urlKey(same)).toBe(key);
    }
    for (const other of ["https://example.com/A?x=1&y=2", "https://example.com/a?x=1", "https://example.com:8443/a?x=1&y=2"]) {
      expect(urlKey(other)).not.toBe(key);
    }
    expect(cleanUrl("https://example.com/a?utm_source=x#y").href).toBe("https://example.com/a");
  });

  it("treats www as the same site, but not subdomains, ports or lookalikes", () => {
    expect(isSameSite("https://www.example.com/a", "http://example.com")).toBe(true);
    for (const other of ["https://blog.example.com", "https://example.com:8443", "https://example.com.evil.net", "https://notexample.com"]) {
      expect(isSameSite(other, "https://example.com")).toBe(false);
    }
  });

  it("refuses files, credentials and repeating paths", () => {
    for (const bad of ["/a.pdf", "/a.JPG?x=1", "/a/b/a/b/a/b", `/${"a/".repeat(30)}`, `/${"a".repeat(2100)}`]) {
      expect(isCrawlable(new URL(bad, "https://example.com"))).toBe(false);
    }
    expect(isCrawlable(new URL("https://user:pw@example.com/"))).toBe(false);
    for (const good of ["/", "/a.html", "/a/b/a", "/v1.2/notes"]) {
      expect(isCrawlable(new URL(good, "https://example.com"))).toBe(true);
    }
  });
});
