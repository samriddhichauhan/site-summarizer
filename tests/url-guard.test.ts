import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";

import dns from "node:dns";
import {
  assertPublicUrl,
  isBlockedIp,
  parseHttpUrl,
  safeLookup,
  UrlSafetyError,
} from "@/lib/security/url-guard";

type LookupFn = (host: string, opts: unknown) => Promise<{ address: string; family: number }[]>;
let lookupMock: ReturnType<typeof vi.fn<LookupFn>>;

describe("isBlockedIp", () => {
  it.each([
    "127.0.0.1",
    "127.1.2.3",
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254", // cloud metadata
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "::ffff:127.0.0.1", // IPv4-mapped loopback
    "::ffff:7f00:1", // same, hex form
    "::ffff:10.0.0.1",
    "::ffff:0.0.0.0",
    "64:ff9b::a9fe:a9fe", // NAT64 of 169.254.169.254
    "not-an-ip",
  ])("blocks %s", (ip) => {
    expect(isBlockedIp(ip)).toBe(true);
  });

  it.each(["1.1.1.1", "93.184.215.14", "8.8.8.8", "2606:4700:4700::1111", "::ffff:1.1.1.1"])(
    "allows public %s",
    (ip) => {
      expect(isBlockedIp(ip)).toBe(false);
    }
  );
});

describe("parseHttpUrl", () => {
  it.each([
    ["http://localhost/", "local"],
    ["http://LOCALHOST:3000/admin", "local"],
    ["http://foo.localhost/", "local"],
    ["http://printer.local/", "local"],
    ["http://metadata.google.internal/computeMetadata/v1/", "local"],
    ["http://127.0.0.1:8080/", "local"],
    ["http://2130706433/", "local"], // decimal form of 127.0.0.1
    ["http://0x7f.0.0.1/", "local"], // hex form
    ["http://[::1]/", "local"],
    ["http://[::ffff:169.254.169.254]/", "local"],
    ["http://169.254.169.254/latest/meta-data/", "local"],
    ["http://10.1.2.3/", "local"],
    ["file:///etc/passwd", "http"],
    ["ftp://example.com/", "http"],
    ["javascript:alert(1)", "http"],
    ["gopher://example.com/", "http"],
    ["https://user:pass@example.com/", "credentials"],
    ["not a url", "Invalid URL"],
  ])("rejects %s", (url, messagePart) => {
    expect(() => parseHttpUrl(url)).toThrow(UrlSafetyError);
    expect(() => parseHttpUrl(url)).toThrow(new RegExp(messagePart, "i"));
  });

  it("rejects non-strings and over-long URLs", () => {
    expect(() => parseHttpUrl(undefined)).toThrow(UrlSafetyError);
    expect(() => parseHttpUrl(42)).toThrow(UrlSafetyError);
    expect(() => parseHttpUrl(`https://example.com/${"a".repeat(3000)}`)).toThrow(/at most/);
  });

  it("accepts ordinary public URLs", () => {
    expect(parseHttpUrl(" https://example.com/page?q=1 ").href).toBe("https://example.com/page?q=1");
    expect(parseHttpUrl("http://1.1.1.1/").hostname).toBe("1.1.1.1");
  });

  it("returns a 400 error", () => {
    try {
      parseHttpUrl("http://localhost/");
    } catch (err) {
      expect((err as UrlSafetyError).status).toBe(400);
      expect((err as UrlSafetyError).code).toBe("unsafe_url");
    }
  });
});

describe("assertPublicUrl (DNS)", () => {
  beforeEach(() => {
    lookupMock = vi.fn<LookupFn>();
    vi.spyOn(dns.promises, "lookup").mockImplementation(lookupMock as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it("rejects a public-looking host that resolves to a private address", async () => {
    lookupMock.mockResolvedValue([{ address: "10.0.0.7", family: 4 }]);
    await expect(assertPublicUrl("https://internal-looking.example.com/")).rejects.toThrow(UrlSafetyError);
  });

  it("rejects when any of several answers is private", async () => {
    lookupMock.mockResolvedValue([
      { address: "93.184.215.14", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]);
    await expect(assertPublicUrl("https://mixed.example.com/")).rejects.toThrow(UrlSafetyError);
  });

  it("accepts a host whose answers are all public", async () => {
    lookupMock.mockResolvedValue([{ address: "93.184.215.14", family: 4 }]);
    await expect(assertPublicUrl("https://example.com/")).resolves.toBeInstanceOf(URL);
  });

  it("reports DNS failures as a 422 without internal details", async () => {
    lookupMock.mockImplementation(async () => {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND internal.corp"), { code: "ENOTFOUND" });
    });
    const err = await assertPublicUrl("https://no-such-host.example/").catch((e) => e);
    expect(err).toMatchObject({ status: 422, code: "dns_failure" });
    expect(err.message).not.toContain("internal.corp");
  });

  it("does not resolve IP literals", async () => {
    await assertPublicUrl("http://1.1.1.1/");
    expect(lookupMock).not.toHaveBeenCalled();
  });
});

describe("safeLookup (connect-time check against DNS rebinding)", () => {
  it("refuses a private answer at connect time", async () => {
    const spy = vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: unknown, cb: (e: null, a: unknown) => void) => {
      cb(null, [{ address: "192.168.0.10", family: 4 }]);
    }) as never);
    const err = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
      safeLookup("rebind.example.com", { all: true }, (e) => resolve(e))
    );
    expect(err?.code).toBe("EBLOCKEDADDRESS");
    spy.mockRestore();
  });

  it("passes public answers through in both callback forms", async () => {
    const spy = vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: unknown, cb: (e: null, a: unknown) => void) => {
      cb(null, [{ address: "93.184.215.14", family: 4 }]);
    }) as never);
    const all = await new Promise<unknown>((resolve) =>
      safeLookup("example.com", { all: true }, (_e, addresses) => resolve(addresses))
    );
    expect(all).toEqual([{ address: "93.184.215.14", family: 4 }]);
    const single = await new Promise<unknown[]>((resolve) =>
      safeLookup("example.com", {}, (_e, address, family) => resolve([address, family]))
    );
    expect(single).toEqual(["93.184.215.14", 4]);
    spy.mockRestore();
  });

  it("refuses blocked host names without a DNS query", async () => {
    const spy = vi.spyOn(dns, "lookup");
    const err = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
      safeLookup("localhost", {}, (e) => resolve(e))
    );
    expect(err?.code).toBe("EBLOCKEDADDRESS");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
