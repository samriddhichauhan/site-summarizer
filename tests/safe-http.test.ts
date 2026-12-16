import { afterEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import axios from "axios";
import { safeGet, safePostJson, safeRequest, toFetchError } from "@/lib/security/safe-http";
import { UrlSafetyError } from "@/lib/security/url-guard";

afterEach(() => vi.restoreAllMocks());

describe("safeGet", () => {
  it("never connects to a loopback server", async () => {
    let hits = 0;
    const server = http.createServer((_req, res) => {
      hits++;
      res.end("secret internal data");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      await expect(safeGet(`http://127.0.0.1:${port}/`)).rejects.toThrow(UrlSafetyError);
      await expect(safeGet(`http://localhost:${port}/`)).rejects.toThrow(UrlSafetyError);
      expect(hits).toBe(0);
    } finally {
      server.close();
    }
  });

  it("re-validates every redirect hop and refuses a redirect to cloud metadata", async () => {
    const get = vi.spyOn(axios, "get").mockResolvedValueOnce({
      status: 302,
      headers: { location: "http://169.254.169.254/latest/meta-data/" },
      data: "",
    } as never);
    await expect(safeGet("http://1.1.1.1/start")).rejects.toThrow(UrlSafetyError);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe("http://1.1.1.1/start");
  });

  it("follows public redirects itself, with axios redirects disabled", async () => {
    const get = vi
      .spyOn(axios, "get")
      .mockResolvedValueOnce({ status: 301, headers: { location: "/next" }, data: "" } as never)
      .mockResolvedValueOnce({ status: 200, headers: {}, data: "<html>ok</html>" } as never);
    const res = await safeGet("http://1.1.1.1/start");
    expect(res.url).toBe("http://1.1.1.1/next");
    expect(res.body).toContain("ok");
    for (const call of get.mock.calls) {
      const config = call[1] as { maxRedirects: number; proxy: boolean; maxContentLength: number };
      expect(config.maxRedirects).toBe(0);
      expect(config.proxy).toBe(false);
      expect(config.maxContentLength).toBeGreaterThan(0);
    }
  });

  it("stops after too many redirects", async () => {
    vi.spyOn(axios, "get").mockResolvedValue({ status: 302, headers: { location: "/loop" }, data: "" } as never);
    await expect(safeGet("http://1.1.1.1/", { maxRedirects: 2 })).rejects.toMatchObject({ code: "too_many_redirects" });
  });
});

describe("safeRequest (headless browser traffic)", () => {
  it("refuses a redirect to a private address", async () => {
    vi.spyOn(axios, "request").mockResolvedValueOnce({
      status: 307,
      headers: { location: "http://10.0.0.5/admin" },
      data: new ArrayBuffer(0),
    } as never);
    await expect(safeRequest("http://1.1.1.1/")).rejects.toThrow(UrlSafetyError);
  });
});

describe("safePostJson (webhooks)", () => {
  it("refuses private webhook targets without sending", async () => {
    const post = vi.spyOn(axios, "post");
    await expect(safePostJson("http://192.168.1.10/hook", { a: 1 })).rejects.toThrow(UrlSafetyError);
    await expect(safePostJson("http://localhost:9000/hook", { a: 1 })).rejects.toThrow(UrlSafetyError);
    expect(post).not.toHaveBeenCalled();
  });

  it("does not follow redirects and reports non-2xx as 502", async () => {
    const post = vi.spyOn(axios, "post").mockResolvedValue({ status: 302, headers: {}, data: "" } as never);
    await expect(safePostJson("http://1.1.1.1/hook", {})).rejects.toMatchObject({ status: 502 });
    expect((post.mock.calls[0][2] as { maxRedirects: number }).maxRedirects).toBe(0);
  });
});

describe("toFetchError", () => {
  it("maps network errors to client-safe messages", () => {
    expect(toFetchError({ code: "ECONNABORTED", message: "timeout of 25000ms exceeded" }).status).toBe(504);
    expect(toFetchError({ code: "ENOTFOUND", message: "getaddrinfo ENOTFOUND internal.corp" }).message).not.toContain(
      "internal.corp"
    );
    expect(toFetchError({ code: "EBLOCKEDADDRESS", message: "x" })).toBeInstanceOf(UrlSafetyError);
    expect(toFetchError({ message: "maxContentLength size of 10485760 exceeded" }).code).toBe("response_too_large");
    expect(toFetchError(new Error("weird internal failure at /srv/app")).message).toBe("Failed to fetch the requested URL.");
  });
});
