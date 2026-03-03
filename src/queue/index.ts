import { Queue } from "bullmq";
import IORedis from "ioredis";
import { env } from "../config/env";

export const QUEUE_NAME = "zillow-runs";

export const redis = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false
});

export const runQueue = new Queue<{ runId: string }>(QUEUE_NAME, {
  connection: redis
});

export async function enqueueRun(runId: string): Promise<void> {
  await runQueue.add(
    "process-run",
    { runId },
    {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 200,
      removeOnFail: 200
    }
  );
}

const HEARTBEAT_KEY = "zillow-agent:worker:heartbeat";

export async function updateWorkerHeartbeat(): Promise<void> {
  await redis.set(HEARTBEAT_KEY, new Date().toISOString(), "EX", 60);
}

export async function getWorkerHeartbeat(): Promise<string | null> {
  return redis.get(HEARTBEAT_KEY);
}
