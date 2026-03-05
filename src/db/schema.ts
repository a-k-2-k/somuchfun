import { z } from "zod";

export const runStatusSchema = z.enum(["queued", "running", "completed", "failed"]);
export type RunStatus = z.infer<typeof runStatusSchema>;

export const workflowStepSchema = z.enum([
  "input",
  "scrape",
  "parse",
  "enrich",
  "filter",
  "report"
]);
export type WorkflowStep = z.infer<typeof workflowStepSchema>;

export const propertyTypeSchema = z.enum(["house", "condo", "townhome", "multi_family"]);

export const seedRawListingSchema = z.object({
  url: z.string().url(),
  title: z.string().optional(),
  address: z.string().optional(),
  priceText: z.string().optional(),
  bedsText: z.string().optional(),
  bathsText: z.string().optional(),
  sqftText: z.string().optional(),
  zestimateText: z.string().optional(),
  daysOnMarketText: z.string().optional()
});

export const searchParamsSchema = z.object({
  location: z.string().min(1),
  minPrice: z.number().int().positive().optional(),
  maxPrice: z.number().int().positive().optional(),
  beds: z.number().nonnegative().optional(),
  baths: z.number().nonnegative().optional(),
  propertyType: propertyTypeSchema.optional(),
  limit: z.number().int().min(1).max(250).optional(),
  seedRawListings: z.array(seedRawListingSchema).max(500).optional()
});
export type SearchParams = z.infer<typeof searchParamsSchema>;

export const createRunRequestSchema = searchParamsSchema;
export type CreateRunRequest = z.infer<typeof createRunRequestSchema>;

export const createRunResponseSchema = z.object({
  runId: z.string().uuid(),
  status: runStatusSchema
});
export type CreateRunResponse = z.infer<typeof createRunResponseSchema>;

export const runStatusResponseSchema = z.object({
  runId: z.string().uuid(),
  status: runStatusSchema,
  currentStep: workflowStepSchema.optional(),
  startedAt: z.string().datetime().optional(),
  finishedAt: z.string().datetime().optional(),
  error: z.string().optional()
});
export type RunStatusResponse = z.infer<typeof runStatusResponseSchema>;

export const rawListingCardSchema = z.object({
  url: z.string().url(),
  title: z.string().optional(),
  address: z.string().optional(),
  priceText: z.string().optional(),
  bedsText: z.string().optional(),
  bathsText: z.string().optional(),
  sqftText: z.string().optional(),
  zestimateText: z.string().optional(),
  daysOnMarketText: z.string().optional(),
  raw: z.record(z.unknown()).optional()
});
export type RawListingCard = z.infer<typeof rawListingCardSchema>;

export const listingRecordSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
  canonicalUrl: z.string().url(),
  address: z.string().min(1),
  city: z.string().optional(),
  state: z.string().optional(),
  zip: z.string().optional(),
  price: z.number().nonnegative(),
  beds: z.number().nonnegative().optional(),
  baths: z.number().nonnegative().optional(),
  sqft: z.number().nonnegative().optional(),
  propertyType: propertyTypeSchema.optional(),
  zestimate: z.number().nonnegative().optional(),
  daysOnMarket: z.number().nonnegative().optional(),
  sourceData: z.record(z.unknown()).optional()
});
export type ListingRecord = z.infer<typeof listingRecordSchema>;

export const enrichmentResultSchema = z.object({
  listingId: z.string().uuid(),
  valueScore: z.number().min(0).max(100),
  neighborhoodNotes: z.string(),
  redFlags: z.array(z.string()),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string())
});
export type EnrichmentResult = z.infer<typeof enrichmentResultSchema>;

export const listingScoreSchema = z.object({
  listingId: z.string().uuid(),
  canonicalUrl: z.string().url(),
  address: z.string(),
  valueIndex: z.number(),
  scoreBreakdown: z.object({
    modelScore: z.number(),
    pricePerSqftSignal: z.number(),
    zestimateDeltaSignal: z.number(),
    redFlagPenalty: z.number()
  }),
  summary: z.string()
});
export type ListingScore = z.infer<typeof listingScoreSchema>;

export const marketReportSchema = z.object({
  runId: z.string().uuid(),
  summaryMarkdown: z.string(),
  topPicks: z.array(listingScoreSchema),
  marketInsights: z.array(z.string()),
  generatedAt: z.string().datetime()
});
export type MarketReport = z.infer<typeof marketReportSchema>;

export const workflowStateSchema = z.object({
  runId: z.string().uuid(),
  traceId: z.string().uuid(),
  params: searchParamsSchema,
  rawListings: z.array(rawListingCardSchema).default([]),
  parsedListings: z.array(listingRecordSchema).default([]),
  enrichment: z.array(enrichmentResultSchema).default([]),
  rankedListings: z.array(listingScoreSchema).default([]),
  report: marketReportSchema.optional()
});
export type WorkflowState = z.infer<typeof workflowStateSchema>;

export const reportResponseSchema = z.object({
  runId: z.string().uuid(),
  summaryMarkdown: z.string(),
  topPicks: z.array(listingScoreSchema),
  marketInsights: z.array(z.string()),
  generatedAt: z.string().datetime()
});
export type ReportResponse = z.infer<typeof reportResponseSchema>;
