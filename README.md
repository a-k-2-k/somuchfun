# Zillow Scraping Agent (Mastra-style Backend)

Deploy-ready Zillow analysis backend with Firecrawl-first scraping, Playwright fallback, typed workflow steps, persistent memory tables, queue-based async execution, and RAG-style historical comparison.

## What is implemented
- HTTP API:
  - `POST /v1/runs`
  - `GET /v1/runs/:runId`
  - `GET /v1/runs/:runId/report`
  - `POST /v1/runs/:runId/retry`
- Health endpoints:
  - `GET /healthz` (DB/Redis/worker heartbeat detail)
  - `GET /readyz` (dependency readiness)
- Workflow steps:
  - `input -> scrape -> parse -> enrich -> filter -> report`
- Tools:
  - Firecrawl scrape tool (with dynamic page actions)
  - Playwright fallback scrape tool (scroll + JSON extraction)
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

## Local deployment quick start
1. Copy env file:
   - `cp .env.example .env`
2. Start local infra:
   - PostgreSQL + Redis (Docker or Homebrew services)
3. Install dependencies:
   - `pnpm install`
4. Install Playwright browser:
   - `pnpm exec playwright install chromium`
5. Run migration:
   - `pnpm migrate`
6. Build and run in production mode:
   - `pnpm build`
   - Terminal A: `pnpm start:web`
   - Terminal B: `pnpm start:worker`

## Required env vars
See `.env.example`.

Minimum required for meaningful runs:
- `DATABASE_URL`
- `REDIS_URL`
- `OPENAI_API_KEY` (improves enrichment)
- `FIRECRAWL_API_KEY` (improves scrape yield)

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

### Create run with seeded listings (dev mode)
Use this when scrape providers are unavailable and you still want to iterate on parse/enrich/rank/report behavior:

```bash
curl -X POST http://localhost:3000/v1/runs \
  -H 'content-type: application/json' \
  -d '{
    "location": "San Francisco CA",
    "minPrice": 500000,
    "maxPrice": 2500000,
    "beds": 2,
    "baths": 1,
    "propertyType": "condo",
    "seedRawListings": [
      {
        "url": "https://www.zillow.com/homedetails/example1",
        "address": "123 Market St, San Francisco, CA 94105",
        "priceText": "$1,150,000",
        "bedsText": "2 bd",
        "bathsText": "2 ba",
        "sqftText": "1,050 sqft",
        "zestimateText": "$1,180,000",
        "daysOnMarketText": "12 days"
      }
    ]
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

Note: `faithfulness` requires non-empty `topPicks`; if empty, improve scraping signal and provider keys first.

## Deployment (Render)
- Use `render.yaml` blueprint.
- Provision secret env vars:
  - `OPENAI_API_KEY`
  - `FIRECRAWL_API_KEY`
- Run migration before routing production traffic:
  - `pnpm migrate`

## Operational notes
- `/healthz` includes DB/Redis/worker status.
- Worker updates heartbeat every 15 seconds.
- Queue retries failed jobs with exponential backoff.

## Legal and compliance
Use Zillow scraping only if your use complies with Zillow terms, robots policy, and local regulations. This project leaves access control and tenant isolation to later phases.
