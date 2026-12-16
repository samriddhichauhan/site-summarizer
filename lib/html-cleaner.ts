import * as cheerio from "cheerio";

/**
 * Removes page furniture (navigation, cookie banners, ads, share widgets,
 * hidden elements, ...) so that only the page's own content is left for
 * Readability and for structured extraction.
 */

// Elements that never carry page content.
const NON_CONTENT_TAGS = [
  "script:not([type='application/ld+json'])",
  "style",
  "noscript",
  "template",
  "iframe",
  "object",
  "embed",
  "canvas",
  "svg",
  "link",
  "meta:not([name]):not([property])",
].join(",");

// Structural boilerplate. Only removed from the page text, never from the
// article parse (Readability decides about those itself).
const BOILERPLATE_TAGS = "nav,footer,aside,form,dialog,[role='navigation'],[role='banner'],[role='contentinfo'],[role='search'],[role='dialog'],[role='complementary']";

// Class / id tokens that identify ads, consent banners, share bars and similar.
// Matched against whole tokens (split on - _ space) so "header" or "reader" never
// match "ad", and "advertisement" is matched explicitly.
const NOISE_TOKENS = new Set([
  "ad", "ads", "adsbygoogle", "advert", "advertisement", "advertising", "sponsored", "sponsor", "promo",
  "cookie", "cookies", "consent", "gdpr", "cmp", "onetrust",
  "newsletter", "subscribe", "subscription", "signup", "paywall",
  "popup", "modal", "overlay", "lightbox",
  "share", "sharing", "social", "sharebar",
  "breadcrumb", "breadcrumbs", "skiplink",
  "related", "recommended", "outbrain", "taboola",
  "comments", "comment", "disqus",
]);

function hasNoiseToken(value: string | undefined): boolean {
  if (!value) return false;
  return value
    .toLowerCase()
    .split(/[\s_-]+/)
    .some((token) => NOISE_TOKENS.has(token));
}

function isHidden(el: { attribs?: Record<string, string> }): boolean {
  const a = el.attribs || {};
  if ("hidden" in a) return true;
  if (a["aria-hidden"] === "true") return true;
  const style = (a.style || "").replace(/\s+/g, "").toLowerCase();
  return style.includes("display:none") || style.includes("visibility:hidden");
}

/** Removes non-content elements in place. Returns the number of nodes removed. */
export function stripNoise($: cheerio.CheerioAPI, opts: { boilerplate?: boolean } = {}): number {
  let removed = 0;
  const drop = (sel: { length: number; remove: () => unknown }) => {
    removed += sel.length;
    sel.remove();
  };

  drop($(NON_CONTENT_TAGS));
  $("*").contents().each((_, node) => {
    if (node.type === "comment") $(node).remove();
  });

  const noisy = $("body *").filter((_, el) => {
    if (el.type !== "tag") return false;
    const tag = el.tagName.toLowerCase();
    // Never drop the document skeleton or the main content container itself.
    if (tag === "main" || tag === "article" || tag === "html" || tag === "body") return false;
    return isHidden(el) || hasNoiseToken(el.attribs.class) || hasNoiseToken(el.attribs.id);
  });
  drop(noisy);

  if (opts.boilerplate) drop($(BOILERPLATE_TAGS));
  return removed;
}

/** HTML ready for Readability: non-content tags, hidden nodes and ad/consent widgets removed. */
export function cleanHtmlForReadability(html: string): string {
  const $ = cheerio.load(html);
  stripNoise($);
  return $.html();
}

/**
 * Visible text of the whole page with navigation and other boilerplate
 * removed, keeping block structure as line breaks. Used for listing pages
 * (products, jobs) where Readability would keep only one "article".
 */
export function extractPageText(html: string): string {
  const $ = cheerio.load(html);
  stripNoise($, { boilerplate: true });
  const selector = $("main").length === 1 ? "main" : "body";
  const root = $(selector).length ? $(selector).first() : $("html").first();

  // Block elements become line breaks so separate items stay on separate lines.
  root.find("br").replaceWith("\n");
  root
    .find("p,div,li,tr,h1,h2,h3,h4,h5,h6,section,article,header,dt,dd,blockquote,pre,figure,figcaption,table,ul,ol")
    .each((_, el) => {
      $(el).prepend("\n").append("\n");
    });
  root.find("td,th").each((_, el) => {
    $(el).append(" | ");
  });

  // One block per line: listing items stay separate without blank-line padding.
  return normalizeText(root.text()).replace(/\n{2,}/g, "\n");
}

/**
 * Whitespace and junk-character normalization. Collapses runs of blank lines,
 * strips zero-width characters, and removes lines repeated back-to-back
 * (common with duplicated mobile/desktop markup).
 */
export function normalizeText(text: string): string {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/[​-‍﻿­]/g, "")
    .replace(/ /g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v]+/g, " ").replace(/(\s*\|\s*)+$/, "").trim());

  const out: string[] = [];
  for (const line of lines) {
    if (line === "") {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      continue;
    }
    if (out.length > 0 && out[out.length - 1] === line) continue;
    // Same line repeated with only a blank line between: drop the repeat and the gap.
    if (out.length > 1 && out[out.length - 1] === "" && out[out.length - 2] === line) {
      out.pop();
      continue;
    }
    out.push(line);
  }
  return out.join("\n").trim();
}
