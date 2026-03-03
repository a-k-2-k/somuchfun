import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3000),
  LOG_LEVEL: z.string().default("info"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-4o"),
  OPENAI_EMBED_MODEL: z.string().default("text-embedding-3-small"),
  FIRECRAWL_API_KEY: z.string().optional(),
  WORKER_CONCURRENCY: z.coerce.number().default(2),
  SCRAPE_COMPLETENESS_MIN: z.coerce.number().default(5),
  DEFAULT_LISTING_LIMIT: z.coerce.number().default(50),
  RAG_TOP_K: z.coerce.number().default(5),
  REQUIRE_NON_EMPTY_SCRAPE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true")
});

export const env = envSchema.parse(process.env);
