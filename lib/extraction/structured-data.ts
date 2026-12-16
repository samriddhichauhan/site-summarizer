import { SchemaType } from "./schemas";

/**
 * Reads products and job postings from the page's own schema.org JSON-LD.
 * This is data the website itself published, so it needs no AI and cannot be
 * hallucinated. Output objects use the same field names the validators accept.
 */

type Node = Record<string, unknown>;

function isNode(value: unknown): value is Node {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function types(node: Node): string[] {
  const t = node["@type"];
  const list = Array.isArray(t) ? t : [t];
  return list.filter((x): x is string => typeof x === "string").map((x) => x.replace(/^https?:\/\/schema\.org\//, ""));
}

/** Every object in the JSON-LD blocks, including @graph members and ItemList entries. */
function collectNodes(jsonLd: unknown[]): Node[] {
  const out: Node[] = [];
  const seen = new Set<unknown>();
  const visit = (value: unknown, depth: number) => {
    if (depth > 8 || value === null || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach((v) => visit(v, depth + 1));
      return;
    }
    const node = value as Node;
    out.push(node);
    if (node["@graph"]) visit(node["@graph"], depth + 1);
    if (node.itemListElement) visit(node.itemListElement, depth + 1);
    if (node.item) visit(node.item, depth + 1);
    if (node.mainEntity) visit(node.mainEntity, depth + 1);
    if (node.hasVariant) visit(node.hasVariant, depth + 1);
  };
  visit(jsonLd, 0);
  return out;
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function nameOf(value: unknown): unknown {
  const v = first(value);
  return isNode(v) ? v.name : v;
}

function productFromNode(node: Node): Node {
  const offers = first(node.offers);
  const offer = isNode(offers) ? offers : {};
  const rating = isNode(node.aggregateRating) ? node.aggregateRating : {};
  const priceSpec = isNode(first(offer.priceSpecification)) ? (first(offer.priceSpecification) as Node) : {};
  const price = offer.price ?? offer.lowPrice ?? priceSpec.price ?? offer.highPrice;
  const availability = typeof offer.availability === "string" ? offer.availability.replace(/^https?:\/\/schema\.org\//, "") : undefined;
  return {
    name: node.name,
    price: typeof price === "number" || typeof price === "string" ? String(price) : undefined,
    currency: offer.priceCurrency ?? priceSpec.priceCurrency,
    rating: rating.ratingValue !== undefined ? String(rating.ratingValue) : undefined,
    bestRating: rating.bestRating,
    ratingCount: rating.ratingCount ?? rating.reviewCount,
    image: first(node.image),
    url: node.url ?? offer.url,
    brand: nameOf(node.brand),
    availability: availability?.replace(/([a-z])([A-Z])/g, "$1 $2"),
    sku: node.sku ?? node.mpn ?? node.gtin13 ?? node.gtin,
  };
}

function locationOf(node: Node): string | undefined {
  const locations = Array.isArray(node.jobLocation) ? node.jobLocation : node.jobLocation ? [node.jobLocation] : [];
  const parts = locations
    .map((loc) => {
      const address = isNode(loc) && isNode(loc.address) ? loc.address : isNode(loc) ? loc : {};
      return [address.addressLocality, address.addressRegion, nameOf(address.addressCountry)]
        .filter((x): x is string => typeof x === "string" && x.trim() !== "")
        .join(", ");
    })
    .filter(Boolean);
  const remote = node.jobLocationType === "TELECOMMUTE";
  if (parts.length === 0) return remote ? "Remote" : undefined;
  return remote ? `${parts.join("; ")} (Remote)` : parts.join("; ");
}

function salaryOf(node: Node): string | undefined {
  const base = isNode(node.baseSalary) ? node.baseSalary : null;
  if (!base) return typeof node.baseSalary === "string" ? node.baseSalary : undefined;
  const value = isNode(base.value) ? base.value : { value: base.value };
  const currency = typeof base.currency === "string" ? `${base.currency} ` : "";
  const unit = typeof value.unitText === "string" ? ` per ${value.unitText.toLowerCase()}` : "";
  if (value.minValue !== undefined && value.maxValue !== undefined) {
    return `${currency}${value.minValue} - ${currency}${value.maxValue}${unit}`;
  }
  const single = value.value ?? value.minValue ?? value.maxValue;
  return single !== undefined ? `${currency}${single}${unit}` : undefined;
}

function jobFromNode(node: Node): Node {
  return {
    title: node.title ?? node.name,
    company: nameOf(node.hiringOrganization),
    location: locationOf(node),
    remote: node.jobLocationType === "TELECOMMUTE" ? true : undefined,
    salary: salaryOf(node),
    employmentType: node.employmentType,
    datePosted: node.datePosted,
    url: node.url,
  };
}

/** Raw (unvalidated) records for the requested schema type found in the page's JSON-LD. */
export function recordsFromJsonLd(type: SchemaType, jsonLd: unknown[] | undefined): Node[] {
  if (!jsonLd || jsonLd.length === 0 || type === "generic") return [];
  const wanted = type === "product" ? ["Product", "ProductGroup", "IndividualProduct"] : ["JobPosting"];
  return collectNodes(jsonLd)
    .filter((n) => types(n).some((t) => wanted.includes(t)))
    .map((n) => (type === "product" ? productFromNode(n) : jobFromNode(n)));
}
