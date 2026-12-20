const MAX_URL_LENGTH = 2048;

/** Query parameters that track visitors or sessions and do not change the page. */
const NOISE_PARAMS =
  /^(utm_\w+|gclid|dclid|fbclid|msclkid|yclid|mc_[ce]id|igshid|_ga|_gl|ref_src|phpsessid|jsessionid|sessionid)$/i;

const FILE_EXTENSIONS =
  /\.(7z|avi|avif|bin|bmp|bz2|css|csv|dmg|docx?|eot|epub|exe|flac|gif|gz|ico|iso|jar|jpe?g|js|json|m4[av]|mjs|mkv|mov|mp[34]|mpe?g|msi|ogg|otf|pdf|png|pptx?|rar|rss|svg|tar|tgz|tiff?|ttf|wasm|wav|webm|webp|wmv|woff2?|xlsx?|xml|zip)$/i;

const MAX_PATH_SEGMENTS = 20;
const MAX_REPEATED_SEGMENT = 3;

/** The address that is requested: no fragment and no tracking parameters. */
export function cleanUrl(raw: string | URL): URL {
  const url = new URL(raw);
  url.hash = "";
  for (const name of [...url.searchParams.keys()]) {
    if (NOISE_PARAMS.test(name)) url.searchParams.delete(name);
  }
  return url;
}

const siteOf = (url: URL) => url.host.replace(/^www\./, "");

/** Equal for addresses that show the same page: http/https, www, trailing slash and parameter order are ignored. */
export function urlKey(raw: string | URL): string {
  const url = cleanUrl(raw);
  url.searchParams.sort();
  const path = url.pathname.replace(/\/{2,}/g, "/").replace(/(?<=.)\/$/, "");
  return `${siteOf(url)}${path}${url.search}`;
}

/** Same host, with or without "www.". Other subdomains are other sites. */
export function isSameSite(a: string | URL, b: string | URL): boolean {
  return siteOf(new URL(a)) === siteOf(new URL(b));
}

/**
 * False for files, and for addresses typical of endless link loops, such as
 * /a/b/a/b/a/b created by a broken relative link.
 */
export function isCrawlable(url: URL): boolean {
  if (url.href.length > MAX_URL_LENGTH || url.username || url.password) return false;
  if (FILE_EXTENSIONS.test(url.pathname)) return false;
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length > MAX_PATH_SEGMENTS) return false;
  const seen = new Map<string, number>();
  for (const segment of segments) {
    const count = (seen.get(segment) ?? 0) + 1;
    if (count >= MAX_REPEATED_SEGMENT) return false;
    seen.set(segment, count);
  }
  return true;
}
