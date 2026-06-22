import { env } from "../config/env.js";
import {
  claimNextGenerationTask,
  pollPendingGenerationProviderJobs,
  processGenerationTask,
  requeueStaleGenerationTasks
} from "../services/generation.service.js";
import { settleExpiredWorkflowCreatorIncomes } from "../services/workflow-income.service.js";
import { syncActiveWorkflowRuns } from "../services/workflow.service.js";

type StopWorker = () => void;

export function startGenerationWorker(): StopWorker {
  const intervalMs = Math.max(1000, env.GENERATION_WORKER_INTERVAL_MS);
  const batchSize = Math.max(1, env.GENERATION_WORKER_BATCH_SIZE);
  const timeoutMs = Math.max(intervalMs * 2, env.GENERATION_PROCESSING_TIMEOUT_MS);
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      await requeueStaleGenerationTasks(timeoutMs);
      await pollPendingGenerationProviderJobs(batchSize * 2, intervalMs);
      const tasks = [];
      for (let index = 0; index < batchSize; index += 1) {
        const task = await claimNextGenerationTask();
        if (!task) break;
        tasks.push(task);
      }
      if (tasks.length) {
        const results = await Promise.allSettled(
          tasks.map((task) => processGenerationTask(task._id, { alreadyClaimed: true }))
        );
        for (const result of results) {
          if (result.status === "rejected") {
            console.error("Generation worker task failed", result.reason);
          }
        }
      }
      await syncActiveWorkflowRuns({ limit: batchSize * 4 });
      await settleExpiredWorkflowCreatorIncomes({ limit: batchSize * 4 });
    } catch (error) {
      console.error("Generation worker tick failed", error);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, intervalMs);
  void tick();
  console.log(`Generation worker started: interval=${intervalMs}ms batch=${batchSize}`);

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
