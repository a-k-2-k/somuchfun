import express from "express";
import pinoHttp from "pino-http";
import { env } from "./config/env";
import { logger } from "./utils/logger";
import { runsRouter, errorHandler } from "./api/routes/runs";
import { getWorkerHeartbeat } from "./queue";

const app = express();

app.use(express.json({ limit: "2mb" }));
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return { method: req.method, url: req.url };
      }
    }
  })
);

app.get("/healthz", async (_req, res) => {
  const heartbeat = await getWorkerHeartbeat();
  res.json({
    ok: true,
    service: "zillow-agent-web",
    workerHeartbeat: heartbeat
  });
});

app.use("/v1/runs", runsRouter);
app.use(errorHandler);

app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "web server listening");
});
