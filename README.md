# Zillow Scraping Agent (Mastra-style Backend)

Deploy-ready Zillow analysis backend with Firecrawl-first scraping, Playwright fallback, typed workflow steps, persistent memory tables, queue-based async execution, and RAG-style historical comparison.

## What is implemented
- HTTP API:
  - `POST /v1/runs`
  - `GET /v1/runs/:runId`
  - `GET /v1/runs/:runId/report`
  - `POST /v1/runs/:runId/retry`
- Workflow steps:
  - `input -> scrape -> parse -> enrich -> filter -> report`
- Tools:
  - Firecrawl scrape tool
  - Playwright fallback scrape tool
  - Listing parser tool
  - LLM enrichment tool
  - Deterministic ranking tool
- Persistence:
  - `runs`, `run_steps`, `listings`, `listing_snapshots`, `visited_urls`, `reports`, `listing_embeddings`
- Async processing:
  - BullMQ + Redis worker
- Deployment:
  - Dockerfile
  - `render.yaml` for web + worker + Redis + Postgres wiring
- Evals:
  - smoke eval
  - faithfulness eval

## Stack
- Node.js 20+
- TypeScript (strict)
- Express
- Postgres + pgvector
- Redis + BullMQ
- OpenAI (enrichment + embeddings)
- Firecrawl + Playwright

## Quick start (local)
1. Copy env file:
   - `cp .env.example .env`
2. Start infra:
   - `docker compose up -d`
3. Install dependencies:
   - `pnpm install`
4. Run migration:
   - `pnpm migrate`
5. Start API and worker in separate terminals:
   - `pnpm dev:web`
   - `pnpm dev:worker`

## Required env vars
See `.env.example`.

Minimum required for useful runs:
- `DATABASE_URL`
- `REDIS_URL`
- `OPENAI_API_KEY`
- `FIRECRAWL_API_KEY` (optional but recommended; if omitted, scraper falls back quickly to Playwright)

## API examples
### Create run
```bash
curl -X POST http://localhost:3000/v1/runs \
  -H 'content-type: application/json' \
  -d '{
    "location": "San Francisco CA",
    "minPrice": 700000,
    "maxPrice": 2500000,
    "beds": 2,
    "baths": 2,
    "propertyType": "condo",
    "limit": 40
  }'
```

### Get run status
```bash
curl http://localhost:3000/v1/runs/<RUN_ID>
```

### Get report
```bash
curl http://localhost:3000/v1/runs/<RUN_ID>/report
```

### Retry run
```bash
curl -X POST http://localhost:3000/v1/runs/<RUN_ID>/retry
```

## Evals
- `pnpm eval:smoke`
- `pnpm eval:faithfulness`

## Deployment (Render)
- Use `render.yaml` blueprint.
- Provision secret env vars:
  - `OPENAI_API_KEY`
  - `FIRECRAWL_API_KEY`
- Run migration before routing production traffic:
  - `pnpm migrate`

## Operational notes
- Web service exposes `/healthz` with last worker heartbeat timestamp.
- Worker updates heartbeat every 15 seconds.
- Queue retries failed jobs with exponential backoff.

## Assumptions made
- API-first backend only (no frontend in v1).
- OpenAI models are defaults for enrichment and embeddings.
- Firecrawl API may return variable shapes; parser is defensive.
- Zillow extraction depends on page structure and usage terms.
- RAG is implemented over historical listing embeddings in pgvector and used during ranking.

## Legal and compliance
Use Zillow scraping only if your use complies with Zillow terms, robots policy, and local regulations. This project leaves access control and tenant isolation to later phases.
