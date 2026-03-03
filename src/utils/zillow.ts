import { SearchParams } from "../db/schema";

export function buildZillowSearchUrl(params: SearchParams): string {
  const normalized = params.location.trim().replace(/\s+/g, "-");
  const url = new URL(`https://www.zillow.com/homes/${normalized}_rb/`);

  if (params.minPrice) url.searchParams.set("minPrice", String(params.minPrice));
  if (params.maxPrice) url.searchParams.set("maxPrice", String(params.maxPrice));
  if (params.beds) url.searchParams.set("beds", String(params.beds));
  if (params.baths) url.searchParams.set("baths", String(params.baths));
  if (params.propertyType) url.searchParams.set("propertyType", params.propertyType);

  return url.toString();
}

export function canonicalizeUrl(url: string): string {
  return url.split("?")[0].replace(/\/$/, "");
}
