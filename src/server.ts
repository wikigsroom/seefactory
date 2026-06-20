import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { connectMongo } from "./db/mongoose.js";
import { startAgentCommissionSettlementWorker } from "./workers/agent-commission.worker.js";
import { startCryptoPaymentPoller } from "./workers/crypto-payment.worker.js";
import { startGenerationWorker } from "./workers/generation.worker.js";

async function main() {
  await connectMongo();
  const app = createApp();
  const stopGenerationWorker = env.GENERATION_WORKER_ENABLED ? startGenerationWorker() : undefined;
  const stopCryptoPaymentPoller = startCryptoPaymentPoller();
  const stopAgentCommissionSettlementWorker = startAgentCommissionSettlementWorker();
  const shutdown = () => {
    stopGenerationWorker?.();
    stopCryptoPaymentPoller?.();
    stopAgentCommissionSettlementWorker();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  app.listen(env.PORT, () => {
    console.log(`seeFactory backend listening on http://127.0.0.1:${env.PORT}${env.API_PREFIX}`);
  });
}

main().catch((error) => {
  console.error("Failed to start seeFactory backend", error);
  process.exit(1);
});
