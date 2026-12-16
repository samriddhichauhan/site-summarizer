import { BlockList, isIP } from "node:net";
import dns, { type LookupAddress } from "node:dns";
import { ApiError } from "@/lib/api/errors";

/**
 * SSRF protection for every URL the server fetches on a user's behalf
 * (scraper, crawler, site monitor, workflows, webhooks, headless browser).
 *
 * Two layers:
 *  1. `assertPublicUrl` validates a URL up front: http(s) only, no embedded
 *     credentials, no local/internal host names, and every DNS answer must be
 *     a public address.
 *  2. `safeLookup` is plugged into the HTTP agents, so the address is checked
 *     again at connect time. This closes DNS-rebinding gaps between layer 1
 *     and the real connection.
 */

export const MAX_URL_LENGTH = 2048;
export const BLOCKED_URL_MESSAGE =
  "This URL points to a local, private, or internal network address and cannot be fetched.";

export class UrlSafetyError extends ApiError {
  constructor(message: string) {
    super(400, "unsafe_url", message);
    this.name = "UrlSafetyError";
  }
}

const blockList = new BlockList();
const IPV4_BLOCKED: [string, number][] = [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata (169.254.169.254)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];
const IPV6_BLOCKED: [string, number][] = [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["100::", 64], // discard-only
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // deprecated site-local
  ["ff00::", 8], // multicast
];
for (const [net, prefix] of IPV4_BLOCKED) blockList.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of IPV6_BLOCKED) blockList.addSubnet(net, prefix, "ipv6");

const BLOCKED_HOSTNAMES = new Set(["localhost", "metadata", "instance-data", "kubernetes"]);
const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".localdomain", ".internal", ".intranet", ".lan", ".home.arpa"];

/** Expand an IPv6 string into 16 bytes, or null when it is not valid IPv6. */
function ipv6ToBytes(address: string): number[] | null {
  let addr = address.split("%")[0];
  let tail: number[] = [];
  const lastColon = addr.lastIndexOf(":");
  const maybeV4 = addr.slice(lastColon + 1);
  if (isIP(maybeV4) === 4) {
    tail = maybeV4.split(".").map(Number);
    const hi = ((tail[0] << 8) | tail[1]).toString(16);
    const lo = ((tail[2] << 8) | tail[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const bytes: number[] = [];
  for (const g of groups) {
    const n = parseInt(g || "0", 16);
    if (Number.isNaN(n) || n < 0 || n > 0xffff) return null;
    bytes.push(n >> 8, n & 0xff);
  }
  return bytes.length === 16 ? bytes : null;
}

/** IPv4 address embedded in an IPv4-mapped, IPv4-compatible or NAT64 IPv6 address. */
function embeddedIpv4(address: string): string | null {
  const b = ipv6ToBytes(address);
  if (!b) return null;
  const v4 = () => `${b[12]}.${b[13]}.${b[14]}.${b[15]}`;
  const zero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
  if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return v4(); // ::ffff:a.b.c.d
  if (zero(0, 12)) return v4(); // ::a.b.c.d (deprecated compatible form)
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zero(4, 12)) return v4(); // 64:ff9b::/96
  return null;
}

/** True when the address is not a public unicast IP (or is not an IP at all). */
export function isBlockedIp(address: string): boolean {
  const clean = address.replace(/^\[|\]$/g, "").split("%")[0];
  const family = isIP(clean);
  if (family === 4) return blockList.check(clean, "ipv4");
  if (family === 6) {
    const v4 = embeddedIpv4(clean);
    if (v4 && blockList.check(v4, "ipv4")) return true;
    return blockList.check(clean, "ipv6");
  }
  return true;
}

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  return BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

function bareHost(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
}

/**
 * Synchronous checks (no DNS): scheme, length, credentials, host name and IP
 * literals. Returns the parsed URL.
 */
export function parseHttpUrl(raw: unknown, field = "url"): URL {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new UrlSafetyError(`'${field}' must be a non-empty URL string.`);
  }
  const input = raw.trim();
  if (input.length > MAX_URL_LENGTH) {
    throw new UrlSafetyError(`'${field}' must be at most ${MAX_URL_LENGTH} characters.`);
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new UrlSafetyError("Invalid URL format. Please provide a full URL (e.g. https://example.com).");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UrlSafetyError("Only http:// and https:// URLs are allowed.");
  }
  if (url.username || url.password) {
    throw new UrlSafetyError("URLs with embedded credentials are not allowed.");
  }

  const host = bareHost(url);
  if (isBlockedHostname(host)) throw new UrlSafetyError(BLOCKED_URL_MESSAGE);
  if (isIP(host) && isBlockedIp(host)) throw new UrlSafetyError(BLOCKED_URL_MESSAGE);

  return url;
}

/** Full check, including DNS resolution of the host name. */
export async function assertPublicUrl(raw: unknown, field = "url"): Promise<URL> {
  const url = parseHttpUrl(raw, field);
  const host = bareHost(url);
  if (isIP(host)) return url;

  let addresses: LookupAddress[];
  try {
    addresses = await dns.promises.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new ApiError(422, "dns_failure", `Could not resolve the host name "${host}".`);
  }
  if (addresses.length === 0 || addresses.some((a) => isBlockedIp(a.address))) {
    throw new UrlSafetyError(BLOCKED_URL_MESSAGE);
  }
  return url;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number
) => void;

/**
 * Drop-in replacement for dns.lookup for http(s).Agent. Refuses to hand a
 * non-public address to the socket, which defeats DNS rebinding.
 */
export function safeLookup(
  hostname: string,
  options: dns.LookupOptions | number | LookupCallback,
  callback?: LookupCallback
): void {
  const cb = (typeof options === "function" ? options : callback) as LookupCallback;
  const opts: dns.LookupOptions =
    typeof options === "object" && options !== null
      ? options
      : typeof options === "number"
        ? { family: options }
        : {};

  if (isBlockedHostname(hostname)) {
    const err = Object.assign(new Error(BLOCKED_URL_MESSAGE), { code: "EBLOCKEDADDRESS" });
    cb(err, "", 0);
    return;
  }

  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) {
      cb(err, "", 0);
      return;
    }
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some((a) => isBlockedIp(a.address))) {
      const blocked = Object.assign(new Error(BLOCKED_URL_MESSAGE), { code: "EBLOCKEDADDRESS" });
      cb(blocked, "", 0);
      return;
    }
    if (opts.all) cb(null, list);
    else cb(null, list[0].address, list[0].family);
  });
}
