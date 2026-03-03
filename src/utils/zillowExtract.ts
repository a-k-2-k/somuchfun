import { canonicalizeUrl } from "./zillow";

export type ExtractedListingCard = {
  url: string;
  title?: string;
  address?: string;
  priceText?: string;
  bedsText?: string;
  bathsText?: string;
  sqftText?: string;
  zestimateText?: string;
  daysOnMarketText?: string;
  raw?: Record<string, unknown>;
};

export function extractListingCardsFromHtml(
  html: string,
  source: string,
  limit: number
): ExtractedListingCard[] {
  const nextData = extractNextDataJson(html);
  if (!nextData) return [];

  const listResults = findListResults(nextData);
  const cards: ExtractedListingCard[] = [];

  for (const item of listResults) {
    const url = listingUrl(item);
    if (!url) continue;

    cards.push({
      url: canonicalizeUrl(url),
      title: toOptionalString(item.address) ?? toOptionalString(item.streetAddress),
      address: composeAddress(item),
      priceText: toPriceText(item.price, item.unformattedPrice),
      bedsText: toUnitText(item.beds, "bd"),
      bathsText: toUnitText(item.baths, "ba"),
      sqftText: toUnitText(item.area, "sqft"),
      zestimateText: toPriceText(item.zestimate, item.unformattedZestimate),
      daysOnMarketText: toDaysText(item.daysOnZillow),
      raw: {
        source,
        zpid: item.zpid,
        detailUrl: item.detailUrl,
        statusType: item.statusType,
        longitude: item.longitude,
        latitude: item.latitude
      }
    });

    if (cards.length >= limit) break;
  }

  return dedupeByUrl(cards).slice(0, limit);
}

export function extractListingUrlsFromText(text: string): string[] {
  const urls = new Set<string>();
  const regex = /https:\/\/www\.zillow\.com\/homedetails\/[^"'\s)<>]+/g;
  const matches = text.match(regex) ?? [];
  for (const match of matches) {
    urls.add(canonicalizeUrl(match));
  }
  return Array.from(urls);
}

type ResultShape = {
  zpid?: string | number;
  detailUrl?: string;
  hdpUrl?: string;
  address?: string;
  streetAddress?: string;
  city?: string;
  state?: string;
  zipcode?: string;
  price?: string | number;
  unformattedPrice?: number;
  beds?: string | number;
  baths?: string | number;
  area?: string | number;
  zestimate?: string | number;
  unformattedZestimate?: number;
  daysOnZillow?: string | number;
  statusType?: string;
  longitude?: number;
  latitude?: number;
};

function extractNextDataJson(html: string): unknown | null {
  const scriptMatch = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!scriptMatch?.[1]) return null;

  try {
    return JSON.parse(scriptMatch[1]);
  } catch {
    return null;
  }
}

function findListResults(node: unknown): ResultShape[] {
  const output: ResultShape[] = [];
  const visited = new Set<unknown>();

  const walk = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (visited.has(value)) return;
    visited.add(value);

    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
      return;
    }

    const record = value as Record<string, unknown>;
    const maybeListResults = record.listResults;
    if (Array.isArray(maybeListResults)) {
      for (const item of maybeListResults) {
        if (item && typeof item === "object") {
          output.push(item as ResultShape);
        }
      }
    }

    for (const child of Object.values(record)) {
      walk(child);
    }
  };

  walk(node);
  return output;
}

function listingUrl(item: ResultShape): string | null {
  const raw = toOptionalString(item.detailUrl) ?? toOptionalString(item.hdpUrl);
  if (!raw) return null;
  if (raw.startsWith("http")) return raw;
  if (raw.startsWith("/")) return `https://www.zillow.com${raw}`;
  return `https://www.zillow.com/${raw}`;
}

function composeAddress(item: ResultShape): string | undefined {
  const explicit = toOptionalString(item.address);
  if (explicit) return explicit;

  const parts = [
    toOptionalString(item.streetAddress),
    toOptionalString(item.city),
    toOptionalString(item.state),
    toOptionalString(item.zipcode)
  ].filter((part): part is string => Boolean(part));

  return parts.length > 0 ? parts.join(", ") : undefined;
}

function toOptionalString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  return undefined;
}

function toPriceText(primary: unknown, backup: unknown): string | undefined {
  const direct = toOptionalString(primary);
  if (direct && direct.includes("$")) return direct;

  const candidate =
    (typeof primary === "number" && Number.isFinite(primary) ? primary : undefined) ??
    (typeof backup === "number" && Number.isFinite(backup) ? backup : undefined) ??
    parseNumberish(direct);

  if (candidate === undefined) return undefined;
  return `$${Math.round(candidate).toLocaleString()}`;
}

function toUnitText(value: unknown, unit: string): string | undefined {
  const parsed = parseNumberish(toOptionalString(value));
  if (parsed === undefined) return undefined;
  if (unit === "sqft") return `${Math.round(parsed).toLocaleString()} sqft`;
  return `${parsed} ${unit}`;
}

function toDaysText(value: unknown): string | undefined {
  const parsed = parseNumberish(toOptionalString(value));
  if (parsed === undefined) return undefined;
  return `${Math.round(parsed)} days`;
}

function parseNumberish(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const cleaned = value.replace(/[$,]/g, "");
  const match = cleaned.match(/\d+(\.\d+)?/);
  if (!match) return undefined;
  return Number(match[0]);
}

function dedupeByUrl(cards: ExtractedListingCard[]): ExtractedListingCard[] {
  const seen = new Set<string>();
  const out: ExtractedListingCard[] = [];

  for (const card of cards) {
    if (seen.has(card.url)) continue;
    seen.add(card.url);
    out.push(card);
  }

  return out;
}
