import { PoolClient } from "pg";
import {
  ListingRecord,
  MarketReport,
  RunStatus,
  SearchParams,
  WorkflowStep
} from "./schema";
import { query, withTransaction } from "./client";
import { newId } from "../utils/hash";

export type RunRow = {
  id: string;
  status: RunStatus;
  current_step: WorkflowStep | null;
  search_params: SearchParams;
  trace_id: string;
  retry_count: number;
  error: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export async function createRun(params: SearchParams, traceId: string): Promise<string> {
  const runId = newId();
  await query(
    `INSERT INTO runs (id, status, search_params, trace_id)
     VALUES ($1, 'queued', $2::jsonb, $3::uuid)`,
    [runId, JSON.stringify(params), traceId]
  );
  return runId;
}

export async function getRun(runId: string): Promise<RunRow | null> {
  const result = await query<RunRow>(
    `SELECT id, status, current_step, search_params, trace_id, retry_count, error,
            started_at, finished_at, created_at, updated_at
     FROM runs
     WHERE id = $1`,
    [runId]
  );
  return result.rows[0] ?? null;
}

export async function markRunQueued(runId: string): Promise<void> {
  await query(
    `UPDATE runs
     SET status = 'queued', current_step = NULL, error = NULL, finished_at = NULL,
         retry_count = retry_count + 1, updated_at = NOW()
     WHERE id = $1`,
    [runId]
  );
}

export async function markRunRunning(runId: string): Promise<void> {
  await query(
    `UPDATE runs
     SET status = 'running', started_at = COALESCE(started_at, NOW()), updated_at = NOW()
     WHERE id = $1`,
    [runId]
  );
}

export async function markRunStep(runId: string, step: WorkflowStep): Promise<void> {
  await query(
    `UPDATE runs
     SET current_step = $2, updated_at = NOW()
     WHERE id = $1`,
    [runId, step]
  );
}

export async function markRunCompleted(runId: string): Promise<void> {
  await query(
    `UPDATE runs
     SET status = 'completed', current_step = 'report', finished_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [runId]
  );
}

export async function markRunFailed(runId: string, error: string): Promise<void> {
  await query(
    `UPDATE runs
     SET status = 'failed', error = $2, finished_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [runId, error]
  );
}

export async function createRunStep(
  runId: string,
  stepName: WorkflowStep,
  input: unknown
): Promise<number> {
  const result = await query<{ id: number }>(
    `INSERT INTO run_steps (run_id, step_name, status, input_json)
     VALUES ($1, $2, 'running', $3::jsonb)
     RETURNING id`,
    [runId, stepName, JSON.stringify(input ?? null)]
  );
  return result.rows[0].id;
}

export async function completeRunStep(stepId: number, output: unknown): Promise<void> {
  await query(
    `UPDATE run_steps
     SET status = 'completed',
         output_json = $2::jsonb,
         finished_at = NOW(),
         duration_ms = (EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000)::int
     WHERE id = $1`,
    [stepId, JSON.stringify(output ?? null)]
  );
}

export async function failRunStep(stepId: number, error: string): Promise<void> {
  await query(
    `UPDATE run_steps
     SET status = 'failed',
         error = $2,
         finished_at = NOW(),
         duration_ms = (EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000)::int
     WHERE id = $1`,
    [stepId, error]
  );
}

export async function upsertVisitedUrls(
  runId: string,
  entries: Array<{ url: string; status: string; contentHash?: string }>
): Promise<void> {
  if (entries.length === 0) return;

  await withTransaction(async (client) => {
    for (const entry of entries) {
      await client.query(
        `INSERT INTO visited_urls (run_id, url, status, content_hash)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (run_id, url)
         DO UPDATE SET status = EXCLUDED.status, content_hash = EXCLUDED.content_hash, last_seen_at = NOW()`,
        [runId, entry.url, entry.status, entry.contentHash ?? null]
      );
    }
  });
}

export async function saveListings(runId: string, listings: ListingRecord[]): Promise<void> {
  if (listings.length === 0) return;

  await withTransaction(async (client) => {
    for (const listing of listings) {
      await upsertListing(client, listing);
      await client.query(
        `INSERT INTO listing_snapshots (id, listing_id, run_id, price, zestimate, days_on_market)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [newId(), listing.id, runId, listing.price, listing.zestimate ?? null, listing.daysOnMarket ?? null]
      );
    }
  });
}

async function upsertListing(client: PoolClient, listing: ListingRecord): Promise<void> {
  await client.query(
    `INSERT INTO listings (
      id, run_id, canonical_url, address, city, state, zip, price, beds, baths,
      sqft, property_type, zestimate, days_on_market, source_json
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
      $11, $12, $13, $14, $15::jsonb
    )
    ON CONFLICT (run_id, canonical_url)
    DO UPDATE SET
      address = EXCLUDED.address,
      city = EXCLUDED.city,
      state = EXCLUDED.state,
      zip = EXCLUDED.zip,
      price = EXCLUDED.price,
      beds = EXCLUDED.beds,
      baths = EXCLUDED.baths,
      sqft = EXCLUDED.sqft,
      property_type = EXCLUDED.property_type,
      zestimate = EXCLUDED.zestimate,
      days_on_market = EXCLUDED.days_on_market,
      source_json = EXCLUDED.source_json,
      updated_at = NOW()`,
    [
      listing.id,
      listing.runId,
      listing.canonicalUrl,
      listing.address,
      listing.city ?? null,
      listing.state ?? null,
      listing.zip ?? null,
      listing.price,
      listing.beds ?? null,
      listing.baths ?? null,
      listing.sqft ?? null,
      listing.propertyType ?? null,
      listing.zestimate ?? null,
      listing.daysOnMarket ?? null,
      JSON.stringify(listing.sourceData ?? null)
    ]
  );
}

export async function saveEmbeddings(
  runId: string,
  rows: Array<{ listingId: string; embedding: number[]; metadata: Record<string, unknown> }>
): Promise<void> {
  if (rows.length === 0) return;

  await withTransaction(async (client) => {
    for (const row of rows) {
      await client.query(
        `INSERT INTO listing_embeddings (id, listing_id, run_id, embedding, metadata)
         VALUES ($1, $2, $3, $4::vector, $5::jsonb)`,
        [newId(), row.listingId, runId, vectorLiteral(row.embedding), JSON.stringify(row.metadata)]
      );
    }
  });
}

export async function findComparables(
  embedding: number[],
  location: string,
  propertyType: string | undefined,
  topK: number
): Promise<Array<{ listing_id: string; metadata: Record<string, unknown>; distance: number }>> {
  const result = await query<{
    listing_id: string;
    metadata: Record<string, unknown>;
    distance: number;
  }>(
    `SELECT listing_id, metadata, (embedding <=> $1::vector) AS distance
     FROM listing_embeddings
     WHERE metadata->>'location' ILIKE $2
       AND ($3::text IS NULL OR metadata->>'propertyType' = $3)
     ORDER BY embedding <=> $1::vector ASC
     LIMIT $4`,
    [vectorLiteral(embedding), `%${location}%`, propertyType ?? null, topK]
  );

  return result.rows;
}

export async function saveReport(runId: string, report: MarketReport): Promise<void> {
  await query(
    `INSERT INTO reports (id, run_id, summary_markdown, top_picks, market_insights, report_json)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb)
     ON CONFLICT (run_id)
     DO UPDATE SET
       summary_markdown = EXCLUDED.summary_markdown,
       top_picks = EXCLUDED.top_picks,
       market_insights = EXCLUDED.market_insights,
       report_json = EXCLUDED.report_json,
       generated_at = NOW()`,
    [
      newId(),
      runId,
      report.summaryMarkdown,
      JSON.stringify(report.topPicks),
      JSON.stringify(report.marketInsights),
      JSON.stringify(report)
    ]
  );
}

export async function getReport(runId: string): Promise<MarketReport | null> {
  const result = await query<{ report_json: MarketReport }>(
    `SELECT report_json
     FROM reports
     WHERE run_id = $1`,
    [runId]
  );

  return result.rows[0]?.report_json ?? null;
}

function vectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}
