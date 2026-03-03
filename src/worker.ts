import { Job, Worker } from "bullmq";
import { env } from "./config/env";
import { logger } from "./utils/logger";
import { QUEUE_NAME, REDIS_CONNECTION, redis, updateWorkerHeartbeat } from "./queue";
import { runZillowWorkflow } from "./mastra/workflows/zillowWorkflow";

type RunJob = {
  runId: string;
};

const worker = new Worker<RunJob>(
  QUEUE_NAME,
  async (job: Job<RunJob>) => {
    logger.info({ jobId: job.id, runId: job.data.runId }, "worker job started");
    await runZillowWorkflow(job.data.runId);
    logger.info({ jobId: job.id, runId: job.data.runId }, "worker job completed");
  },
  {
    connection: REDIS_CONNECTION,
    concurrency: env.WORKER_CONCURRENCY
  }
);

worker.on("failed", (job, error) => {
  logger.error({ jobId: job?.id, runId: job?.data.runId, error }, "worker job failed");
});

const interval = setInterval(() => {
  updateWorkerHeartbeat().catch((error) => {
    logger.error({ error }, "heartbeat update failed");
  });
}, 15_000);

const shutdown = async () => {
  clearInterval(interval);
  await worker.close();
  await redis.quit();
  logger.info("worker shutdown complete");
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

logger.info(
  { queue: QUEUE_NAME, concurrency: env.WORKER_CONCURRENCY },
  "worker booted"
);
